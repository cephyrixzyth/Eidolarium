"""A show machine that is edited from another computer.

The show machine renders. A laptop with its own Eidolarium reaches it over the
phone remote's port, with the PIN, takes the open show over and edits it there;
each change arrives on the machine a moment later. Both studios sit in one live
room (shared_shows.LiveRooms), which this launcher keeps while somebody edits.

One computer edits at a time. A second one can watch, or take over; the first is
then told and keeps what it had. A computer that has been silent for a while no
longer counts, so nobody has to wait for a laptop that went away.

Videos and other files go over in parts. A part file grows until it is whole and
its checksum is right, and only then gets its name, so a lost connection goes on
where it stopped and nobody ever finds half a file.
"""
import http.client
import os
import pathlib
import platform
import shutil
import ssl
import threading
import time
import urllib.parse

import accounts
import shared_shows
from account_error import AccountError
from studios import read_addresses

ROLES = ("off", "machine", "editor")
SHOW = 1                    # The one room there is.
MAX_CHUNK = 4 * 1048576
MAX_TALK = accounts.MAX_SHOW_BODY
KEEP_FREE = 512 * 1048576   # Never fill the disk of a machine that has to run a show.
KEEP_DAYS = 14
OPEN_SECONDS = 15
PREVIEW_SECONDS = 5


class ClipFolder:
    """Files by their hash, and beside them the beginnings of files still on their way."""

    def __init__(self, root, now=time.time):
        self.root = pathlib.Path(root)
        self.now = now
        self.lock = threading.Lock()
        self.busy = set()

    def _path(self, digest):
        if not isinstance(digest, str) or not accounts.CLIP_HASH_RE.match(digest):
            raise AccountError("Not a clip.")
        return self.root / digest

    def file(self, digest):
        path = self._path(digest)
        if not path.is_file():
            raise AccountError("That file is not here.", 404)
        return path

    def have(self, digest):
        path = self._path(digest)
        if path.is_file():
            return {"done": True, "size": path.stat().st_size, "at": path.stat().st_size}
        part = path.with_suffix(".part")
        return {"done": False, "at": part.stat().st_size if part.is_file() else 0}

    def put(self, digest, size, at, data):
        """Adds a part. Answers where the next one starts, also when this one did not fit."""
        path = self._path(digest)
        if size <= 0 or at < 0 or len(data) > MAX_CHUNK:
            raise AccountError("Bad request.")
        if size > accounts.MAX_CLIP_BYTES:
            raise AccountError("Files can be up to %d MB there." % (accounts.MAX_CLIP_BYTES // 1048576), 413)
        with self.lock:
            if digest in self.busy:
                raise AccountError("This part is still being written.", 503)
            self.busy.add(digest)
        try:
            state = self.have(digest)
            if state["done"] or state["at"] != at or at + len(data) > size:
                if not state["done"] and state["at"] > size:
                    path.with_suffix(".part").unlink()
                    return {"done": False, "at": 0}
                return state
            self.root.mkdir(parents=True, exist_ok=True)
            if shutil.disk_usage(self.root).free < size - at + KEEP_FREE:
                raise AccountError("There is not enough room on that computer's disk.", 413)
            part = path.with_suffix(".part")
            with open(part, "ab") as out:
                out.write(data)
            at += len(data)
            if at < size:
                return {"done": False, "at": at}
            with open(part, "rb+") as whole:
                right = accounts.clip_digest(whole.read, size) == digest
                os.fsync(whole.fileno())
            if not right:
                part.unlink()
                raise AccountError("The file did not arrive intact.", 422)
            os.replace(part, path)
            return {"done": True, "at": size}
        finally:
            with self.lock:
                self.busy.discard(digest)

    def prune(self, text):
        """Removes files the show does not use that were not touched for two weeks."""
        used = set(accounts.HASH_RUN_RE.findall(text))
        old = self.now() - KEEP_DAYS * 86400
        for path in self.root.glob("*") if self.root.is_dir() else ():
            try:
                if path.stem not in used and accounts.CLIP_HASH_RE.match(path.stem) and path.stat().st_mtime < old:
                    path.unlink()
            except OSError:
                pass


def number(query, key):
    try:
        return int(query.get(key, ""))
    except ValueError:
        raise AccountError("Bad request.")


class Machine:
    """This computer's show while others edit it. Takes the place of SharedShows for its room."""

    def __init__(self, folder, push, studio_open):
        self.clips = ClipFolder(folder)
        self.push = push
        self.studio_open = studio_open      # whether a studio page is open here
        self.role, self.address, self.pin = "off", None, ""
        self.live = shared_shows.LiveRooms(self)
        self.text = ""
        self.kept = True                    # whether the studio page here saves its show
        self.page = ""                      # the client id of the studio page here
        self.editor = ""
        self.preview_wanted = 0.0
        self.opened = threading.Condition()

    def configure(self, cfg):
        cfg = cfg if isinstance(cfg, dict) else {}
        role = cfg.get("role") if cfg.get("role") in ROLES else "off"
        if self.role == "machine" and role != "machine":
            self.live.close(SHOW)
        self.address = next(iter(read_addresses(cfg.get("address"))), None)
        self.pin = cfg.get("pin") if isinstance(cfg.get("pin"), str) else ""
        self.role = role

    # What LiveRooms asks its shows

    def access(self, user, show_id, edit=False):
        if self.role != "machine":
            raise AccountError("That computer is not set to be edited from another one.", 404)
        can = self.may_edit(user["id"])
        if edit and not can:
            raise AccountError("%s is editing this show now." % (self.editor_name() or "Nobody here"), 423)
        return {"id": SHOW, "name": "", "owner": platform.node()[:64], "ownerId": 0, "own": user["id"] == self.page, "edit": can}

    def body(self, show_id):
        return self.text

    def write(self, show, text):
        """The studio page on the machine saves the show, not the launcher."""

    def brought(self, show, user, hashes):
        """Clips come over as files here (ClipFolder), so nobody has to pass them on."""

    # Who edits

    def _editor(self):
        room = self.live._room(SHOW)
        return room.members.get(self.editor) if room else None

    def editor_name(self):
        member = self._editor()
        return member.user["name"] if member else ""

    def may_edit(self, client):
        # Without an editor, the machine changes its own show; the others only watch.
        return client == (self.editor if self._editor() else self.page)

    def claim(self, client, force):
        room = self.live._room(SHOW)
        if not room or client not in room.members:
            raise AccountError("Join the show again.", 410)
        with room.changed:
            holder = self._editor()
            if holder and holder.client != client and not force:
                raise AccountError("%s is editing this show now." % holder.user["name"], 409)
            self.editor = client
            room.people += 1
            room.changed.notify_all()

    def release(self, client):
        if self.editor == client:
            self.editor = ""
            self.live.wake(SHOW)

    # Rooms

    def open(self, client, text, kept):
        """The studio page here puts its show into the room, or finds the one that is there."""
        if self.role != "machine":
            raise AccountError("Turn on editing from another computer first.", 409)
        accounts.valid_show("show", text)
        self.live._client(client)
        with self.opened:
            before, self.page = self.page, client
            self.kept = bool(kept)
            if not self.live._room(SHOW):
                self.text, self.editor = text, ""
                self.clips.prune(text)
            answer = self.live.join(self._user(client, ""), SHOW, client)
            if before != client:
                self.live.leave(self._user(before, ""), SHOW, before)
            self.opened.notify_all()
        return answer

    def _page_in(self):
        room = self.live._room(SHOW)
        return bool(room and self.page in room.members)

    def join(self, user, client, claim):
        self.access(user, SHOW)
        self.live._client(client)
        if client == self.page:
            raise AccountError("Bad request.")
        if not self.studio_open():
            raise AccountError("Eidolarium is not open on that computer.", 503)
        with self.opened:
            if not self._page_in():
                self.push({"type": "machineOpen"})
                if not self.opened.wait_for(self._page_in, OPEN_SECONDS):
                    raise AccountError("The studio on that computer did not answer.", 503)
            answer = self.live.join(user, SHOW, client)
        if claim and not self._editor():
            self.claim(client, False)
            answer["edit"] = True
        return {**answer, **self.about()}

    def about(self):
        return {"kept": self.kept, "editor": self.editor if self._editor() else ""}

    @staticmethod
    def _user(client, name):
        name = "".join(c for c in name if c.isprintable())[:64] if isinstance(name, str) else ""
        return {"id": client, "name": name or platform.node()[:64]}

    # Requests, from the page here (`here`) or from another computer that knows the PIN

    def call(self, op, query, data, size, name, here):
        client = query.get("client") if op == "wait" else data.get("client")
        user = self._user(client, "" if here else name or "Another computer")
        if not here and client == self.page:
            raise AccountError("Bad request.")
        if op == "join":
            if here:
                return self.open(client, data.get("text"), data.get("kept"))
            return self.join(user, client, data.get("claim") is True)
        if op == "wait":
            return {**self.live.wait(user, SHOW, client, query.get("room"), number(query, "version"),
                                     number(query, "people"), number(query, "said")), **self.about()}
        if op == "change":
            return self.live.change(user, SHOW, client, data.get("room"), data.get("version"), data.get("ops"), size)
        if op == "claim":
            self.access(user, SHOW)
            self.claim(client, data.get("force") is True)
        elif op == "release":
            self.release(client)
        elif op == "leave":
            self.live.leave(user, SHOW, client)
        else:
            raise AccountError("Not found.", 404)
        return {"ok": True}

    def wants_preview(self):
        return time.monotonic() - self.preview_wanted < PREVIEW_SECONDS

    def close(self):
        self.live.close(SHOW)
        self.live.stop()


# ── HTTP, for both ports ──

def query_of(handler):
    return {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlsplit(handler.path).query).items()}


def length_of(handler, limit):
    try:
        size = int(handler.headers.get("Content-Length", "0"))
    except ValueError:
        size = -1
    if size < 0 or size > limit:
        handler.close_connection = True
        raise AccountError("That is too large.", 413)
    return size


def send_bytes(handler, data, kind="application/octet-stream"):
    handler.send_response(200)
    handler.send_header("Content-Type", kind)
    handler.send_header("Content-Length", str(len(data)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(data)


def serve(handler, machine, method, op, send_json, read_json, here):
    """Answers /api/machine/<op>, once the caller was let in."""
    try:
        query = query_of(handler)
        if op in ("clip", "clip-have", "clip-put"):
            if not here and machine.role != "machine":
                raise AccountError("That computer is not set to be edited from another one.", 404)
            return serve_clip(handler, machine.clips, method, op, query, send_json)
        if method == "GET" and op != "wait":
            raise AccountError("Not found.", 404)
        size, data = 0, {}
        if method == "POST":
            size = length_of(handler, MAX_TALK if op in ("join", "change") else 16384)
            data = read_json(handler, MAX_TALK)
            if not isinstance(data, dict):
                raise AccountError("Bad request.")
        send_json(handler, machine.call(op, query, data, size, handler.headers.get("X-Eidolarium-Name", ""), here))
    except AccountError as exc:
        send_json(handler, {"error": str(exc)}, exc.status)


def serve_clip(handler, clips, method, op, query, send_json):
    digest = query.get("hash", "")
    if op == "clip-put" and method == "POST":
        size = length_of(handler, MAX_CHUNK)
        data = handler.rfile.read(size)
        if len(data) != size:
            raise AccountError("The part ended early.")
        return send_json(handler, clips.put(digest, number(query, "size"), number(query, "at"), data))
    if method != "GET":
        raise AccountError("Not found.", 404)
    if op == "clip-have":
        return send_json(handler, clips.have(digest))
    path = clips.file(digest)
    if "at" in query:
        with open(path, "rb") as source:
            source.seek(max(0, number(query, "at")))
            return send_bytes(handler, source.read(max(0, min(MAX_CHUNK, number(query, "n")))))
    with open(path, "rb") as source:
        handler.send_response(200)
        handler.send_header("Content-Type", "application/octet-stream")
        handler.send_header("Content-Length", str(os.fstat(source.fileno()).st_size))
        handler.send_header("Cache-Control", "no-store")
        handler.end_headers()
        shutil.copyfileobj(source, handler.wfile, 1048576)


# What the laptop's page may ask of the show machine, and where that is there.
LINK = {**{op: "/api/machine/" + op for op in ("join", "wait", "change", "claim", "release", "leave", "clip", "clip-have", "clip-put")},
        "state": "/api/state", "preview": "/api/machine/preview", "command": "/api/command"}


def relay(handler, machine, method, op, send_json):
    """Passes a request of the page here on to the show machine, with the PIN."""
    try:
        if op not in LINK:
            raise AccountError("Not found.", 404)
        if machine.role != "editor" or not machine.address or not machine.pin:
            raise AccountError("Enter the address and the PIN of the show machine first.", 400)
        body = None
        if method == "POST":
            size = length_of(handler, MAX_CHUNK if op == "clip-put" else MAX_TALK)
            body = handler.rfile.read(size)
        secure, host, port = machine.address
        query = urllib.parse.urlsplit(handler.path).query
        headers = {"X-Eidolarium-Pin": machine.pin, "X-Eidolarium-Name": platform.node().encode("ascii", "replace").decode()[:64]}
        if body is not None:
            headers["Content-Type"] = handler.headers.get("Content-Type", "application/json")
        # The other computer made its own certificate; the PIN decides who may talk.
        connection = (http.client.HTTPSConnection(host, port, timeout=40, context=ssl._create_unverified_context()) if secure
                      else http.client.HTTPConnection(host, port, timeout=40))
        try:
            connection.request(method, LINK[op] + ("?" + query if query else ""), body, headers)
            answer = connection.getresponse()
            data = answer.read()
            kind = answer.headers.get("Content-Type", "")
        except (OSError, http.client.HTTPException) as exc:
            raise AccountError("The show machine does not answer (%s)." % (getattr(exc, "strerror", None) or exc or "timed out"), 502)
        finally:
            connection.close()
        if answer.status == 401:
            raise AccountError("The show machine did not accept the PIN.", 403)
        if answer.status >= 400 and not kind.startswith("application/json"):
            raise AccountError("There is no Eidolarium at that address that can be edited. It may need an update.", 404)
        handler.send_response(answer.status)
        handler.send_header("Content-Type", kind or "application/octet-stream")
        handler.send_header("Content-Length", str(len(data)))
        handler.send_header("Cache-Control", "no-store")
        handler.end_headers()
        handler.wfile.write(data)
    except AccountError as exc:
        send_json(handler, {"error": str(exc)}, exc.status)
