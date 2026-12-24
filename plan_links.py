"""Links that let a client look at a plan from the user's own server, without an
account. Standard library only.

A link carries a long random key after the "#", which browsers keep out of
requests, logs and referrers; the page sends it back in a header. What a link opens
is the sealed plan the studio made (venue-snapshot.js): read only, and encrypted
when it has a password. The server never looks inside.
"""
import json
import re
import secrets

from account_error import AccountError

MAX_PLAN = 16 * 1048576         # one sealed plan
MAX_PLANS_BYTES = 128 * 1048576  # all of one person's
MAX_LINKS = 40                  # for each person
MAX_DAYS = 3650
BASE64 = re.compile(r"[A-Za-z0-9+/]+={0,2}")
KEY = re.compile(r"[A-Za-z0-9_-]{32}")


def _sealed(plan):
    """The stored text of a sealed plan. Refuses anything else, so no page or script can be handed on."""
    if not isinstance(plan, dict) or not isinstance(plan.get("data"), str) or not BASE64.fullmatch(plan["data"]):
        raise AccountError("That is not a plan.", 422)
    clean = {"data": plan["data"]}
    if "salt" in plan or "iv" in plan or "rounds" in plan:
        for key in ("salt", "iv"):
            if not isinstance(plan.get(key), str) or len(plan[key]) > 64 or not BASE64.fullmatch(plan[key]):
                raise AccountError("That is not a plan.", 422)
            clean[key] = plan[key]
        rounds = plan.get("rounds")
        if not isinstance(rounds, int) or isinstance(rounds, bool) or not 1000 <= rounds <= 5000000:
            raise AccountError("That is not a plan.", 422)
        clean["rounds"] = rounds
    text = json.dumps(clean, separators=(",", ":"))
    if len(text) > MAX_PLAN:
        raise AccountError("That plan is too large for a link.", 413)
    return text, "salt" in clean


class PlanLinks:
    def __init__(self, store):
        self.store = store
        store.db.executescript("""
            CREATE TABLE IF NOT EXISTS plan_links (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                token TEXT NOT NULL UNIQUE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                body TEXT NOT NULL,
                locked INTEGER NOT NULL,
                updated REAL NOT NULL,
                expires REAL NOT NULL,
                views INTEGER NOT NULL DEFAULT 0,
                seen REAL NOT NULL DEFAULT 0
            );
        """)

    def links(self, user):
        rows = self.store._q("""SELECT id, token, name, locked, updated, expires, views, seen, length(body)
                                FROM plan_links WHERE user_id = ? ORDER BY id DESC""", (user["id"],))
        return [{"id": link, "key": token, "name": name, "locked": bool(locked), "updated": updated, "expires": expires,
                 "over": bool(expires) and expires <= self.store.now(), "views": views, "seen": seen, "bytes": size}
                for link, token, name, locked, updated, expires, views, seen, size in rows]

    def publish(self, user, data):
        """A new link, or a newer plan behind one that is already out."""
        body, locked = _sealed(data.get("plan"))
        link, name, days = data.get("id"), data.get("name"), data.get("days")
        name = " ".join(name.split())[:80] if isinstance(name, str) else ""
        if days is not None and (isinstance(days, bool) or not isinstance(days, int) or not 0 <= days <= MAX_DAYS):
            raise AccountError("Bad request.")
        if link is not None and (isinstance(link, bool) or not isinstance(link, int)):
            raise AccountError("Bad request.")
        now = self.store.now()
        expires = now + days * 86400 if days else 0
        with self.store.lock:
            db = self.store.db
            count, held = db.execute("SELECT COUNT(*), COALESCE(SUM(length(body)), 0) FROM plan_links WHERE user_id = ? AND id IS NOT ?",
                                     (user["id"], link)).fetchone()
            if held + len(body) > MAX_PLANS_BYTES:
                raise AccountError("Your links hold too much. Switch one off first.", 409)
            if link is None:
                if count >= MAX_LINKS:
                    raise AccountError("You have %d links. Switch one off first." % MAX_LINKS, 409)
                token = secrets.token_urlsafe(24)
                link = db.execute("INSERT INTO plan_links (token, user_id, name, body, locked, updated, expires) VALUES (?, ?, ?, ?, ?, ?, ?)",
                                  (token, user["id"], name or "Plan", body, int(locked), now, expires)).lastrowid
                return {"id": link, "key": token}
            row = db.execute("SELECT token, expires FROM plan_links WHERE id = ? AND user_id = ?", (link, user["id"])).fetchone()
            if not row:
                raise AccountError("That link is switched off.", 404)
            db.execute("UPDATE plan_links SET body = ?, locked = ?, updated = ?, expires = ?, name = CASE ? WHEN '' THEN name ELSE ? END WHERE id = ?",
                       (body, int(locked), now, row[1] if days is None else expires, name, name, link))
            return {"id": link, "key": row[0]}

    def remove(self, user, link):
        if not isinstance(link, int) or isinstance(link, bool):
            raise AccountError("Bad request.")
        with self.store.lock:
            if not self.store.db.execute("DELETE FROM plan_links WHERE id = ? AND user_id = ?", (link, user["id"])).rowcount:
                raise AccountError("That link is already switched off.", 404)

    def open(self, token, count=True):
        """The sealed plan behind a key. The same answer for a wrong, an old and a switched-off one."""
        now = self.store.now()
        with self.store.lock:
            row = (self.store.db.execute("SELECT id, body FROM plan_links WHERE token = ? AND (expires = 0 OR expires > ?)", (token, now)).fetchone()
                   if isinstance(token, str) and KEY.fullmatch(token) else None)
            if not row:
                raise AccountError("This link is no longer open. Ask for a new one.", 404)
            if count:
                self.store.db.execute("UPDATE plan_links SET views = views + 1, seen = ? WHERE id = ?", (now, row[0]))
        return row[1]


def show(api, method):
    """Answers /account/plan-view, the one request a client's page makes. No sign-in."""
    api._send({"plan": json.loads(api.accounts.plans.open(api.headers.get("X-Eidolarium-Plan"), method == "GET"))})


def handle(api, method, path, user):
    """Answers /account/plans... for the web handler. True when it did."""
    plans = api.accounts.plans
    if method in ("GET", "HEAD"):
        if path != "/account/plans":
            return False
        api._send({"links": plans.links(user)})
    elif path == "/account/plans/publish":
        api._send(plans.publish(user, api._body(MAX_PLAN + 4096)))
    elif path == "/account/plans/remove":
        plans.remove(user, api._body().get("id"))
        api._send({"ok": True})
    else:
        return False
    return True
