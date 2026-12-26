"""Saved shows that several people use: who may open or change them (SharedShows),
and people editing one show at the same time (LiveRooms). Standard library only.

A live show is the saved show itself. The first person to edit it together opens
a room that holds the show in memory; everybody sends small changes against the
version they have, and a change made against an older version is refused, so the
studio first takes in what it missed, combines, and sends again. The room writes
the show back to the accounts file a moment after each change.
"""
import collections
import json
import re
import secrets
import threading
import time

from account_error import AccountError

MAX_SHARES = 200
MAX_MEMBERS = 32
MAX_OPS = 5000              # operations in one change
MAX_PRESENCE = 2000         # characters
MAX_SAY = 2000
MAX_CODE_TEXTS = 64
MAX_CODE_TEXT = 1048576
LOG_CHANGES = 400           # changes a slow studio can still catch up on without the whole show
SAVE_AFTER = 2.0
WAIT_SECONDS = 25.0
MEMBER_SECONDS = 45.0       # silent for this long counts as gone
SAYS = 256
COLORS = ("#e8a15c", "#6fb7d6", "#b58be0", "#7fc98a", "#e07f9a", "#d6c65f", "#5fd1c0", "#c9a08a")

CLIP = re.compile(r"(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])")

# Parts of a show one person can hold for themselves, by the top-level key.
AREAS = {
    "cues": ("cues", "cueOrder", "clockOrigin", "flow", "schedule", "timelines", "moves", "sequencer"),
    "mapping": ("projection", "outputLists", "plan", "venue"),
    "scenes": ("assets", "sceneParams", "animations", "clipGrid", "mediaCredits"),
}
AREA_OF = {key: area for area, keys in AREAS.items() for key in keys}
AREA_NAMES = frozenset((*AREAS, "rest"))


def area_of(path):
    if path[0] == "code":
        return "scenes"
    return AREA_OF.get(path[1], "rest")


def _refuse_constant(_):
    raise AccountError("Bad request.")


def parse(text):
    return json.loads(text, parse_constant=_refuse_constant)


def dump(value):
    # Without allow_nan=False a number that is none would be written as text no browser can read.
    return json.dumps(value, separators=(",", ":"), allow_nan=False)


# ── Changes ──
# {"p": path, "v": value}                        set
# {"p": path, "x": 1}                            remove
# {"p": path, "at": n, "del": n, "add": [...]}   replace part of a list
# {"p": path, "at": n, "del": n, "ins": "..."}   replace part of a text (UTF-16 units, as in the browser)

def clips_in(text):
    """The hashes of the video clips that a show, or a part of one, names."""
    return set(CLIP.findall(text))


def _bad():
    return AccountError("That change does not fit this show.", 422)


def _count(value, top):
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= top:
        raise _bad()
    return value


def _edit(target, op):
    """The new value for a splice on `target`."""
    if "ins" in op:
        if not isinstance(target, str) or not isinstance(op["ins"], str):
            raise _bad()
        units = target.encode("utf-16-le", "surrogatepass")
        at = _count(op.get("at"), len(units) // 2)
        gone = _count(op.get("del"), len(units) // 2 - at)
        added = op["ins"].encode("utf-16-le", "surrogatepass")
        return (units[:at * 2] + added + units[(at + gone) * 2:]).decode("utf-16-le", "surrogatepass")
    if not isinstance(target, list) or not isinstance(op.get("add"), list):
        raise _bad()
    at = _count(op.get("at"), len(target))
    gone = _count(op.get("del"), len(target) - at)
    return target[:at] + op["add"] + target[at + gone:]


def apply_op(node, path, op):
    """A copy of `node` with the operation done. Only what lies on the path is
    copied, so a change that turns out wrong halfway leaves the show as it was."""
    if not path:
        return op["v"] if "v" in op else _edit(node, op)
    key = path[0]
    if isinstance(node, dict):
        if not isinstance(key, str):
            raise _bad()
        copy = dict(node)
        if len(path) == 1 and "x" in op:
            if key not in copy:
                raise _bad()
            del copy[key]
            return copy
        if key not in copy and not (len(path) == 1 and "v" in op):
            raise _bad()
        copy[key] = apply_op(copy.get(key), path[1:], op)
        return copy
    if isinstance(node, list):
        if "x" in op and len(path) == 1:
            raise _bad()
        _count(key, len(node) - 1)
        copy = list(node)
        copy[key] = apply_op(copy[key], path[1:], op)
        return copy
    raise _bad()


def check_ops(ops):
    if not isinstance(ops, list) or not 0 < len(ops) <= MAX_OPS:
        raise _bad()
    for op in ops:
        path = op.get("p") if isinstance(op, dict) else None
        if (not isinstance(path, list) or not 2 <= len(path) <= 64 or path[0] not in ("show", "code")
                or not isinstance(path[1], str) or path[:2] in (["show", "format"], ["show", "version"])):
            raise _bad()
        if not any(k in op for k in ("v", "x", "add", "ins")):
            raise _bad()
    try:
        dump(ops)
    except ValueError:
        raise _bad() from None
    return ops


class SharedShows:
    """Who may open or change a saved show, besides its owner."""

    def __init__(self, store):
        self.store = store
        store.db.executescript("""
            CREATE TABLE IF NOT EXISTS shares (
                show_id INTEGER NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
                user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
                can_edit INTEGER NOT NULL DEFAULT 0
            );
            CREATE UNIQUE INDEX IF NOT EXISTS shares_once ON shares (show_id, COALESCE(user_id, 0));
            CREATE TABLE IF NOT EXISTS shared_clips (
                show_id INTEGER NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                hash TEXT NOT NULL,
                PRIMARY KEY (show_id, user_id, hash)
            );
        """)
        self.live = LiveRooms(self)

    def access(self, user, show_id, edit=False):
        """The show, if this person may open it (or change it). Everybody else hears that it is not there."""
        rows = self.store._q("""SELECT s.id, s.name, s.updated, s.user_id, o.name FROM shows s JOIN users o ON o.id = s.user_id
                                WHERE s.id = ?""", (show_id,)) if isinstance(show_id, int) and not isinstance(show_id, bool) else []
        if rows:
            sid, name, updated, owner_id, owner = rows[0]
            show = {"id": sid, "name": name, "updated": updated, "ownerId": owner_id, "owner": owner,
                    "own": owner_id == user["id"], "edit": True}
            if not show["own"]:
                grants = self.store._q("SELECT can_edit FROM shares WHERE show_id = ? AND (user_id = ? OR user_id IS NULL)",
                                       (sid, user["id"]))
                if not grants:
                    show = None
                else:
                    show["edit"] = any(g[0] for g in grants)
            if show and edit and not show["edit"]:
                raise AccountError("%s shared this show with you to look at, not to change." % owner, 403)
            if show:
                return show
        raise AccountError("That show is not here, or it is no longer shared with you.", 404)

    def people(self, user):
        return [n for (n,) in self.store._q("SELECT name FROM users WHERE id != ? AND waiting = 0 ORDER BY name", (user["id"],))]

    def shares(self, show_id):
        rows = self.store._q("""SELECT u.name, h.can_edit FROM shares h LEFT JOIN users u ON u.id = h.user_id
                                WHERE h.show_id = ? ORDER BY u.name""", (show_id,))
        return [{"person": name, "edit": bool(edit)} for name, edit in rows]

    def share(self, user, show_id, person, mode):
        """mode is 'view', 'edit' or 'off'. `person` is a name, or None for everybody with an account here."""
        show = self.access(user, show_id)
        if not show["own"]:
            raise AccountError("Only %s can share this show." % show["owner"], 403)
        if mode not in ("view", "edit", "off"):
            raise AccountError("Bad request.")
        other = None
        if person is not None:
            other = self.store.user(person)
            if not other:
                raise AccountError("There is nobody called that here.", 404)
            if other["id"] == user["id"]:
                raise AccountError("The show is yours already.")
        key = other["id"] if other else 0
        with self.store.lock:
            db = self.store.db
            db.execute("DELETE FROM shares WHERE show_id = ? AND COALESCE(user_id, 0) = ?", (show["id"], key))
            if mode != "off":
                if db.execute("SELECT COUNT(*) FROM shares WHERE show_id = ?", (show["id"],)).fetchone()[0] >= MAX_SHARES:
                    raise AccountError("A show can be shared with %d people." % MAX_SHARES, 413)
                db.execute("INSERT INTO shares (show_id, user_id, can_edit) VALUES (?, ?, ?)",
                           (show["id"], other["id"] if other else None, 1 if mode == "edit" else 0))
        self.live.wake(show["id"])
        return self.shares(show["id"])

    def leave(self, user, show_id):
        """Takes a show somebody shared with this person off their list."""
        with self.store.lock:
            gone = self.store.db.execute("DELETE FROM shares WHERE show_id = ? AND user_id = ?", (show_id, user["id"])).rowcount
        if not gone:
            raise AccountError("This show is shared with everybody here, so it stays on the list.", 409)
        self.live.wake(show_id)

    def shared_with(self, user):
        rows = self.store._q("""SELECT s.id, s.name, s.updated, LENGTH(s.body), o.name, MAX(h.can_edit), MAX(h.user_id IS NOT NULL)
                                FROM shares h JOIN shows s ON s.id = h.show_id JOIN users o ON o.id = s.user_id
                                WHERE (h.user_id = ? OR h.user_id IS NULL) AND s.user_id != ?
                                GROUP BY s.id ORDER BY s.updated DESC""", (user["id"], user["id"]))
        return [{"id": i, "name": n, "updated": u, "bytes": b, "owner": o, "edit": bool(e), "direct": bool(d), "live": self.live.names(i)}
                for i, n, u, b, o, e, d in rows]

    def decorate(self, shows):
        """Adds who has each of a person's own shows, and who is in it now."""
        for show in shows:
            show["shared"] = self.shares(show["id"])
            show["live"] = self.live.names(show["id"])
        return shows

    def text(self, user, show_id):
        show = self.access(user, show_id)
        self.live.flush(show["id"])
        return self.body(show["id"])

    def body(self, show_id):
        return self.store._q("SELECT body FROM shows WHERE id = ?", (show_id,))[0][0]

    def save(self, user, show_id, text, base):
        """Saves over a show shared for editing. `base` is when the copy being saved was last read,
        so a save never silently replaces what somebody else saved in between."""
        show = self.access(user, show_id, edit=True)
        self.refuse_live(show["id"])
        before = self.store._q("SELECT body FROM shows WHERE id = ?", (show["id"],))
        saved = self.store.replace_show(show["id"], text, base if base is not None else 0)
        self.brought(show, user, clips_in(text) - clips_in(before[0][0] if before else ""))
        return {**saved, "id": show["id"]}

    def write(self, show, text):
        return self.store.replace_show(show["id"], text)

    def brought(self, show, user, hashes):
        """Remembers whose clips came into a show with somebody's own change. Only those are passed on:
        a clip that the owner merely names, and an editor happens to have, stays with that editor."""
        if hashes and user["id"] != show["ownerId"]:
            with self.store.lock:
                self.store.db.executemany("INSERT OR IGNORE INTO shared_clips (show_id, user_id, hash) VALUES (?, ?, ?)",
                                          [(show["id"], user["id"], h) for h in hashes])

    def refuse_live(self, show_id):
        names = self.live.names(show_id)
        if not names:
            self.live.retire(show_id)  # what the last people changed goes in first
        if names:
            raise AccountError("This show is being edited together (%s) and saves itself. Join in, or save yours under another name."
                               % ", ".join(names), 409)

    def _visible(self, user):
        return """SELECT s.id FROM shows s WHERE s.user_id = %d
                  OR EXISTS (SELECT 1 FROM shares h WHERE h.show_id = s.id AND (h.user_id = %d OR h.user_id IS NULL))""" % (user["id"], user["id"])

    def clip_holders(self, user, digest):
        """People whose copy of a clip this person may read: the clip is in a show they can open,
        and it comes from the show's owner, or from somebody who may edit it and put it there."""
        self.live.flush_all()
        rows = self.store._q("""SELECT DISTINCT c.user_id FROM clips c, shows s
                                WHERE c.hash = ? AND s.id IN (%s) AND instr(s.body, ?) > 0
                                AND (c.user_id = s.user_id OR (EXISTS (SELECT 1 FROM shared_clips b WHERE b.show_id = s.id AND b.user_id = c.user_id AND b.hash = c.hash)
                                     AND EXISTS (SELECT 1 FROM shares h WHERE h.show_id = s.id AND h.can_edit = 1
                                     AND (h.user_id = c.user_id OR h.user_id IS NULL))))""" % self._visible(user), (digest, digest))
        return [uid for (uid,) in rows]

    def bodies(self, user):
        """Every show this person's clips may be used in."""
        self.live.flush_all()
        return [b for (b,) in self.store._q("SELECT body FROM shows WHERE id IN (%s)" % self._visible(user))]


class Member:
    def __init__(self, user, client, color, now):
        self.user, self.client, self.color = user, client, color
        self.seen = now
        self.at = None


class Room:
    def __init__(self, show, text):
        self.id = secrets.token_hex(8)
        self.show = show
        self.doc = {"show": parse(text), "code": {}}
        self.size = len(dump(self.doc["show"]))  # as it will be written, which may be longer than it came
        self.clips = clips_in(text)
        self.version = 0
        self.log = collections.deque(maxlen=LOG_CHANGES)
        self.members = {}
        self.locks = {}         # area -> client
        self.people = 0         # goes up whenever members, places or locks change
        self.says = collections.deque(maxlen=SAYS)
        self.said = 0
        self.dirty_since = None
        self.trouble = ""
        self.closed = False
        self.changed = threading.Condition()
        self.saving = threading.Lock()  # one save at a time, so an older copy never lands on a newer one


class LiveRooms:
    """Shows that people are editing together right now."""

    def __init__(self, shares, now=time.monotonic):
        self.shares = shares
        self.now = now
        self.rooms = {}
        self.lock = threading.Lock()
        self.stopping = threading.Event()
        self.saver = None

    # Rooms

    def _room(self, show_id):
        with self.lock:
            return self.rooms.get(show_id)

    def names(self, show_id):
        room = self._room(show_id)
        if not room:
            return []
        with room.changed:
            self._drop_silent(room)
            return sorted({m.user["name"] for m in room.members.values()}, key=str.lower)

    def wake(self, show_id):
        room = self._room(show_id)
        if room:
            with room.changed:
                room.people += 1
                room.changed.notify_all()

    def close(self, show_id):
        """The show is gone."""
        with self.lock:
            room = self.rooms.pop(show_id, None)
        if room:
            with room.changed:
                room.closed = True
                room.changed.notify_all()

    def stop(self):
        self.stopping.set()
        self.flush_all()

    def _drop_silent(self, room):
        late = [c for c, m in room.members.items() if self.now() - m.seen > MEMBER_SECONDS]
        for client in late:
            self._drop(room, client)

    def _drop(self, room, client):
        if room.members.pop(client, None):
            room.locks = {a: c for a, c in room.locks.items() if c != client}
            room.people += 1
            room.changed.notify_all()

    # Saving

    def _tick(self):
        while not self.stopping.wait(0.5):
            with self.lock:
                rooms = list(self.rooms.items())
            for show_id, room in rooms:
                with room.changed:
                    self._drop_silent(room)
                    due = room.dirty_since is not None and self.now() - room.dirty_since >= SAVE_AFTER
                    empty = not room.members
                if empty:
                    self.retire(show_id)
                elif due:
                    self._save(room)

    def _save(self, room):
        with room.saving:
            with room.changed:
                if room.dirty_since is None or room.closed:
                    return
                show, since = room.doc["show"], room.dirty_since
                room.dirty_since = None
            try:
                self.shares.write(room.show, dump(show))
                trouble = ""
            except AccountError as exc:
                trouble = str(exc)
            except Exception as exc:  # The disk is full or the file is locked: keep trying.
                trouble = "The server could not save this show (%s)." % exc
            with room.changed:
                if trouble:
                    room.dirty_since = room.dirty_since or (self.now() if room.members else since)
                if trouble != room.trouble:
                    room.trouble = trouble
                    room.people += 1
                    room.changed.notify_all()

    def retire(self, show_id):
        """Saves and closes a room that nobody is in, so the next person starts from what is saved by then."""
        room = self._room(show_id)
        if not room:
            return
        with room.changed:
            if room.members:
                return
        self._save(room)
        with self.lock, room.changed:
            # Somebody may have joined while it was being saved.
            if self.rooms.get(show_id) is room and not room.members and room.dirty_since is None:
                del self.rooms[show_id]
                room.closed = True

    def flush(self, show_id):
        room = self._room(show_id)
        if room:
            self._save(room)

    def flush_all(self):
        with self.lock:
            rooms = list(self.rooms.values())
        for room in rooms:
            self._save(room)

    # What a studio asks for

    @staticmethod
    def _client(client):
        if not isinstance(client, str) or not 8 <= len(client) <= 64:
            raise AccountError("Bad request.")
        return client

    def join(self, user, show_id, client):
        show = self.shares.access(user, show_id)
        client = self._client(client)
        with self.lock:
            room = self.rooms.get(show["id"])
            if room is None:
                room = Room(show, self.shares.body(show["id"]))
                self.rooms[show["id"]] = room
            if self.saver is None:
                self.saver = threading.Thread(target=self._tick, name="live-shows", daemon=True)
                self.saver.start()
            with room.changed:
                self._drop_silent(room)
                if client not in room.members and len(room.members) >= MAX_MEMBERS:
                    raise AccountError("%d people can edit a show together." % MAX_MEMBERS, 409)
                taken = {m.color for m in room.members.values()}
                color = next((c for c in COLORS if c not in taken), COLORS[len(room.members) % len(COLORS)])
                room.members[client] = Member(user, client, color, self.now())
                room.people += 1
                room.changed.notify_all()
                return {"room": room.id, "version": room.version, "doc": room.doc, "said": room.said,
                        "name": show["name"], "owner": show["owner"], **self._people(room, user, show)}

    def _people(self, room, user, show):
        return {"people": room.people, "edit": show["edit"], "own": show["own"], "trouble": room.trouble,
                "members": [{"client": m.client, "name": m.user["name"], "color": m.color, "at": m.at} for m in room.members.values()],
                "locks": {area: client for area, client in room.locks.items()}}

    def _enter(self, user, show_id, client, room_id=None, edit=False):
        """The room and this studio's place in it. 410 means: join again."""
        show = self.shares.access(user, show_id, edit=edit)
        room = self._room(show["id"])
        member = room.members.get(client) if room and isinstance(client, str) else None
        if not member or member.user["id"] != user["id"] or (room_id is not None and room.id != room_id):
            raise AccountError("Join the show again.", 410)
        member.seen = self.now()
        return show, room, member

    def wait(self, user, show_id, client, room_id, version, people, said, seconds=WAIT_SECONDS):
        """Answers as soon as there is something this studio has not seen, or after a while with nothing."""
        _, room, member = self._enter(user, show_id, client, room_id)
        until = self.now() + seconds
        with room.changed:
            while room.version <= version and room.people <= people and room.said <= said and not room.closed:
                left = until - self.now()
                if left <= 0 or client not in room.members:
                    break
                room.changed.wait(min(left, 5))
                member.seen = self.now()
        # The show may have been taken back or removed in the meantime.
        show, room, member = self._enter(user, show_id, client, room_id)
        with room.changed:
            out = {"version": room.version, "said": room.said}
            if room.people > people:
                out.update(self._people(room, user, show))
            missed = [c for c in room.log if c["version"] > version]
            if room.version > version:
                if len(missed) == room.version - version:
                    out["changes"] = missed
                else:
                    out["doc"] = room.doc
            says = [s for s in room.says if s["n"] > said and s["from"] != client]
            if says:
                out["says"] = says
            return out

    def change(self, user, show_id, client, room_id, version, ops, size):
        show, room, member = self._enter(user, show_id, client, room_id, edit=True)
        check_ops(ops)
        with room.changed:
            if version != room.version:
                raise AccountError("Somebody changed the show first.", 409)
            for op in ops:
                holder = room.locks.get(area_of(op["p"]))
                if holder and holder != client:
                    name = room.members[holder].user["name"] if holder in room.members else "Somebody"
                    raise AccountError("%s is holding this part of the show." % name, 423)
            doc = room.doc
            for op in ops:
                doc = apply_op(doc, op["p"], op)
            self._check_doc(room, doc, size)
            room.doc = doc
            room.version += 1
            new = clips_in(dump(ops)) - room.clips
            room.clips |= new
            room.log.append({"version": room.version, "from": client, "ops": ops})
            if any(op["p"][0] == "show" for op in ops) and room.dirty_since is None:
                room.dirty_since = self.now()
            room.changed.notify_all()
            answer = {"version": room.version}
        self.shares.brought(show, user, new)
        return answer

    @staticmethod
    def _check_doc(room, doc, size):
        from accounts import MAX_SHOW_TEXT
        code = doc["code"]
        if len(code) > MAX_CODE_TEXTS or any(not isinstance(t, str) or len(t) > MAX_CODE_TEXT for t in code.values()):
            raise AccountError("That is too much code to write together.", 413)
        # Measuring a large show takes a while, so it is done only when it may have grown past the limit.
        grown = room.size + size
        if grown > MAX_SHOW_TEXT:
            grown = len(dump(doc["show"]))
            if grown > MAX_SHOW_TEXT:
                raise AccountError("Shows are at most 8 MiB.", 413)
        room.size = grown

    def place(self, user, show_id, client, at):
        """Where this person is in the studio, for the others to see."""
        _, room, member = self._enter(user, show_id, client)
        if at is not None and (not isinstance(at, dict) or len(dump(at)) > MAX_PRESENCE):
            raise AccountError("Bad request.")
        with room.changed:
            if member.at != at:
                member.at = at
                room.people += 1
                room.changed.notify_all()

    def hold(self, user, show_id, client, area, on):
        """Holds a part of the show, so only this studio changes it. The owner can free any part."""
        show, room, _ = self._enter(user, show_id, client, edit=True)
        if area not in AREA_NAMES:
            raise AccountError("Bad request.")
        with room.changed:
            holder = room.locks.get(area)
            if holder and holder != client and not (show["own"] and not on):
                raise AccountError("%s is holding this part already." % room.members[holder].user["name"], 409)
            if on:
                room.locks[area] = client
            else:
                room.locks.pop(area, None)
            room.people += 1
            room.changed.notify_all()

    def say(self, user, show_id, client, data):
        """Passes something on to the other studios without keeping it, such as a controller move."""
        _, room, member = self._enter(user, show_id, client, edit=True)
        if not isinstance(data, dict) or len(dump(data)) > MAX_SAY:
            raise AccountError("Bad request.")
        with room.changed:
            room.said += 1
            room.says.append({"n": room.said, "from": client, "name": member.user["name"], "data": data})
            room.changed.notify_all()

    def leave(self, user, show_id, client):
        room = self._room(show_id)
        if room and isinstance(client, str):
            with room.changed:
                member = room.members.get(client)
                if member and member.user["id"] == user["id"]:
                    self._drop(room, client)
            self._save(room)
            self.retire(show_id)


# ── Requests ──

def handle(api, method, path, user):
    """Answers /account/shared/... and /account/live/... for the web handler. True when it did."""
    shares = api.accounts.shares
    live = shares.live
    if method in ("GET", "HEAD"):
        if path == "/account/shared/people":
            api._send({"people": shares.people(user)})
        elif path == "/account/live/wait":
            def number(key):
                try:
                    return int(api._query(key))
                except ValueError:
                    raise AccountError("Bad request.")
            api._send(live.wait(user, number("show"), api._query("client"), api._query("room"),
                                number("version"), number("people"), number("said")))
        else:
            return False
        return True
    if path.startswith("/account/shared/"):
        from accounts import MAX_SHOW_BODY
        data = api._body(MAX_SHOW_BODY if path.endswith("/save") else 16384)
        show = data.get("show")
        if path == "/account/shared/set":
            api._send({"shared": shares.share(user, show, data.get("person"), data.get("mode"))})
        elif path == "/account/shared/leave":
            shares.leave(user, show)
            api._send({"ok": True})
        elif path == "/account/shared/save":
            api._send(shares.save(user, show, data.get("text"), data.get("base")))
        else:
            return False
        return True
    if path.startswith("/account/live/"):
        from accounts import MAX_SHOW_BODY
        try:
            size = int(api.headers.get("Content-Length", "0"))
        except ValueError:
            size = 0
        data = api._body(MAX_SHOW_BODY if path.endswith("/change") else 16384)
        show, client = data.get("show"), data.get("client")
        if path == "/account/live/join":
            return api._send(live.join(user, show, client)) or True
        if path == "/account/live/change":
            return api._send(live.change(user, show, client, data.get("room"), data.get("version"), data.get("ops"), size)) or True
        if path == "/account/live/place":
            live.place(user, show, client, data.get("at"))
        elif path == "/account/live/hold":
            live.hold(user, show, client, data.get("area"), bool(data.get("on")))
        elif path == "/account/live/say":
            live.say(user, show, client, data.get("data"))
        elif path == "/account/live/leave":
            live.leave(user, show, client)
        else:
            return False
        api._send({"ok": True})
        return True
    return False
