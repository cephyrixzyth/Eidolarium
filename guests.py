"""The guest page: people in the room vote, send photos and messages, ask for songs
and cheer from their own phones. It has a port of its own and can do nothing else, so
the address may go on a screen. What guests send waits here until somebody at the
studio lets it through. Standard library only."""
import base64
import binascii
import collections
import http.server
import json
import math
import pathlib
import re
import secrets
import threading
import time
import unicodedata
import urllib.parse

import site_language
from tls_server import TlsServer
from web_guard import PLAIN_POLICY, send_security_headers

ROOT = pathlib.Path(__file__).resolve().parent
PORT = 4866
FILES = {
    "guest.html": "text/html; charset=utf-8",
    "guest.js": "text/javascript",
    "guest.css": "text/css",
    "crowd-lights.js": "text/javascript",
    **site_language.ASSETS,
    "mark.svg": "image/svg+xml",
}
KINDS = ("photo", "message", "song")
MAX_OPTIONS = 8
MAX_PHOTO = 3 << 20
MAX_BODY = MAX_PHOTO * 4 // 3 + 4096
MAX_WAITING = 200           # not looked at yet
MAX_KEPT = 400              # let through
MAX_SONGS = 40_000          # in the songbook of the karaoke panel
MAX_VOTERS = 50_000
SEND_EVERY = 8.0            # seconds between two things from one phone
CHEERS_A_SECOND = 5         # from one phone
LIVE_WAIT = 20.0            # seconds a phone's request for news about the lights stays open
MAX_LIVE = 800              # phones waiting like that; the others ask every second
MAX_DRAW = 5000             # who can join one prize draw
LOOKS = ("steady", "pulse", "flash", "halves", "wave", "sparkle", "rainbow")


def clean_text(value, most):
    """One line without control characters or the marks that turn text round."""
    if not isinstance(value, str):
        return ""
    kept = "".join(" " if ch.isspace() else ch for ch in value[: most * 4] if ch.isspace() or unicodedata.category(ch) not in ("Cc", "Cf", "Cs", "Co") or ch == "\u200d")
    return " ".join(kept.split())[:most]


def plain_text(value):
    """Small letters and figures only, for searching."""
    kept = "".join(ch if ch.isalnum() else " " for ch in unicodedata.normalize("NFKD", value) if not unicodedata.combining(ch))
    return " ".join(kept.casefold().split())


def colour(value):
    return value.lower() if isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value) else None


def is_number(value):
    return type(value) in (int, float) and math.isfinite(value)


class Refused(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


class Guests:
    def __init__(self, folder, addresses=lambda: [], clock=time.monotonic):
        self.folder = pathlib.Path(folder)
        self.addresses = addresses
        self.clock = clock
        self.lock = threading.RLock()
        self.version = 0
        self.options = {"enabled": False, "port": PORT, "title": "", "photos": True, "messages": True, "songs": False, "cheer": False, "lights": False, "captions": False, "perAddress": 10}
        self.error = ""
        self.server = None
        self.poll = None
        self.raffle = None       # {id, text, open, people: {(address, phone): [number, name]}, won: [numbers]}
        self.items = []
        self.loaded = False
        self.phones = {}         # (address, phone) -> when it last sent something
        self.from_chat = {}      # message of a stream's chat -> what became of it here
        self.cheers = collections.deque()
        self.cheer_from = {}
        self.cheer_count = 0
        self.seen = {}           # (address, phone) -> when its page last asked
        self.lights = {"show": None, "beats": 0.0, "bpm": 120.0, "at": 0.0, "hit": None}
        self.live_version = 1
        self.captions = {"on": False, "lines": [], "languages": []}
        self.captions_version = 1
        self.songbook = []       # [title, the same without accents and marks]
        self.live_changed = threading.Condition(self.lock)
        self.live_waiting = 0
        self.lit = {}            # (address, phone) -> when it last asked as a light

    # ── Settings ──
    def configure(self, cfg, studio_port=0):
        if not isinstance(cfg, dict):
            return
        port = cfg.get("port")
        each = cfg.get("perAddress")
        want = {
            "enabled": cfg.get("enabled") is True,
            "port": port if type(port) is int and 1024 <= port <= 65535 and port != studio_port else PORT,
            "title": clean_text(cfg.get("title"), 80),
            "perAddress": each if type(each) is int and 0 <= each <= 10000 else 10,
            **{k: cfg.get(k) is True for k in ("photos", "messages", "songs", "cheer", "lights", "captions")},
        }
        with self.lock:
            if want == self.options:
                return
            self.live_version += 1
            self.live_changed.notify_all()
            restart = (want["enabled"], want["port"]) != (self.options["enabled"], self.options["port"])
            self.options = want
            self.version += 1
        if want["enabled"]:
            self.load()
        if restart:
            self.restart()

    def restart(self):
        old, self.server = self.server, None
        if old:
            threading.Thread(target=old.shutdown, daemon=True).start()
            old.server_close()
        self.error = ""
        with self.lock:
            self.live_news()
        if not self.options["enabled"]:
            return
        try:
            server = GuestServer(("0.0.0.0", self.options["port"]), GuestHandler)
        except OSError as exc:
            self.error = "Cannot open the guest page on port %d (%s)." % (self.options["port"], exc.strerror or exc)
            return
        server.guests = self
        self.server = server
        threading.Thread(target=server.serve_forever, daemon=True).start()

    def close(self):
        self.options = dict(self.options, enabled=False)
        self.restart()

    def info(self):
        port = self.options["port"]
        return {"enabled": self.options["enabled"], "error": self.error, "addresses": ["http://%s:%d/" % (ip, port) for ip in self.addresses()] if self.server else []}

    # ── What is kept over a restart ──
    def load(self):
        with self.lock:
            if self.loaded:
                return
            self.loaded = True
            try:
                data = json.loads((self.folder / "guests.json").read_text("utf-8"))
                items = data["items"]
            except (OSError, ValueError, KeyError, TypeError):
                return
            for it in items if isinstance(items, list) else []:
                if isinstance(it, dict) and it.get("kind") in KINDS and isinstance(it.get("id"), str) and it["id"].isalnum() and (it["kind"] != "photo" or self.photo_path(it["id"]).is_file()):
                    self.items.append({"id": it["id"], "kind": it["kind"], "text": clean_text(it.get("text"), 200), "name": clean_text(it.get("name"), 40),
                                       "at": it.get("at") if isinstance(it.get("at"), (int, float)) else 0, "ok": it.get("ok") is True})
            self.version += 1

    def photo_path(self, ident):
        return self.folder / (ident + ".jpg")

    def save(self):
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            part = self.folder / "guests.json.part"
            part.write_text(json.dumps({"items": self.items}), "utf-8")
            part.replace(self.folder / "guests.json")
        except OSError as exc:
            self.error = "What guests send cannot be saved (%s)." % (exc.strerror or exc)

    # ── For the studio ──
    def state(self):
        now = self.clock()
        with self.lock:
            while self.cheers and now - self.cheers[0][0] > 1:
                self.cheers.popleft()
            self.seen = {k: t for k, t in self.seen.items() if now - t < 15}
            return {**self.info(), "poll": self.tally(), "raffle": self.draw_state(), "items": [dict(it) for it in self.items], "cheer": [sum(n for _, n in self.cheers), self.cheer_count], "phones": len(self.seen),
                    "lit": sum(1 for t in self.lit.values() if now - t < LIVE_WAIT + 5)}

    def draw_state(self):
        r = self.raffle
        return r and {"id": r["id"], "text": r["text"], "open": r["open"], "entries": sorted(r["people"].values()), "won": list(r["won"])}

    def tally(self):
        p = self.poll
        if not p:
            return None
        left = None if p["ends"] is None or not p["open"] else max(0.0, round(p["ends"] - self.clock(), 1))
        return {"id": p["id"], "question": p["question"], "options": list(p["options"]), "counts": list(p["counts"]), "open": p["open"], "left": left, "results": p["results"]}

    def ask(self, data):
        """An order from the studio. Returns the new state."""
        what = data.get("do") if isinstance(data, dict) else None
        if what == "captions":      # several times a second, and nothing the studio does not know
            self.set_captions(data)
            return {}
        if what == "songbook":
            self.set_songbook(data)
            return {}
        with self.lock:
            if what == "open":
                options = data.get("options")
                options = [clean_text(o, 60) for o in options] if isinstance(options, list) else []
                if not 2 <= len(options) <= MAX_OPTIONS or not all(options):
                    raise Refused("A vote needs 2 to %d choices." % MAX_OPTIONS)
                seconds = data.get("seconds")
                seconds = seconds if isinstance(seconds, (int, float)) and 5 <= seconds <= 86400 else None
                self.poll = {"id": secrets.token_hex(6), "question": clean_text(data.get("question"), 120), "options": options, "votes": {}, "counts": [0] * len(options), "open": True,
                             "ends": self.clock() + seconds if seconds else None, "results": data.get("results") is not False}
            elif what == "close":
                if self.poll:
                    self.poll["open"] = False
            elif what == "forget":
                self.poll = None
            elif what == "raffle":          # a prize draw that guests join from their phones
                self.raffle = {"id": secrets.token_hex(6), "text": clean_text(data.get("text"), 120), "open": True, "next": 1, "people": {}, "won": []}
            elif what == "raffle-open":
                if self.raffle:
                    self.raffle["open"] = data.get("open") is True
            elif what == "raffle-forget":
                self.raffle = None
            elif what in ("raffle-won", "raffle-remove"):
                r = self.raffle
                who = next((w for w, (n, _) in r["people"].items() if n == data.get("number")), None) if r else None
                if who is None:
                    raise Refused("That is gone already.", 404)
                if what == "raffle-remove":
                    del r["people"][who]
                elif r["people"][who][0] not in r["won"]:
                    r["won"].append(r["people"][who][0])
            elif what in ("allow", "remove"):
                item = next((it for it in self.items if it["id"] == data.get("id")), None)
                if item is None:
                    raise Refused("That is gone already.", 404)
                if what == "allow":
                    item["ok"] = True
                    allowed = [it for it in self.items if it["ok"]]
                    for old in allowed[: max(0, len(allowed) - MAX_KEPT)]:
                        self.drop(old)
                else:
                    self.drop(item)
                self.save()
            elif what == "clear":
                for it in list(self.items):
                    self.drop(it)
                self.save()
            elif what == "lights":
                self.set_lights(data)
            elif what == "hit":
                self.lights["hit"] = {"colour": colour(data.get("colour")) or "#ffffff", "at": self.clock() + 0.15}
                self.live_news()
            else:
                raise Refused("Unknown request.")
            self.version += 1
            return self.state()

    # ── The phones as lights (crowd-lights.js draws them) ──
    def set_lights(self, data):
        show, beats, bpm = data.get("show"), data.get("beats"), data.get("bpm")
        if show is not None:
            colours = [c for c in map(colour, show.get("colours") or []) if c][:4] if isinstance(show, dict) and isinstance(show.get("colours"), list) else []
            if not colours or show.get("look") not in LOOKS:
                raise Refused("Those lights could not be read.")
            level, per_bar, blocks = show.get("level"), show.get("perBar"), show.get("blocks")
            show = {"look": show["look"], "colours": colours, "level": min(1.0, max(0.0, float(level))) if is_number(level) else 1.0,
                    "perBar": per_bar if type(per_bar) is int and 1 <= per_bar <= 16 else 4,
                    "blocks": [b for b in (clean_text(b, 30) for b in blocks[:12]) if b] if isinstance(blocks, list) else []}
        old, now = self.lights, self.clock()
        if show == old["show"] and (show is None or bpm == old["bpm"] and is_number(beats) and abs(old["beats"] + (now - old["at"]) * bpm / 60 - beats) * 60 / bpm < 0.02):
            return
        self.lights.update(show=show, beats=float(beats) if is_number(beats) else 0.0, bpm=min(400.0, max(20.0, float(bpm))) if is_number(bpm) else 120.0, at=now)
        self.live_news()

    # ── The songbook, so that a wish names a song that is there (karaoke-ui.js) ──
    def set_songbook(self, data):
        songs = data.get("songs")
        fresh = [(t, plain_text(t)) for t in (clean_text(s, 160) for s in songs[:5000]) if t] if isinstance(songs, list) else []
        with self.lock:
            self.songbook = (self.songbook + fresh if data.get("more") is True else fresh)[:MAX_SONGS]
            self.version += 1

    def find_songs(self, query):
        words = plain_text(query[:100]).split()
        with self.lock:
            book = self.songbook if self.options["songs"] else []
        return [title for title, plain in book if all(w in plain for w in words)][:30] if words else []

    # ── Captions on people's phones (captions.js makes them) ──
    def set_captions(self, data):
        language = lambda v: isinstance(v, str) and re.fullmatch(r"[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}", v)
        listed = lambda v, most: v[-most:] if isinstance(v, list) else []
        lines = []
        for line in listed(data.get("lines"), 6):
            text = line.get("text") if isinstance(line, dict) else None
            if isinstance(text, dict) and type(line.get("id")) is int:
                lines.append({"id": line["id"], "text": {k: clean_text(v, 400) for k, v in list(text.items())[:8] if k == "" or language(k)}})
        new = {"on": data.get("on") is True, "lines": lines, "languages": [v for v in listed(data.get("languages"), 7) if language(v)]}
        with self.lock:
            if new != self.captions:
                self.captions = new
                self.captions_version += 1
                self.live_changed.notify_all()

    def read_captions(self, since):
        """The captions now, or the next ones when the phone has these."""
        with self.lock:
            crowded = self.live_waiting >= MAX_LIVE
            if since == self.captions_version and not crowded:
                self.live_waiting += 1
                try:
                    self.live_changed.wait_for(lambda: since != self.captions_version or not self.options["captions"], LIVE_WAIT)
                finally:
                    self.live_waiting -= 1
            c = self.captions if self.options["captions"] else {"on": False, "lines": [], "languages": []}
            return {"version": self.captions_version, "again": 1 if crowded else 0, **c}

    def live_news(self):
        self.live_version += 1
        self.live_changed.notify_all()

    def live(self, who, since):
        """The lights now. Waits for the next change when the phone knows this one already."""
        with self.lock:
            if who[1]:
                now = self.clock()
                self.lit = {k: t for k, t in self.lit.items() if now - t < 60}
                if who in self.lit or len(self.lit) < MAX_VOTERS:
                    self.lit[who] = now
            crowded = self.live_waiting >= MAX_LIVE
            if since == self.live_version and not crowded:
                self.live_waiting += 1
                try:
                    self.live_changed.wait_for(lambda: since != self.live_version, LIVE_WAIT)
                finally:
                    self.live_waiting -= 1
            on = self.options["lights"]
            return {"version": self.live_version, "again": 1 if crowded else 0, "show": self.lights["show"] if on else None, "beats": self.lights["beats"], "bpm": self.lights["bpm"], "at": self.lights["at"],
                    "hit": self.lights["hit"] if on else None, "now": self.clock()}

    def drop(self, item):
        self.items.remove(item)
        if item["kind"] == "photo":
            try:
                self.photo_path(item["id"]).unlink()
            except OSError:
                pass

    def photo(self, ident):
        with self.lock:
            if not any(it["id"] == ident and it["kind"] == "photo" for it in self.items):
                return None
        try:
            return self.photo_path(ident).read_bytes()
        except OSError:
            return None

    # ── For guests ──
    def public(self, who):
        now = self.clock()
        with self.lock:
            if who[1] and (who in self.seen or len(self.seen) < MAX_VOTERS):
                self.seen[who] = now
            o = self.options
            poll = self.tally()
            if poll:
                self.end_if_over()
                poll["open"] = self.poll["open"]
                poll["mine"] = self.poll["votes"].get(who)
                if not poll.pop("results") or poll["mine"] is None and poll["open"]:
                    poll["counts"] = None
            draw = None
            if self.raffle and (self.raffle["open"] or who in self.raffle["people"]):
                mine = self.raffle["people"].get(who)
                draw = {"id": self.raffle["id"], "text": self.raffle["text"], "open": self.raffle["open"], "mine": mine and mine[0], "won": bool(mine) and mine[0] in self.raffle["won"]}
            return {"raffle": draw, "title": o["title"], "photos": o["photos"], "messages": o["messages"], "songs": o["songs"], "songbook": o["songs"] and bool(self.songbook), "cheer": o["cheer"], "lights": o["lights"] and bool(self.lights["show"]), "captions": o["captions"] and self.captions["on"], "poll": poll}

    def end_if_over(self):
        p = self.poll
        if p and p["open"] and p["ends"] is not None and self.clock() >= p["ends"]:
            p["open"] = False
            self.version += 1

    def tick(self):
        with self.lock:
            self.end_if_over()
            # The cheering has died down.
            if self.cheers and self.clock() - self.cheers[-1][0] > 1:
                self.version += 1

    def vote(self, who, data, own_name=False):
        """`own_name`: the voter is signed in somewhere (a stream's chat), so many may share who[0]."""
        with self.lock:
            self.end_if_over()
            p = self.poll
            choice = data.get("choice")
            if not p or data.get("poll") != p["id"] or not p["open"]:
                raise Refused("This vote is over.", 409)
            if type(choice) is not int or not 0 <= choice < len(p["options"]):
                raise Refused("Choose one of the answers.")
            votes = p["votes"]
            if who not in votes:
                each = self.options["perAddress"]
                if len(votes) >= MAX_VOTERS or each and not own_name and sum(1 for address, _ in votes if address == who[0]) >= each:
                    raise Refused("Too many votes came from this network address.", 429)
            before = votes.get(who)
            if before != choice:
                if before is not None:
                    p["counts"][before] -= 1
                p["counts"][choice] += 1
                votes[who] = choice
                self.version += 1

    def join(self, who, data):
        """Into the prize draw, once for each phone; joining again changes the name."""
        with self.lock:
            r = self.raffle
            if not r or data.get("raffle") != r["id"] or not r["open"]:
                raise Refused("This draw is closed.", 409)
            people = r["people"]
            name = clean_text(data.get("name"), 40)
            if who in people:
                people[who][1] = name
            else:
                each = self.options["perAddress"]
                if len(people) >= MAX_DRAW or each and sum(1 for address, _ in people if address == who[0]) >= each:
                    raise Refused("Too many people joined from this network address.", 429)
                people[who] = [r["next"], name]
                r["next"] += 1
            self.version += 1

    def send(self, who, data):
        kind = data.get("kind")
        if kind not in KINDS or not self.options[kind + "s"]:
            raise Refused("That is not open now.", 409)
        text, name = clean_text(data.get("text"), 200), clean_text(data.get("name"), 40)
        picture = None
        if kind == "photo":
            try:
                picture = base64.b64decode(data.get("photo") or "", validate=True)
            except (binascii.Error, TypeError, ValueError):
                picture = b""
            if len(picture) > MAX_PHOTO or picture[:3] != b"\xff\xd8\xff":
                raise Refused("That picture could not be read.")
        elif not text:
            raise Refused("Write something first.")
        now = self.clock()
        with self.lock:
            self.phones = {k: t for k, t in self.phones.items() if now - t < 60}
            if now - self.phones.get(who, -1e9) < SEND_EVERY:
                raise Refused("Wait a few seconds before the next one.", 429)
            # One address may be a whole room behind one router, but not without end.
            each = self.options["perAddress"]
            if each and sum(1 for address, _ in self.phones if address == who[0]) >= each * 2:
                raise Refused("Too much came from this network address. Try again in a minute.", 429)
            if sum(1 for it in self.items if not it["ok"]) >= MAX_WAITING:
                raise Refused("There is a lot waiting already. Try again later.", 503)
            ident = secrets.token_hex(8)
            if picture is not None:
                try:
                    self.folder.mkdir(parents=True, exist_ok=True)
                    self.photo_path(ident).write_bytes(picture)
                except OSError:
                    raise Refused("The picture could not be kept. Tell the crew.", 500) from None
            self.phones[who] = now
            self.items.append({"id": ident, "kind": kind, "text": text, "name": name, "at": round(time.time()), "ok": False})
            self.save()
            self.version += 1

    # ── From the chat of a stream (stream_chat.py) ──
    def put(self, kind, text, name, ok=False, source=""):
        with self.lock:
            text = clean_text(text, 200)
            if not text or not ok and sum(1 for it in self.items if not it["ok"]) >= MAX_WAITING:
                return
            if ok:
                allowed = [it for it in self.items if it["ok"]]
                for old in allowed[: max(0, len(allowed) + 1 - MAX_KEPT)]:
                    self.drop(old)
            ident = secrets.token_hex(8)
            self.items.append({"id": ident, "kind": kind, "text": text, "name": clean_text(name, 40), "at": round(time.time()), "ok": ok})
            if source:
                self.from_chat[source] = ident
                while len(self.from_chat) > MAX_KEPT:
                    self.from_chat.pop(next(iter(self.from_chat)))
            self.save()
            self.version += 1

    def take_back(self, sources):
        """Their moderators removed these messages, so they go here too."""
        with self.lock:
            idents = {self.from_chat.pop(s, None) for s in sources}
            found = [it for it in self.items if it["id"] in idents]
            for it in found:
                self.drop(it)
            if found:
                self.save()
                self.version += 1

    def cheer(self, who, data):
        if not self.options["cheer"]:
            raise Refused("That is not open now.", 409)
        n = data.get("n")
        n = n if type(n) is int and n > 0 else 1
        now = self.clock()
        with self.lock:
            last, spent = self.cheer_from.get(who, (now, 0.0))
            spent = max(0.0, spent - (now - last) * CHEERS_A_SECOND)
            n = min(n, int(CHEERS_A_SECOND * 2 - spent))
            if n <= 0:
                return
            if len(self.cheer_from) > 5000:
                self.cheer_from = {k: v for k, v in self.cheer_from.items() if now - v[0] < 10}
            self.cheer_from[who] = (now, spent + n)
            self.cheers.append((now, n))
            self.cheer_count += n
            self.version += 1


class GuestServer(TlsServer):
    # A whole room may open the page or vote at the same moment.
    request_queue_size = 256
    guests = None


class GuestHandler(http.server.BaseHTTPRequestHandler):
    server_version = "EidolariumGuests/1"
    timeout = 20

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        send_security_headers(self, PLAIN_POLICY)
        super().end_headers()

    def answer(self, data, kind, status=200, cache="no-store"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", cache)
        self.end_headers()
        self.wfile.write(data)

    def json(self, obj, status=200):
        self.answer(json.dumps(obj).encode("utf-8"), "application/json", status)

    def who(self):
        phone = self.headers.get("X-Guest", "")
        return self.client_address[0], phone if len(phone) == 32 and phone.isalnum() and phone.isascii() else ""

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/guest":
            return self.json(self.server.guests.public(self.who()))
        if path == "/api/language":
            return self.json(site_language.site.info())
        if path == "/api/clock":
            return self.json({"now": self.server.guests.clock()})
        if path == "/api/live":
            since = self.path.partition("?since=")[2]
            return self.json(self.server.guests.live(self.who(), int(since) if since.isdecimal() and len(since) < 12 else -1))
        if path == "/api/songbook":
            query = urllib.parse.parse_qs(self.path.partition("?")[2]).get("q", [""])[0]
            return self.json({"songs": self.server.guests.find_songs(query)})
        if path == "/api/captions":
            since = self.path.partition("?since=")[2]
            return self.json(self.server.guests.read_captions(int(since) if since.isdecimal() and len(since) < 12 else -1))
        name = "guest.html" if path == "/" else path[1:]
        if name not in FILES:
            return self.send_error(404, "Not found")
        try:
            self.answer((ROOT / name).read_bytes(), FILES[name], cache="no-cache")
        except OSError:
            self.send_error(404, "Not found")

    def do_POST(self):
        guests, who = self.server.guests, self.who()
        todo = {"/api/vote": guests.vote, "/api/join": guests.join, "/api/send": guests.send, "/api/cheer": guests.cheer}.get(self.path)
        try:
            if todo is None:
                raise Refused("Not found", 404)
            # The header also keeps other web pages out: they may not send it here.
            if not who[1]:
                raise Refused("Reload this page and try again.", 403)
            length = self.headers.get("Content-Length", "")
            if not length.isdecimal() or int(length) > (MAX_BODY if self.path == "/api/send" else 4096):
                raise Refused("That is too large.", 413)
            try:
                data = json.loads(self.rfile.read(int(length)))
            except ValueError:
                data = None
            if not isinstance(data, dict):
                raise Refused("That could not be read.")
            todo(who, data)
            self.json(guests.public(who))
        except Refused as exc:
            self.close_connection = True
            self.json({"error": str(exc)}, exc.status)
