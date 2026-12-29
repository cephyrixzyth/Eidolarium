#!/usr/bin/env python3
"""Sign-in and per-person saved shows for a shared Eidolarium server. Standard library only.

Off by default: a studio on one computer needs no accounts. Turn it on with
--accounts or EIDOLARIUM_ACCOUNTS=on (the Docker image on a home server, for
example). Then every page asks for a sign-in, and each person keeps their own
shows on the server.

Accounts and shows are kept in one SQLite file, $EIDOLARIUM_DATA/accounts.db
(or ~/.eidolarium/accounts.db). Each person's video clips are kept beside it,
in clips/<person id>/<clip hash>, so they follow the person to any browser.

    python accounts.py create-user NAME [--admin]   add a person (asks for a password)
    python accounts.py reset-password NAME          set a new password, signs them out
    python accounts.py list                         list everyone
"""
import base64
import hashlib
import hmac
import json
import math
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

import backups
import legacy
import plan_links
import shared_library
import site_language
import shared_shows
from account_error import AccountError
from web_guard import client_address

SESSION_COOKIE = "eidolarium_session"
# Not a credential: lets the studio page keep each person's in-browser copy apart.
USER_COOKIE = "eidolarium_user"
SESSION_DAYS = 30
# A sign-in not used for this long ends early. Two weeks, so a studio that is
# opened for a weekly show stays signed in.
SESSION_IDLE = 14 * 86400
SESSION_TOUCH = 5 * 60  # how often a sign-in's last use is written down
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
# EIDOLARIUM_CLIP_MAX_MB (one clip) and EIDOLARIUM_CLIP_QUOTA_MB (all of one person's clips).
CLIP_HASH_RE = re.compile(r"^[0-9a-f]{64}$")
# Any 64-digit hex run in a saved show counts as a use, as in the browser's clip sweep.
HASH_RUN_RE = re.compile(r"(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])")
CLIP_CHUNK = 4 * 1048576  # must match clipDigest() in media-assets.js


def _mib_setting(name, default):
    try:
        value = int(legacy.env(name) or default)
    except ValueError:
        value = default
    return max(1, value) * 1048576


MAX_CLIP_BYTES = _mib_setting("CLIP_MAX_MB", 2048)
MAX_USER_CLIP_BYTES = _mib_setting("CLIP_QUOTA_MB", 20480)
# Failed sign-ins: this many per name within the window, then a pause for that name.
# One address pauses as a whole only after several times as many, so one person's
# wrong passwords do not lock out everyone behind the same address.
FAIL_LIMIT = 8
FAIL_WINDOW = 15 * 60
ADDRESS_FAIL_LIMIT = 5 * FAIL_LIMIT
FAIL_WARN = 3           # say how many tries are left from here on
MAX_FAIL_KEYS = 10000
# Self sign-up (EIDOLARIUM_SIGNUP): off, on, or approve, where an administrator
# lets each new person in. New accounts are limited per address and for the server.
SIGNUP_MODES = ("off", "approve", "on")
SIGNUP_WINDOW = 3600
SIGNUP_LIMIT = 10
SIGNUP_LIMIT_ALL = 60
MAX_WAITING = 100
SCRYPT = {"n": 2 ** 14, "r": 8, "p": 1}

# Reachable without signing in: the sign-in page and what it needs.
PUBLIC_PATHS = frozenset(("/login.html", "/login.js", "/account-client.js", "/legacy-names.js", "/mark.svg", "/theme.css", "/ui-boot.js", "/languages.js", "/interface-language.js", "/eidolarium-ca.crt", legacy.OLD_CA_URL,
                          # The page a client opens from a link to a plan (plan_links.py).
                          "/plan-view.html", "/plan-view.js", "/venue-view.js", "/venue-snapshot.js"))
PUBLIC_PREFIXES = ("/fonts/", "/words/")
PUBLIC_API = frozenset(("/account/status", "/account/login", "/account/setup", "/account/signup", "/account/logout", "/account/plan-view"))


def describe_wait(seconds):
    if seconds < 60:
        return "%d second%s" % (seconds, "" if seconds == 1 else "s")
    minutes = math.ceil(seconds / 60)
    return "%d minute%s" % (minutes, "" if minutes == 1 else "s")


def paused(seconds):
    seconds = max(1, math.ceil(seconds))
    return AccountError("Too many failed sign-ins. Try again in %s." % describe_wait(seconds), 429, seconds)


def signup_mode(value):
    """The setting as one of SIGNUP_MODES. Anything it does not know keeps sign-up closed."""
    value = (value or "").strip().lower()
    if value in ("", "off", "0", "false", "no", "none"):
        return "off"
    if value in ("on", "1", "true", "yes"):
        return "on"
    if value == "approve":
        return value
    raise ValueError("Sign-up is off, approve or on.")


def device_name(agent):
    """A short name for the browser in a User-Agent header, such as "Chrome on Windows"."""
    agent = agent or ""
    browser = next((name for mark, name in (
        ("OBS/", "OBS"), ("OculusBrowser", "Quest Browser"), ("Edg", "Edge"), ("OPR/", "Opera"),
        ("SamsungBrowser", "Samsung Internet"), ("Firefox/", "Firefox"), ("FxiOS", "Firefox"),
        ("CriOS", "Chrome"), ("Chrome/", "Chrome"), ("Safari/", "Safari")) if mark in agent), "Browser")
    system = next((name for mark, name in (
        ("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Windows", "Windows"),
        ("CrOS", "ChromeOS"), ("Mac OS X", "Mac"), ("Linux", "Linux")) if mark in agent), "")
    return browser + (" on " + system if system else "")


def default_path():
    return legacy.data_folder() / "accounts.db"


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
        raise AccountError("This is not an Eidolarium show.")
    if not isinstance(data, dict) or data.get("format") not in ("eidolarium", legacy.OLD_SHOW_FORMAT) or data.get("version") != 1:
        raise AccountError("This is not an Eidolarium version 1 show.")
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
            CREATE TABLE IF NOT EXISTS drafts (
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                body TEXT NOT NULL,
                version INTEGER NOT NULL,
                digest TEXT NOT NULL,
                device TEXT NOT NULL,
                updated REAL NOT NULL
            );
        """)
        self._add_session_columns()
        self._add_waiting_column()
        self.clip_root = (pathlib.Path(tempfile.mkdtemp(prefix="eidolarium-clips-")) if self.path == ":memory:"
                          else pathlib.Path(self.path).parent / "clips")
        self.shares = shared_shows.SharedShows(self)
        self.library = shared_library.SharedLibrary(self)
        self.plans = plan_links.PlanLinks(self)
        self.failures = {}
        self.signups = {}  # when accounts were made, by address
        self.fail_lock = threading.Lock()
        self.backups = None  # backups.ServerBackups, from launch.py
        self.setup_code = None
        self.signup = "off"
        self.log = lambda message: None
        self.proxy_hint = False  # said once

    def _add_session_columns(self):
        """Accounts files from before the signed-in devices list lack these. Sign-ins
        already in them carry on, counted as used now."""
        have = {row[1] for row in self.db.execute("PRAGMA table_info(sessions)")}
        if "sid" in have:
            return
        self.db.execute("BEGIN IMMEDIATE")
        try:
            for column in ("sid TEXT", "created REAL", "seen REAL", "device TEXT NOT NULL DEFAULT ''"):
                self.db.execute("ALTER TABLE sessions ADD COLUMN " + column)
            self.db.execute("UPDATE sessions SET sid = lower(hex(randomblob(16))), created = expires - ?, seen = ?",
                            (SESSION_DAYS * 86400, self.now()))
            self.db.execute("COMMIT")
        except BaseException:
            self.db.execute("ROLLBACK")
            raise

    def _add_waiting_column(self):
        """1 for somebody who signed up and is not let in yet."""
        if "waiting" not in {row[1] for row in self.db.execute("PRAGMA table_info(users)")}:
            self.db.execute("ALTER TABLE users ADD COLUMN waiting INTEGER NOT NULL DEFAULT 0")

    def close(self):
        self.shares.live.stop()
        with self.lock:
            self.db.close()

    def _q(self, sql, args=()):
        with self.lock:
            return self.db.execute(sql, args).fetchall()

    # People

    def count(self):
        return self._q("SELECT COUNT(*) FROM users")[0][0]

    def create_user(self, name, password, admin=False, waiting=False):
        valid_name(name)
        digest = hash_password(valid_password(password))
        try:
            self._q("INSERT INTO users (name, hash, admin, created, waiting) VALUES (?, ?, ?, ?, ?)",
                    (name, digest, 1 if admin else 0, self.now(), 1 if waiting else 0))
        except sqlite3.IntegrityError:
            raise AccountError("That name is taken.", 409)
        return self.user(name)

    def user(self, name):
        rows = self._q("SELECT id, name, admin, created, waiting FROM users WHERE name = ?", (name,)) if isinstance(name, str) else []
        if not rows:
            return None
        uid, name, admin, created, waiting = rows[0]
        return {"id": uid, "name": name, "admin": bool(admin), "created": created, "waiting": bool(waiting)}

    def users(self):
        rows = self._q("""SELECT u.name, u.admin, u.created, COUNT(s.id), COALESCE(SUM(LENGTH(s.body)), 0), u.waiting
                          FROM users u LEFT JOIN shows s ON s.user_id = u.id GROUP BY u.id ORDER BY u.waiting DESC, u.name""")
        return [{"name": n, "admin": bool(a), "created": c, "shows": k, "bytes": b, "waiting": bool(w)} for n, a, c, k, b, w in rows]

    def waiting(self):
        return self._q("SELECT COUNT(*) FROM users WHERE waiting = 1")[0][0]

    def approve(self, name):
        user = self.user(name)
        if not user:
            raise AccountError("No such person.", 404)
        self._q("UPDATE users SET waiting = 0 WHERE id = ?", (user["id"],))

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
        for show in self.shows(user):
            self.shares.live.close(show["id"])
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

    # Self sign-up

    def sign_up(self, name, password, client=""):
        """Somebody makes their own account. They are never an administrator."""
        if self.signup not in ("approve", "on"):
            raise AccountError("Ask the administrator of this server for an account.", 403)
        if self.needs_setup():
            raise AccountError("This server is not set up yet.", 409)
        valid_name(name)
        valid_password(password)
        if self.signup == "approve" and self.waiting() >= MAX_WAITING:
            raise AccountError("Too many people are waiting to be let in. Ask the administrator.", 429)
        # Every try counts, before the slow password hash and before saying whether a name
        # is taken, so nobody can make accounts or go through names at speed.
        with self.fail_lock:
            now, wait = self.now(), 0
            for key, limit in (("signup:" + client, SIGNUP_LIMIT), ("signups", SIGNUP_LIMIT_ALL)):
                stamps = [t for t in self.signups.get(key, ()) if t > now - SIGNUP_WINDOW]
                if len(stamps) >= limit:
                    wait = max(wait, stamps[-limit] + SIGNUP_WINDOW - now)
                self.signups[key] = stamps
            self.signups = {k: v for k, v in self.signups.items() if v and v[-1] > now - SIGNUP_WINDOW}
            if wait:
                seconds = max(1, math.ceil(wait))
                raise AccountError("Too many new accounts at once. Try again in %s." % describe_wait(seconds), 429, seconds)
            for key in ("signup:" + client, "signups"):
                self.signups.setdefault(key, []).append(now)
        user = self.create_user(name, password, waiting=self.signup == "approve")
        self.log("%r signed up from %s%s." % (user["name"], client or "an unknown address",
                                              " and waits to be let in" if user["waiting"] else ""))
        return user

    # Sign-in

    def _recent(self, key):
        """Failures for a key within the window. Call with fail_lock held."""
        cutoff = self.now() - FAIL_WINDOW
        stamps = [t for t in self.failures.get(key, ()) if t > cutoff]
        if stamps:
            self.failures[key] = stamps
        else:
            self.failures.pop(key, None)
        return stamps

    def _wait(self, key, limit):
        """Seconds until a key may try again; 0 when it may now. Call with fail_lock held."""
        stamps = self._recent(key)
        return stamps[-limit] + FAIL_WINDOW - self.now() if len(stamps) >= limit else 0

    def _start_attempt(self, name_key, client_key):
        """Count a try as failed before the password is checked, so tries sent side
        by side cannot slip past the limit. login() takes it back on success."""
        with self.fail_lock:
            wait = max(self._wait(name_key, FAIL_LIMIT), self._wait(client_key, ADDRESS_FAIL_LIMIT))
            if wait > 0:
                raise paused(wait)
            if len(self.failures) >= MAX_FAIL_KEYS:
                for key in list(self.failures):
                    self._recent(key)
                while len(self.failures) >= MAX_FAIL_KEYS:
                    self.failures.pop(next(iter(self.failures)))
            stamp = self.now()
            self.failures.setdefault(name_key, []).append(stamp)
            self.failures.setdefault(client_key, []).append(stamp)
            return stamp, FAIL_LIMIT - len(self.failures[name_key])

    def login(self, name, password, client=""):
        name = name if isinstance(name, str) else ""
        name_key, client_key = "name:" + name.lower()[:64], "client:" + client
        shown = "%r from %s" % (name[:64], client or "an unknown address")
        try:
            stamp, left = self._start_attempt(name_key, client_key)
        except AccountError:
            self.log("Sign-in paused for " + shown + ".")
            raise
        if not self.verify(name, password):
            self.log("Failed sign-in for " + shown + ".")
            if left <= 0:
                raise paused(FAIL_WINDOW)
            message = "Wrong name or password."
            if left <= FAIL_WARN:
                message += " %d %s left before sign-in pauses for %s." % (
                    left, "try" if left == 1 else "tries", describe_wait(FAIL_WINDOW))
            raise AccountError(message, 403)
        with self.fail_lock:
            self.failures.pop(name_key, None)
            stamps = self.failures.get(client_key)
            if stamps and stamp in stamps:
                stamps.remove(stamp)
        user = self.user(name)
        if user and user["waiting"]:
            raise AccountError("An administrator still has to let you in. Try again later.", 403)
        self.log("Signed in: " + shown + ".")
        return user

    def start_session(self, user, device=""):
        token = secrets.token_urlsafe(32)
        now = self.now()
        with self.lock:
            self.db.execute("DELETE FROM sessions WHERE expires <= ? OR seen <= ?", (now, now - SESSION_IDLE))
            self.db.execute("INSERT INTO sessions (token, user_id, expires, sid, created, seen, device) VALUES (?, ?, ?, ?, ?, ?, ?)",
                            (self._token_key(token), user["id"], now + SESSION_DAYS * 86400,
                             secrets.token_hex(16), now, now, device[:80]))
        return token

    @staticmethod
    def _token_key(token):
        # Only a hash is stored, so a copied database file signs nobody in.
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def session_user(self, token):
        if not token or len(token) > 128:
            return None
        now, key = self.now(), self._token_key(token)
        rows = self._q("""SELECT u.id, u.name, u.admin, u.created, s.seen FROM sessions s JOIN users u ON u.id = s.user_id
                          WHERE s.token = ? AND s.expires > ? AND s.seen > ? AND u.waiting = 0""", (key, now, now - SESSION_IDLE))
        if not rows:
            return None
        uid, name, admin, created, seen = rows[0]
        if now - seen > SESSION_TOUCH:
            self._q("UPDATE sessions SET seen = ? WHERE token = ?", (now, key))
        return {"id": uid, "name": name, "admin": bool(admin), "created": created}

    def sessions(self, user, token=None):
        """This person's sign-ins, latest use first. Ids name a sign-in; they do not open one."""
        now, current = self.now(), self._token_key(token) if token else ""
        rows = self._q("""SELECT sid, token, device, created, seen, expires FROM sessions
                          WHERE user_id = ? AND expires > ? AND seen > ? ORDER BY seen DESC, created DESC""",
                       (user["id"], now, now - SESSION_IDLE))
        return [{"id": i, "current": t == current, "device": d, "created": c, "seen": s, "expires": e}
                for i, t, d, c, s, e in rows]

    def end_session_id(self, user, sid):
        """End one of this person's sign-ins."""
        with self.lock:
            gone = self.db.execute("DELETE FROM sessions WHERE user_id = ? AND sid = ?",
                                   (user["id"], sid if isinstance(sid, str) else "")).rowcount
        if not gone:
            raise AccountError("That device is already signed out.", 404)

    def end_other_sessions(self, user, token):
        with self.lock:
            return self.db.execute("DELETE FROM sessions WHERE user_id = ? AND token != ?",
                                   (user["id"], self._token_key(token or ""))).rowcount

    def end_session(self, token):
        if token:
            self._q("DELETE FROM sessions WHERE token = ?", (self._token_key(token),))

    # Shows

    def shows(self, user):
        rows = self._q("SELECT id, name, updated, LENGTH(body) FROM shows WHERE user_id = ? ORDER BY updated DESC", (user["id"],))
        return [{"id": i, "name": n, "updated": u, "bytes": b} for i, n, u, b in rows]

    def show(self, user, name):
        for (show_id,) in self._q("SELECT id FROM shows WHERE user_id = ? AND name = ?", (user["id"], name)):
            self.shares.live.flush(show_id)
        rows = self._q("SELECT body FROM shows WHERE user_id = ? AND name = ?", (user["id"], name))
        if not rows:
            raise AccountError("That show is not saved in your account.", 404)
        return rows[0][0]

    def save_show(self, user, name, text, overwrite=False):
        name = valid_show(name, text)
        if overwrite:
            for (show_id,) in self._q("SELECT id FROM shows WHERE user_id = ? AND name = ?", (user["id"], name)):
                self.shares.refuse_live(show_id)
        with self.lock:
            existing = self.db.execute("SELECT id, LENGTH(body) FROM shows WHERE user_id = ? AND name = ?",
                                       (user["id"], name)).fetchone()
            if existing and not overwrite:
                raise AccountError("A show with that name is already saved.", 409)
            count, total = self.db.execute("SELECT COUNT(*), COALESCE(SUM(LENGTH(body)), 0) FROM shows WHERE user_id = ?",
                                           (user["id"],)).fetchone()
            if not existing and count >= MAX_SHOWS:
                raise AccountError("Your account holds %d shows already. Delete some first." % MAX_SHOWS, 413)
            self._room_for(total - (existing[1] if existing else 0) + len(text))
            now = self.now()
            if existing:
                self.db.execute("UPDATE shows SET body = ?, updated = ?, name = ? WHERE id = ?", (text, now, name, existing[0]))
            else:
                self.db.execute("INSERT INTO shows (user_id, name, body, updated) VALUES (?, ?, ?, ?)",
                                (user["id"], name, text, now))
        return {"name": name, "updated": now, "bytes": len(text)}

    @staticmethod
    def _room_for(total):
        if total > MAX_USER_BYTES:
            raise AccountError("Your account is full. Delete some shows first.", 413)

    def replace_show(self, show_id, text, base=None):
        """Saves over a show that is there, for the people it is shared with. Unlike save_show it never
        brings a deleted show back. With `base`, only when nobody saved it since that time."""
        rows = self._q("SELECT name FROM shows WHERE id = ?", (show_id,))
        if rows:
            valid_show(rows[0][0], text)
        with self.lock:
            row = self.db.execute("SELECT user_id, name, LENGTH(body), updated FROM shows WHERE id = ?", (show_id,)).fetchone()
            if not row:
                raise AccountError("That show was deleted.", 404)
            owner, name, size, updated = row
            if base is not None and (isinstance(base, bool) or not isinstance(base, (int, float)) or not abs(base - updated) <= 1e-3):
                raise AccountError("“%s” was saved by somebody else after you opened it. Open it again, or save yours under another name."
                                   % name, 409)
            total = self.db.execute("SELECT SUM(LENGTH(body)) FROM shows WHERE user_id = ?", (owner,)).fetchone()[0]
            self._room_for(total - size + len(text))
            now = max(self.now(), updated + 0.002)  # so every save has a time of its own
            self.db.execute("UPDATE shows SET body = ?, updated = ? WHERE id = ?", (text, now, show_id))
        return {"name": name, "updated": now, "bytes": len(text)}

    def delete_show(self, user, name):
        for (show_id,) in self._q("SELECT id FROM shows WHERE user_id = ? AND name = ?", (user["id"], name)):
            self.shares.live.close(show_id)
        with self.lock:
            gone = self.db.execute("DELETE FROM shows WHERE user_id = ? AND name = ?", (user["id"], name)).rowcount
        if not gone:
            raise AccountError("That show is not saved in your account.", 404)

    # The show each person is working on (work-sync.js): one copy that follows them
    # from browser to browser, besides the shows they saved by name.

    def draft(self, user, text=False):
        rows = self._q("SELECT version, digest, device, updated, body FROM drafts WHERE user_id = ?", (user["id"],))
        if not rows:
            return {"version": 0}
        version, digest, device, updated, body = rows[0]
        out = {"version": version, "digest": digest, "device": device, "updated": updated,
               "name": str(json.loads(body).get("name") or "")[:MAX_SHOW_NAME]}
        return {**out, "show": body} if text else out

    def save_draft(self, user, text, base, digest="", device=""):
        """Replaces the copy, unless another browser did so after `base`."""
        valid_show("draft", text)
        digest = digest if isinstance(digest, str) else ""
        with self.lock:
            row = self.db.execute("SELECT version FROM drafts WHERE user_id = ?", (user["id"],)).fetchone()
            have = row[0] if row else 0
            if isinstance(base, bool) or not isinstance(base, int) or base != have:
                raise AccountError("You changed the show in another browser too.", 409)
            now = self.now()
            # From the clock, so a number is not used again after the accounts file was replaced.
            version = max(have + 1, int(now * 1000))
            self.db.execute("INSERT OR REPLACE INTO drafts (user_id, body, version, digest, device, updated) VALUES (?, ?, ?, ?, ?, ?)",
                            (user["id"], text, version, digest[:64], device[:80], now))
        return {"version": version, "updated": now}

    # Video clips

    def clip_file(self, user, digest):
        if not isinstance(digest, str) or not CLIP_HASH_RE.match(digest):
            raise AccountError("Not a clip.", 400)
        return self.clip_root / str(user["id"]) / digest

    def has_clip(self, user, digest):
        path = self.clip_file(user, digest)
        return bool(self._q("SELECT 1 FROM clips WHERE user_id = ? AND hash = ?", (user["id"], digest))) and path.is_file()

    def readable_clip(self, user, digest):
        """This person's own copy of a clip, or one from a show that is shared with them or from the library."""
        path = self.clip_file(user, digest)
        if self.has_clip(user, digest):
            return path
        for holder in (*self.shares.clip_holders(user, digest), *self.library.clip_holders(digest)):
            other = self.clip_root / str(holder) / digest
            if other.is_file():
                return other
        return path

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
        drafts = [body for (body,) in self._q("SELECT body FROM drafts WHERE user_id = ?", (user["id"],))]
        for body in (*drafts, *self.shares.bodies(user), *self.library.bodies(user)):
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
    # Reverse proxies whose X-Forwarded-For is believed (EIDOLARIUM_TRUSTED_PROXIES).
    proxies = ()

    # Helpers

    def _send(self, obj, status=200, cookies=(), headers=()):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for cookie in cookies:
            self.send_header("Set-Cookie", cookie)
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _secure(self):
        return bool(getattr(self.server, "tls", None)) or self.headers.get("X-Forwarded-Proto", "").lower() == "https"

    def _cookies(self, token, name, max_age):
        flags = "; Path=/; SameSite=Lax" + ("; Secure" if self._secure() else "")
        return ("%s=%s; Max-Age=%d; HttpOnly%s" % (SESSION_COOKIE, token, max_age, flags),
                "%s=%s; Max-Age=%d%s" % (USER_COOKIE, name, max_age, flags),
                # Signing in or out also ends a cookie left from before the rename.
                *("%s=; Max-Age=0%s" % (old, flags) for old in legacy.OLD_COOKIES.values()))

    def _token(self):
        cookies = parse_cookies(self.headers.get("Cookie"))
        return cookies.get(SESSION_COOKIE) or cookies.get(legacy.OLD_COOKIES[SESSION_COOKIE])

    def _client(self):
        forwarded = ",".join(self.headers.get_all("X-Forwarded-For") or ())
        if forwarded and not self.proxies and not self.accounts.proxy_hint:
            self.accounts.proxy_hint = True
            self.accounts.log("Requests arrive through a proxy at %s. Set EIDOLARIUM_TRUSTED_PROXIES to its address so "
                              "failed sign-ins are counted per visitor." % self.client_address[0])
        return client_address(self.client_address[0], forwarded, self.proxies)

    def _same_site_write(self):
        # A page on another site cannot add this header without a CORS preflight,
        # which this server never grants.
        if legacy.header(self.headers, "Account") != "1":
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
                self._send({"enabled": False, **site_language.site.info()})
                return True
            return False
        user = None if path in PUBLIC_PATHS or path.startswith(PUBLIC_PREFIXES) else store.session_user(self._token())
        if path.startswith("/account/"):
            try:
                self._account_api(method, path, user)
            except AccountError as exc:
                retry = [("Retry-After", str(exc.retry_after))] if exc.retry_after else ()
                self._send({"error": str(exc)}, exc.status, headers=retry)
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
                return self._send({"enabled": True, "setup": store.needs_setup(), "signup": store.signup, **site_language.site.info(),
                                   "user": {"name": user["name"], "admin": user["admin"]} if user else None,
                                   **({"waiting": store.waiting()} if user and user["admin"] else {})})
            if path == "/account/plan-view":
                return plan_links.show(self, method)
            if not user:
                raise AccountError("Sign in first.", 401)
            if path == "/account/shows":
                return self._send({"shows": store.shares.decorate(store.shows(user)), "shared": store.shares.shared_with(user)})
            if path == "/account/draft":
                return self._send(store.draft(user, self._query("text") == "1"))
            if path == "/account/shows/open":
                show_id = self._query("id")
                text = (store.shares.text(user, int(show_id) if show_id.isdecimal() else 0) if show_id
                        else store.show(user, self._query("name"))).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(text)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                if method != "HEAD":
                    self.wfile.write(text)
                return
            if path == "/account/sessions":
                return self._send({"sessions": store.sessions(user, self._token())})
            if path == "/account/users":
                self._admin(user)
                return self._send({"users": store.users()})
            if path == "/account/clips":
                return self._send({"clips": store.clips(user), "bytes": store.clip_usage(user),
                                   "quota": MAX_USER_CLIP_BYTES, "maxClip": MAX_CLIP_BYTES})
            if path == "/account/clips/has":
                return self._send({"exists": store.has_clip(user, self._query("hash"))})
            if path == "/account/clips/get":
                return self._send_clip(method, store.readable_clip(user, self._query("hash")))
            if any(part.handle(self, method, path, user) for part in (shared_shows, shared_library, plan_links, backups)):
                return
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
        if path == "/account/signup":
            data = self._body()
            person = store.sign_up(data.get("username"), data.get("password"), self._client())
            return self._send({"waiting": True}) if person["waiting"] else self._signed_in(person)
        if not user:
            raise AccountError("Sign in first.", 401)
        if path == "/account/shows/save":
            data = self._body(MAX_SHOW_BODY)
            saved = store.save_show(user, data.get("name"), data.get("show"), bool(data.get("overwrite")))
            return self._send(saved)
        if path == "/account/draft":
            data = self._body(MAX_SHOW_BODY)
            return self._send(store.save_draft(user, data.get("show"), data.get("base"), data.get("digest"),
                                               device_name(self.headers.get("User-Agent"))))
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
        if path == "/account/sessions/end":
            sid = self._body().get("id")
            current = any(s["current"] and s["id"] == sid for s in store.sessions(user, self._token()))
            store.end_session_id(user, sid)
            store.log("%r signed out one of their devices." % user["name"])
            return self._send({"ok": True, "current": current}, cookies=self._cookies("", "", 0) if current else ())
        if path == "/account/sessions/end-others":
            ended = store.end_other_sessions(user, self._token())
            store.log("%r signed out their other devices (%d)." % (user["name"], ended))
            return self._send({"ended": ended})
        if path == "/account/password":
            data = self._body()
            store.change_password(user, data.get("current"), data.get("password"))
            store.log("%r changed their password." % user["name"])
            # Changing the password signs out every device; keep this one signed in.
            return self._signed_in(store.user(user["name"]))
        if path == "/account/users/create":
            self._admin(user)
            data = self._body()
            person = store.create_user(data.get("username"), data.get("password"), bool(data.get("admin")))
            store.log("%r added %r%s." % (user["name"], person["name"], " as an administrator" if person["admin"] else ""))
            return self._send({"name": person["name"], "admin": person["admin"]})
        if path == "/account/language":
            self._admin(user)
            info = site_language.site.choose(self._body())
            store.log("%r set the language for everyone to %s." % (user["name"], info["language"] or "English"))
            return self._send(info)
        if path == "/account/users/approve":
            self._admin(user)
            name = self._body().get("username")
            store.approve(name)
            store.log("%r let %r in." % (user["name"], name))
            return self._send({"ok": True})
        if path == "/account/users/password":
            self._admin(user)
            data = self._body()
            store.set_password(data.get("username"), data.get("password"))
            store.log("%r set a new password for %r." % (user["name"], data.get("username")))
            return self._send({"ok": True})
        if path == "/account/users/delete":
            self._admin(user)
            name = self._body().get("username")
            store.delete_user(name)
            store.log("%r removed %r." % (user["name"], name))
            if isinstance(name, str) and name.lower() == user["name"].lower():
                return self._send({"ok": True}, cookies=self._cookies("", "", 0))
            return self._send({"ok": True})
        if any(part.handle(self, method, path, user) for part in (shared_shows, shared_library, plan_links, backups)):
            return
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
        token = self.accounts.start_session(person, device_name(self.headers.get("User-Agent")))
        self._send({"user": {"name": person["name"], "admin": person["admin"]}},
                   cookies=self._cookies(token, person["name"], SESSION_DAYS * 86400))


def open_store(path, admin_name="", admin_password="", log=print, signup="off"):
    """Open the store for the server, creating the first administrator or a setup code."""
    store = AccountStore(path)
    store.log = log
    store.signup = signup_mode(signup)
    if store.signup != "off":
        log("Self sign-up is on: %s." % ("an administrator lets each new person in" if store.signup == "approve"
                                         else "anybody who can open this server can make an account"))
    if store.ensure_admin(admin_name, admin_password):
        log("Created the administrator account %r." % admin_name)
    elif store.needs_setup():
        log("Sign-in is on and nobody has an account yet. Open the studio and use setup code %s "
            "to create the administrator." % store.new_setup_code())
    return store


def main(argv=None):
    import argparse
    import getpass
    parser = argparse.ArgumentParser(description="Manage Eidolarium accounts.")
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
                print("%-32s %-6s %d shows" % (u["name"], "waits" if u["waiting"] else "admin" if u["admin"] else "", u["shows"]))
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
