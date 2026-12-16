#!/usr/bin/env python3
"""Sign-in and per-person saved shows for a shared Prism Stage server. Standard library only.

Off by default: a studio on one computer needs no accounts. Turn it on with
--accounts or PRISM_ACCOUNTS=on (the Docker image on a home server, for
example). Then every page asks for a sign-in, and each person keeps their own
shows on the server.

Accounts and shows are kept in one SQLite file, $PRISM_DATA/accounts.db
(or ~/.prism-stage/accounts.db). Each person's video clips are kept beside it,
in clips/<person id>/<clip hash>, so they follow the person to any browser.

    python accounts.py create-user NAME [--admin]   add a person (asks for a password)
    python accounts.py reset-password NAME          set a new password, signs them out
    python accounts.py list                         list everyone
"""
import base64
import hashlib
import hmac
import json
import os
import pathlib
import re
import secrets
import shutil
import tempfile
import sqlite3
import sys
import threading
import time
import urllib.parse

SESSION_COOKIE = "prism_session"
# Not a credential: lets the studio page keep each person's in-browser copy apart.
USER_COOKIE = "prism_user"
SESSION_DAYS = 30
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{1,31}$")
MIN_PASSWORD = 8
MAX_PASSWORD = 256
MAX_SHOW_NAME = 72
MAX_SHOW_TEXT = 8 * 1048576            # characters, as the studio allows
MAX_SHOW_BODY = 4 * MAX_SHOW_TEXT + 4096  # bytes on the wire
MAX_SMALL_BODY = 16384
MAX_SHOWS = 500
MAX_USER_BYTES = 512 * 1048576
# Video clips kept on the server for each person. Sizes in MiB can be set with
# PRISM_CLIP_MAX_MB (one clip) and PRISM_CLIP_QUOTA_MB (all of one person's clips).
CLIP_HASH_RE = re.compile(r"^[0-9a-f]{64}$")
# Any 64-digit hex run in a saved show counts as a use, as in the browser's clip sweep.
HASH_RUN_RE = re.compile(r"(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])")
CLIP_CHUNK = 4 * 1048576  # must match clipDigest() in media-assets.js


def _mib_setting(name, default):
    try:
        value = int(os.environ.get(name, "") or default)
    except ValueError:
        value = default
    return max(1, value) * 1048576


MAX_CLIP_BYTES = _mib_setting("PRISM_CLIP_MAX_MB", 2048)
MAX_USER_CLIP_BYTES = _mib_setting("PRISM_CLIP_QUOTA_MB", 20480)
# Failed sign-ins: this many per name, or per address, within the window, then a pause.
FAIL_LIMIT = 8
FAIL_WINDOW = 15 * 60
SCRYPT = {"n": 2 ** 14, "r": 8, "p": 1}

# Reachable without signing in: the sign-in page and what it needs.
PUBLIC_PATHS = frozenset(("/login.html", "/login.js", "/account-client.js", "/mark.svg", "/prism-stage-ca.crt"))
PUBLIC_PREFIXES = ("/fonts/",)
PUBLIC_API = frozenset(("/account/status", "/account/login", "/account/setup", "/account/logout"))


class AccountError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def default_path():
    configured = os.environ.get("PRISM_DATA")
    base = pathlib.Path(configured) if configured else pathlib.Path.home() / ".prism-stage"
    return base / "accounts.db"


def hash_password(password, salt=None, n=SCRYPT["n"], r=SCRYPT["r"], p=SCRYPT["p"]):
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=32, maxmem=64 * 1048576)
    b64 = lambda b: base64.b64encode(b).decode("ascii")
    return "scrypt$%d$%d$%d$%s$%s" % (n, r, p, b64(salt), b64(digest))


def check_password(password, stored):
    try:
        kind, n, r, p, salt, digest = stored.split("$")
        if kind != "scrypt":
            return False
        expected = hash_password(password, base64.b64decode(salt), int(n), int(r), int(p))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(expected, stored)


# Compared against when the name is unknown, so a miss takes as long as a wrong password.
_DUMMY_HASH = None


def dummy_hash():
    global _DUMMY_HASH
    if _DUMMY_HASH is None:
        _DUMMY_HASH = hash_password(secrets.token_urlsafe(12))
    return _DUMMY_HASH


def valid_name(name):
    if not isinstance(name, str) or not NAME_RE.match(name):
        raise AccountError("Names are 2 to 32 letters, digits, dots, dashes or underscores, starting with a letter or digit.")
    return name


def valid_password(password):
    if not isinstance(password, str) or not MIN_PASSWORD <= len(password) <= MAX_PASSWORD:
        raise AccountError("Passwords are %d to %d characters." % (MIN_PASSWORD, MAX_PASSWORD))
    return password


def valid_show(name, text):
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > MAX_SHOW_NAME:
        raise AccountError("Show names are 1 to %d characters." % MAX_SHOW_NAME)
    if not isinstance(text, str) or len(text) > MAX_SHOW_TEXT:
        raise AccountError("Shows are at most 8 MiB.")
    try:
        data = json.loads(text)
    except ValueError:
        raise AccountError("This is not a Prism Stage show.")
    if not isinstance(data, dict) or data.get("format") != "prism-stage" or data.get("version") != 1:
        raise AccountError("This is not a Prism Stage version 1 show.")
    return name.strip()


def clip_digest(read, size):
    """The studio's clip hash (clipDigest in media-assets.js): SHA-256 over a
    size prefix and the SHA-256 of each 4 MiB chunk. `read(n)` returns bytes."""
    outer = hashlib.sha256(b"prism-stage-video-tree-v1:%d:" % size)
    left = size
    while left > 0:
        chunk = hashlib.sha256()
        want = min(CLIP_CHUNK, left)
        while want:
            data = read(min(want, 1048576))
            if not data:
                raise AccountError("The upload ended early.")
            chunk.update(data)
            want -= len(data)
            left -= len(data)
        outer.update(chunk.digest())
    return outer.hexdigest()


class AccountStore:
    """People, their sign-in sessions and their saved shows, in one SQLite file."""

    def __init__(self, path, now=time.time):
        self.path = str(path)
        if self.path != ":memory:":
            pathlib.Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self.now = now
        self.lock = threading.Lock()
        self.db = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
        self.db.execute("PRAGMA foreign_keys = ON")
        if self.path != ":memory:":
            self.db.execute("PRAGMA journal_mode = WAL")
            try:
                os.chmod(self.path, 0o600)
            except OSError:
                pass
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                hash TEXT NOT NULL,
                admin INTEGER NOT NULL DEFAULT 0,
                created REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS shows (
                id INTEGER PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL COLLATE NOCASE,
                body TEXT NOT NULL,
                updated REAL NOT NULL,
                UNIQUE (user_id, name)
            );
            CREATE TABLE IF NOT EXISTS clips (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                hash TEXT NOT NULL,
                bytes INTEGER NOT NULL,
                created REAL NOT NULL,
                PRIMARY KEY (user_id, hash)
            );
        """)
        self.clip_root = (pathlib.Path(tempfile.mkdtemp(prefix="prism-clips-")) if self.path == ":memory:"
                          else pathlib.Path(self.path).parent / "clips")
        self.failures = {}
        self.setup_code = None

    def close(self):
        with self.lock:
            self.db.close()

    def _q(self, sql, args=()):
        with self.lock:
            return self.db.execute(sql, args).fetchall()

    # People

    def count(self):
        return self._q("SELECT COUNT(*) FROM users")[0][0]

    def create_user(self, name, password, admin=False):
        valid_name(name)
        digest = hash_password(valid_password(password))
        try:
            self._q("INSERT INTO users (name, hash, admin, created) VALUES (?, ?, ?, ?)",
                    (name, digest, 1 if admin else 0, self.now()))
        except sqlite3.IntegrityError:
            raise AccountError("That name is taken.", 409)
        return self.user(name)

    def user(self, name):
        rows = self._q("SELECT id, name, admin, created FROM users WHERE name = ?", (name,)) if isinstance(name, str) else []
        if not rows:
            return None
        uid, name, admin, created = rows[0]
        return {"id": uid, "name": name, "admin": bool(admin), "created": created}

    def users(self):
        rows = self._q("""SELECT u.name, u.admin, u.created, COUNT(s.id), COALESCE(SUM(LENGTH(s.body)), 0)
                          FROM users u LEFT JOIN shows s ON s.user_id = u.id GROUP BY u.id ORDER BY u.name""")
        return [{"name": n, "admin": bool(a), "created": c, "shows": k, "bytes": b} for n, a, c, k, b in rows]

    def set_password(self, name, password):
        user = self.user(name)
        if not user:
            raise AccountError("No such person.", 404)
        digest = hash_password(valid_password(password))
        with self.lock:
            self.db.execute("UPDATE users SET hash = ? WHERE id = ?", (digest, user["id"]))
            self.db.execute("DELETE FROM sessions WHERE user_id = ?", (user["id"],))

    def change_password(self, user, current, password):
        if not self.verify(user["name"], current):
            raise AccountError("The current password is wrong.", 403)
        self.set_password(user["name"], password)

    def delete_user(self, name):
        user = self.user(name)
        if not user:
            raise AccountError("No such person.", 404)
        if user["admin"] and self._q("SELECT COUNT(*) FROM users WHERE admin = 1")[0][0] <= 1:
            raise AccountError("Keep at least one administrator.", 409)
        self._q("DELETE FROM users WHERE id = ?", (user["id"],))
        shutil.rmtree(self.clip_root / str(user["id"]), ignore_errors=True)

    def verify(self, name, password):
        rows = self._q("SELECT hash FROM users WHERE name = ?", (name,)) if isinstance(name, str) else []
        stored = rows[0][0] if rows else dummy_hash()
        ok = isinstance(password, str) and len(password) <= MAX_PASSWORD and check_password(password, stored)
        return ok and bool(rows)

    # First run

    def ensure_admin(self, name, password):
        """Create the first administrator from settings, when nobody exists yet."""
        if self.count() == 0 and name and password:
            self.create_user(name, password, admin=True)
            return True
        return False

    def needs_setup(self):
        return self.count() == 0

    def new_setup_code(self):
        self.setup_code = "-".join(secrets.token_hex(2).upper() for _ in range(3))
        return self.setup_code

    def setup(self, code, name, password):
        if not self.needs_setup():
            raise AccountError("This server is already set up.", 409)
        if not self.setup_code or not isinstance(code, str) or not hmac.compare_digest(code.strip().upper(), self.setup_code):
            raise AccountError("The setup code is wrong. It is printed in the server log.", 403)
        user = self.create_user(name, password, admin=True)
        self.setup_code = None
        return user

    # Sign-in

    def throttled(self, keys):
        cutoff = self.now() - FAIL_WINDOW
        for key in keys:
            stamps = [t for t in self.failures.get(key, ()) if t > cutoff]
            self.failures[key] = stamps
            if len(stamps) >= FAIL_LIMIT:
                return True
        return False

    def login(self, name, password, client=""):
        keys = ["name:" + (name or "").lower()[:64], "client:" + client]
        if self.throttled(keys):
            raise AccountError("Too many failed sign-ins. Wait a few minutes and try again.", 429)
        if not self.verify(name, password):
            for key in keys:
                self.failures.setdefault(key, []).append(self.now())
            raise AccountError("Wrong name or password.", 403)
        self.failures.pop(keys[0], None)
        return self.user(name)

    def start_session(self, user):
        token = secrets.token_urlsafe(32)
        with self.lock:
            self.db.execute("DELETE FROM sessions WHERE expires < ?", (self.now(),))
            self.db.execute("INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)",
                            (self._token_key(token), user["id"], self.now() + SESSION_DAYS * 86400))
        return token

    @staticmethod
    def _token_key(token):
        # Only a hash is stored, so a copied database file signs nobody in.
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def session_user(self, token):
        if not token or len(token) > 128:
            return None
        rows = self._q("""SELECT u.id, u.name, u.admin, u.created FROM sessions s JOIN users u ON u.id = s.user_id
                          WHERE s.token = ? AND s.expires > ?""", (self._token_key(token), self.now()))
        if not rows:
            return None
        uid, name, admin, created = rows[0]
        return {"id": uid, "name": name, "admin": bool(admin), "created": created}

    def end_session(self, token):
        if token:
            self._q("DELETE FROM sessions WHERE token = ?", (self._token_key(token),))

    # Shows

    def shows(self, user):
        rows = self._q("SELECT name, updated, LENGTH(body) FROM shows WHERE user_id = ? ORDER BY updated DESC", (user["id"],))
        return [{"name": n, "updated": u, "bytes": b} for n, u, b in rows]

    def show(self, user, name):
        rows = self._q("SELECT body FROM shows WHERE user_id = ? AND name = ?", (user["id"], name))
        if not rows:
            raise AccountError("That show is not saved in your account.", 404)
        return rows[0][0]

    def save_show(self, user, name, text, overwrite=False):
        name = valid_show(name, text)
        with self.lock:
            existing = self.db.execute("SELECT id, LENGTH(body) FROM shows WHERE user_id = ? AND name = ?",
                                       (user["id"], name)).fetchone()
            if existing and not overwrite:
                raise AccountError("A show with that name is already saved.", 409)
            count, total = self.db.execute("SELECT COUNT(*), COALESCE(SUM(LENGTH(body)), 0) FROM shows WHERE user_id = ?",
                                           (user["id"],)).fetchone()
            if not existing and count >= MAX_SHOWS:
                raise AccountError("Your account holds %d shows already. Delete some first." % MAX_SHOWS, 413)
            if total - (existing[1] if existing else 0) + len(text) > MAX_USER_BYTES:
                raise AccountError("Your account is full. Delete some shows first.", 413)
            now = self.now()
            if existing:
                self.db.execute("UPDATE shows SET body = ?, updated = ?, name = ? WHERE id = ?", (text, now, name, existing[0]))
            else:
                self.db.execute("INSERT INTO shows (user_id, name, body, updated) VALUES (?, ?, ?, ?)",
                                (user["id"], name, text, now))
        return {"name": name, "updated": now, "bytes": len(text)}

    def delete_show(self, user, name):
        with self.lock:
            gone = self.db.execute("DELETE FROM shows WHERE user_id = ? AND name = ?", (user["id"], name)).rowcount
        if not gone:
            raise AccountError("That show is not saved in your account.", 404)


    # Video clips

    def clip_file(self, user, digest):
        if not isinstance(digest, str) or not CLIP_HASH_RE.match(digest):
            raise AccountError("Not a clip.", 400)
        return self.clip_root / str(user["id"]) / digest

    def has_clip(self, user, digest):
        path = self.clip_file(user, digest)
        return bool(self._q("SELECT 1 FROM clips WHERE user_id = ? AND hash = ?", (user["id"], digest))) and path.is_file()

    def clips(self, user):
        rows = self._q("SELECT hash, bytes, created FROM clips WHERE user_id = ? ORDER BY created DESC", (user["id"],))
        return [{"hash": h, "bytes": b, "created": c} for h, b, c in rows]

    def clip_usage(self, user):
        return self._q("SELECT COALESCE(SUM(bytes), 0) FROM clips WHERE user_id = ?", (user["id"],))[0][0]

    def add_clip(self, user, digest, read, size):
        """Store a clip read from `read`, checking its hash as it arrives. Returns its record."""
        target = self.clip_file(user, digest)
        if not isinstance(size, int) or size <= 0:
            raise AccountError("Send the clip with its length.", 411)
        if size > MAX_CLIP_BYTES:
            raise AccountError("Clips on this server can be up to %d MB." % (MAX_CLIP_BYTES // 1048576), 413)
        if self.has_clip(user, digest):
            return {"hash": digest, "bytes": size, "stored": False}
        if self.clip_usage(user) + size > MAX_USER_CLIP_BYTES:
            raise AccountError("Your clip storage on this server is full. Remove clips you no longer use.", 413)
        target.parent.mkdir(parents=True, exist_ok=True)
        fd, temp = tempfile.mkstemp(dir=target.parent, prefix=".upload-")
        try:
            with os.fdopen(fd, "wb") as out:
                def tee(n):
                    data = read(n)
                    out.write(data)
                    return data
                got = clip_digest(tee, size)
            if got != digest:
                raise AccountError("The clip did not arrive intact. Try again.", 422)
            os.replace(temp, target)
        except BaseException:
            try:
                os.unlink(temp)
            except OSError:
                pass
            raise
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO clips (user_id, hash, bytes, created) VALUES (?, ?, ?, ?)",
                            (user["id"], digest, size, self.now()))
        return {"hash": digest, "bytes": size, "stored": True}

    def prune_clips(self, user, keep=()):
        """Remove this person's clips that none of their saved shows, nor `keep`, mention."""
        used = {h for h in keep if isinstance(h, str) and CLIP_HASH_RE.match(h)}
        for (body,) in self._q("SELECT body FROM shows WHERE user_id = ?", (user["id"],)):
            used.update(HASH_RUN_RE.findall(body))
        removed, freed = [], 0
        for clip in self.clips(user):
            if clip["hash"] not in used:
                self.delete_clip(user, clip["hash"])
                removed.append(clip["hash"])
                freed += clip["bytes"]
        return {"removed": len(removed), "bytes": freed}

    def delete_clip(self, user, digest):
        path = self.clip_file(user, digest)
        with self.lock:
            gone = self.db.execute("DELETE FROM clips WHERE user_id = ? AND hash = ?", (user["id"], digest)).rowcount
        try:
            path.unlink()
        except OSError:
            pass
        if not gone:
            raise AccountError("That clip is not on the server.", 404)


def parse_cookies(header):
    jar = {}
    for part in (header or "").split(";"):
        if "=" in part:
            key, value = part.split("=", 1)
            jar.setdefault(key.strip(), value.strip())
    return jar


class AccountApi:
    """Mixed into the web handler. Does nothing while `accounts` is None."""

    accounts = None

    # Helpers

    def _send(self, obj, status=200, cookies=()):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for cookie in cookies:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _secure(self):
        return bool(getattr(self.server, "tls", None)) or self.headers.get("X-Forwarded-Proto", "").lower() == "https"

    def _cookies(self, token, name, max_age):
        flags = "; Path=/; SameSite=Lax" + ("; Secure" if self._secure() else "")
        return ("%s=%s; Max-Age=%d; HttpOnly%s" % (SESSION_COOKIE, token, max_age, flags),
                "%s=%s; Max-Age=%d%s" % (USER_COOKIE, name, max_age, flags))

    def _token(self):
        return parse_cookies(self.headers.get("Cookie")).get(SESSION_COOKIE)

    def _client(self):
        forwarded = self.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        return forwarded or self.client_address[0]

    def _same_site_write(self):
        # A page on another site cannot add this header without a CORS preflight,
        # which this server never grants.
        if self.headers.get("X-Prism-Account") != "1":
            return False
        origin = self.headers.get("Origin")
        if origin:
            host = self.headers.get("X-Forwarded-Host") or self.headers.get("Host", "")
            if urllib.parse.urlsplit(origin).netloc.lower() != host.split(",")[0].strip().lower():
                return False
        return self.headers.get("Sec-Fetch-Site", "same-origin") in ("same-origin", "none")

    def _body(self, limit=MAX_SMALL_BODY):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise AccountError("Bad request.")
        if length < 0:
            raise AccountError("Bad request.")
        if length > limit:
            raise AccountError("That is too large.", 413)
        try:
            data = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            raise AccountError("Bad request.")
        if not isinstance(data, dict):
            raise AccountError("Bad request.")
        return data

    def _public(self, path):
        return path in PUBLIC_PATHS or path in PUBLIC_API or path.startswith(PUBLIC_PREFIXES)

    # Entry point

    def handle_account(self, method):
        """Answer account requests and turn away signed-out visitors. True when handled."""
        path = urllib.parse.urlsplit(self.path).path
        store = self.accounts
        if store is None:
            if path == "/account/status" and method in ("GET", "HEAD"):
                self._send({"enabled": False})
                return True
            return False
        user = None if path in PUBLIC_PATHS or path.startswith(PUBLIC_PREFIXES) else store.session_user(self._token())
        if path.startswith("/account/"):
            try:
                self._account_api(method, path, user)
            except AccountError as exc:
                self._send({"error": str(exc)}, exc.status)
            return True
        if user or self._public(path):
            return False
        # The launcher's own API is loopback-only and guards itself.
        if path.startswith("/api/") and getattr(self, "hub", None) is not None:
            return False
        if method in ("GET", "HEAD") and (path == "/" or path.endswith(".html")):
            target = "/login.html?next=" + urllib.parse.quote(self.path, safe="")
            self.send_response(303)
            self.send_header("Location", target)
            self.send_header("Content-Length", "0")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
        else:
            self._send({"error": "Sign in first."}, 401)
        return True

    def _account_api(self, method, path, user):
        store = self.accounts
        if method in ("GET", "HEAD"):
            if path == "/account/status":
                return self._send({"enabled": True, "setup": store.needs_setup(),
                                   "user": {"name": user["name"], "admin": user["admin"]} if user else None})
            if not user:
                raise AccountError("Sign in first.", 401)
            if path == "/account/shows":
                return self._send({"shows": store.shows(user)})
            if path == "/account/shows/open":
                query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                text = store.show(user, (query.get("name") or [""])[0]).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(text)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                if method != "HEAD":
                    self.wfile.write(text)
                return
            if path == "/account/users":
                self._admin(user)
                return self._send({"users": store.users()})
            if path == "/account/clips":
                return self._send({"clips": store.clips(user), "bytes": store.clip_usage(user),
                                   "quota": MAX_USER_CLIP_BYTES, "maxClip": MAX_CLIP_BYTES})
            if path == "/account/clips/has":
                return self._send({"exists": store.has_clip(user, self._query("hash"))})
            if path == "/account/clips/get":
                return self._send_clip(method, store.clip_file(user, self._query("hash")))
            raise AccountError("Not found.", 404)
        if method != "POST":
            raise AccountError("Not found.", 404)
        if not self._same_site_write():
            raise AccountError("Forbidden.", 403)
        if path == "/account/logout":
            store.end_session(self._token())
            return self._send({"ok": True}, cookies=self._cookies("", "", 0))
        if path == "/account/login":
            data = self._body()
            person = store.login(data.get("username"), data.get("password"), self._client())
            return self._signed_in(person)
        if path == "/account/setup":
            data = self._body()
            person = store.setup(data.get("code"), data.get("username"), data.get("password"))
            return self._signed_in(person)
        if not user:
            raise AccountError("Sign in first.", 401)
        if path == "/account/shows/save":
            data = self._body(MAX_SHOW_BODY)
            saved = store.save_show(user, data.get("name"), data.get("show"), bool(data.get("overwrite")))
            return self._send(saved)
        if path == "/account/clips/upload":
            try:
                size = int(self.headers.get("Content-Length", ""))
            except ValueError:
                size = -1
            if size <= 0:
                raise AccountError("Send the clip with its length.", 411)
            # A refused upload is not read to the end, so never reuse this connection.
            self.close_connection = True
            saved = store.add_clip(user, self._query("hash"), self.rfile.read, size)
            return self._send(saved)
        if path == "/account/clips/prune":
            keep = self._body(MAX_SMALL_BODY * 4).get("keep")
            return self._send(store.prune_clips(user, keep if isinstance(keep, list) else []))
        if path == "/account/clips/delete":
            store.delete_clip(user, self._body().get("hash"))
            return self._send({"ok": True})
        if path == "/account/shows/delete":
            store.delete_show(user, self._body().get("name"))
            return self._send({"ok": True})
        if path == "/account/password":
            data = self._body()
            store.change_password(user, data.get("current"), data.get("password"))
            # Changing the password signs out every device; keep this one signed in.
            return self._signed_in(store.user(user["name"]))
        if path == "/account/users/create":
            self._admin(user)
            data = self._body()
            person = store.create_user(data.get("username"), data.get("password"), bool(data.get("admin")))
            return self._send({"name": person["name"], "admin": person["admin"]})
        if path == "/account/users/password":
            self._admin(user)
            data = self._body()
            store.set_password(data.get("username"), data.get("password"))
            return self._send({"ok": True})
        if path == "/account/users/delete":
            self._admin(user)
            name = self._body().get("username")
            store.delete_user(name)
            if isinstance(name, str) and name.lower() == user["name"].lower():
                return self._send({"ok": True}, cookies=self._cookies("", "", 0))
            return self._send({"ok": True})
        raise AccountError("Not found.", 404)

    def _query(self, key):
        return (urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get(key) or [""])[0]

    def _send_clip(self, method, path):
        try:
            size = path.stat().st_size
            handle = open(path, "rb") if method != "HEAD" else None
        except OSError:
            raise AccountError("That clip is not on the server.", 404)
        self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(size))
        self.end_headers()
        if handle:
            with handle:
                shutil.copyfileobj(handle, self.wfile, 1048576)

    def _admin(self, user):
        if not user["admin"]:
            raise AccountError("Only an administrator can do that.", 403)

    def _signed_in(self, person):
        token = self.accounts.start_session(person)
        self._send({"user": {"name": person["name"], "admin": person["admin"]}},
                   cookies=self._cookies(token, person["name"], SESSION_DAYS * 86400))


def open_store(path, admin_name="", admin_password="", log=print):
    """Open the store for the server, creating the first administrator or a setup code."""
    store = AccountStore(path)
    if store.ensure_admin(admin_name, admin_password):
        log("Created the administrator account %r." % admin_name)
    elif store.needs_setup():
        log("Sign-in is on and nobody has an account yet. Open the studio and use setup code %s "
            "to create the administrator." % store.new_setup_code())
    return store


def main(argv=None):
    import argparse
    import getpass
    parser = argparse.ArgumentParser(description="Manage Prism Stage accounts.")
    parser.add_argument("--db", default=str(default_path()), help="Accounts file. Default: %(default)s")
    sub = parser.add_subparsers(dest="command", required=True)
    create = sub.add_parser("create-user", help="Add a person.")
    create.add_argument("name")
    create.add_argument("--admin", action="store_true")
    reset = sub.add_parser("reset-password", help="Set a new password and sign them out everywhere.")
    reset.add_argument("name")
    sub.add_parser("list", help="List everyone.")
    args = parser.parse_args(argv)
    store = AccountStore(args.db)
    try:
        if args.command == "list":
            for u in store.users():
                print("%-32s %-6s %d shows" % (u["name"], "admin" if u["admin"] else "", u["shows"]))
            return 0
        password = getpass.getpass("Password for %s: " % args.name)
        if password != getpass.getpass("Again: "):
            print("The passwords differ.", file=sys.stderr)
            return 1
        if args.command == "create-user":
            store.create_user(args.name, password, args.admin)
            print("Added %s." % args.name)
        else:
            store.set_password(args.name, password)
            print("Changed the password for %s." % args.name)
        return 0
    except AccountError as exc:
        print(exc, file=sys.stderr)
        return 1
    finally:
        store.close()


if __name__ == "__main__":
    sys.exit(main())
