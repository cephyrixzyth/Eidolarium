"""The library of a shared server: looks and shows that everybody who can sign in
may take a copy of. Standard library only.

An item is the same JSON file the studio saves and the community library keeps
(library-item.js). The server reads its title and kind for the list and hands the
rest on as it came; the studio checks an item before it uses it.
"""
import json
import re

from account_error import AccountError

MAX_ITEM = 8 * 1048576
MAX_ITEMS = 500             # for each person
MAX_THUMB = 40000
KINDS = ("look", "show")
META = ("title", "author", "description", "licence", "made", "tags", "thumb")


def _text(value, most):
    return " ".join(value.split())[:most] if isinstance(value, str) else ""


def describe(item):
    """What the list shows of an item. Refuses what is not one."""
    if (not isinstance(item, dict) or item.get("format") != "eidolarium-library-item" or item.get("version") != 1
            or item.get("kind") not in KINDS or not isinstance(item.get("doc"), dict)):
        raise AccountError("That is not a library item.", 422)
    title = _text(item.get("title"), 96)
    if not title:
        raise AccountError("Give it a title.", 422)
    meta = {"kind": item["kind"], "title": title}
    for key, most in (("author", 80), ("description", 500), ("licence", 40), ("made", 10)):
        value = _text(item.get(key), most)
        if value:
            meta[key] = value
    tags = item.get("tags")
    meta["tags"] = [t for t in (_text(tag, 24) for tag in (tags if isinstance(tags, list) else [])[:12]) if t]
    thumb = item.get("thumb")
    if isinstance(thumb, str) and len(thumb) <= MAX_THUMB and thumb.startswith("data:image/"):
        meta["thumb"] = thumb
    return meta


class SharedLibrary:
    def __init__(self, store):
        self.store = store
        store.db.executescript("""
            CREATE TABLE IF NOT EXISTS library (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                meta TEXT NOT NULL,
                body TEXT NOT NULL,
                created INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS library_rates (
                key TEXT NOT NULL,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                stars INTEGER NOT NULL DEFAULT 0,
                note TEXT NOT NULL DEFAULT '',
                taken INTEGER NOT NULL DEFAULT 0,
                at INTEGER NOT NULL,
                PRIMARY KEY (key, user_id)
            );
        """)

    def items(self, user):
        rows = self.store._q("""SELECT l.id, l.meta, l.created, l.user_id, u.name, length(l.body) FROM library l JOIN users u ON u.id = l.user_id
                                ORDER BY l.id DESC""")
        return [{**json.loads(meta), "id": item, "at": created, "by": name, "bytes": size,
                 "own": owner == user["id"] or user["admin"]} for item, meta, created, owner, name, size in rows]

    # What people here think of an item: stars from 1 to 5 with a line of text, and who took it.
    # Items of this server have the key s and their number, community items c and their name.
    def rates(self, user):
        out = {}
        for key, person, stars, note, taken, name in self.store._q("""SELECT r.key, r.user_id, r.stars, r.note, r.taken, u.name FROM library_rates r
                                                                       JOIN users u ON u.id = r.user_id ORDER BY r.at DESC"""):
            one = out.setdefault(key, {"sum": 0, "votes": 0, "taken": 0, "mine": 0, "note": "", "notes": []})
            one["taken"] += taken
            if stars:
                one["sum"] += stars
                one["votes"] += 1
            if person == user["id"]:
                one["mine"], one["note"] = stars, note
            elif note and len(one["notes"]) < 5:
                one["notes"].append({"by": name, "stars": stars, "text": note})
        return out

    def _key(self, key):
        if not isinstance(key, str) or not re.fullmatch(r"s[0-9]{1,18}|c[a-z0-9][a-z0-9-]{0,99}", key):
            raise AccountError("Bad request.")
        if key[0] == "s" and not self.store._q("SELECT 1 FROM library WHERE id = ?", (int(key[1:]),)):
            raise AccountError("That is no longer in the library.", 404)
        return key

    def rate(self, user, key, stars, note=""):
        if type(stars) is not int or not 0 <= stars <= 5:
            raise AccountError("Give one to five stars.")
        key, note = self._key(key), _text(note, 200) if stars else ""
        with self.store.lock:
            self.store.db.execute("""INSERT INTO library_rates (key, user_id, stars, note, at) VALUES (?, ?, ?, ?, ?)
                                     ON CONFLICT (key, user_id) DO UPDATE SET stars = excluded.stars, note = excluded.note, at = excluded.at""",
                                  (key, user["id"], stars, note, self.store.now()))

    def took(self, user, key):
        key = self._key(key)
        with self.store.lock:
            self.store.db.execute("""INSERT INTO library_rates (key, user_id, taken, at) VALUES (?, ?, 1, ?)
                                     ON CONFLICT (key, user_id) DO UPDATE SET taken = 1""", (key, user["id"], self.store.now()))

    def text(self, item):
        rows = self.store._q("SELECT body FROM library WHERE id = ?", (item,))
        if not rows:
            raise AccountError("That is no longer in the library.", 404)
        return rows[0][0]

    def add(self, user, item):
        meta = describe(item)
        body = json.dumps(item, separators=(",", ":"))
        if len(body) > MAX_ITEM:
            raise AccountError("That is too large for the library.", 413)
        with self.store.lock:
            if self.store.db.execute("SELECT COUNT(*) FROM library WHERE user_id = ?", (user["id"],)).fetchone()[0] >= MAX_ITEMS:
                raise AccountError("You have %d items in the library. Remove one first." % MAX_ITEMS, 409)
            new = self.store.db.execute("INSERT INTO library (user_id, meta, body, created) VALUES (?, ?, ?, ?)",
                                        (user["id"], json.dumps(meta), body, self.store.now())).lastrowid
        return {"id": new}

    def remove(self, user, item):
        """Its owner takes it out, or an administrator does."""
        if not isinstance(item, int) or isinstance(item, bool):
            raise AccountError("Bad request.")
        with self.store.lock:
            gone = self.store.db.execute("DELETE FROM library WHERE id = ? AND (user_id = ? OR ?)",
                                         (item, user["id"], int(user["admin"]))).rowcount
        if not gone:
            raise AccountError("That is not in the library, or it is not yours to remove.", 404)
        with self.store.lock:
            self.store.db.execute("DELETE FROM library_rates WHERE key = ?", ("s%d" % item,))

    # Videos in an item come from the copy of whoever put it there.
    def clip_holders(self, digest):
        return [uid for (uid,) in self.store._q("""SELECT DISTINCT c.user_id FROM clips c JOIN library l ON l.user_id = c.user_id
                                                  WHERE c.hash = ? AND instr(l.body, ?) > 0""", (digest, digest))]

    def bodies(self, user):
        return [b for (b,) in self.store._q("SELECT body FROM library WHERE user_id = ?", (user["id"],))]


def handle(api, method, path, user):
    """Answers /account/library... for the web handler. True when it did."""
    library = api.accounts.library
    if method in ("GET", "HEAD"):
        if path == "/account/library":
            api._send({"items": library.items(user), "rates": library.rates(user)})
        elif path == "/account/library/open":
            wanted = api._query("id")
            api._send({"text": library.text(int(wanted) if wanted.isdecimal() else 0)})
        else:
            return False
        return True
    if path == "/account/library/add":
        from accounts import MAX_SHOW_BODY
        api._send(library.add(user, api._body(MAX_SHOW_BODY).get("item")))
    elif path == "/account/library/rate":
        data = api._body()
        library.rate(user, data.get("key"), data.get("stars"), data.get("note"))
        api._send({"rates": library.rates(user)})
    elif path == "/account/library/took":
        library.took(user, api._body().get("key"))
        api._send({"ok": True})
    elif path == "/account/library/remove":
        library.remove(user, api._body().get("id"))
        api._send({"ok": True})
    else:
        return False
    return True
