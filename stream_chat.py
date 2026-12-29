"""Reads the chat of a Twitch channel and of a YouTube live stream, so that the people
watching at home can vote, send words to the picture and set things off. Twitch is read
without signing in, YouTube with an API key of the user's own. It never writes in a chat.
Standard library only."""
import collections
import json
import re
import secrets
import socket
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from guests import Refused, clean_text

TWITCH = ("irc.chat.twitch.tv", 6697)
YOUTUBE = "https://www.googleapis.com/youtube/v3"
KEPT = 200                  # messages the studio can still catch up on
MOST_AT_ONCE = 60           # in one report to the studio
MAX_LINE = 16384
SAY_EVERY = 20.0            # seconds between two things from one person
MAX_PEOPLE = 5000
CHANNEL = re.compile(r"(?:https?://)?(?:www\.|m\.)?(?:twitch\.tv/)?@?#?([A-Za-z0-9_]{2,25})/?(?:\?.*)?$")
VIDEO = re.compile(r"[A-Za-z0-9_-]{11}")
JOINED = {"sub", "resub", "subgift", "submysterygift", "giftpaidupgrade", "primepaidupgrade"}


def channel_name(text):
    m = CHANNEL.match(text.strip()) if isinstance(text, str) else None
    return m[1].lower() if m else ""


def video_id(text):
    """The id of a YouTube video, from its address or on its own."""
    text = text.strip() if isinstance(text, str) else ""
    if VIDEO.fullmatch(text):
        return text
    try:
        parts = urllib.parse.urlsplit(text if "://" in text else "https://" + text)
    except ValueError:
        return ""
    host = (parts.hostname or "").removeprefix("www.").removeprefix("m.")
    if host == "youtu.be":
        found = parts.path[1:]
    elif host in ("youtube.com", "studio.youtube.com"):
        path = parts.path.strip("/").split("/")
        found = (urllib.parse.parse_qs(parts.query).get("v") or [""])[0] or (path[1] if len(path) > 1 and path[0] in ("live", "video", "embed") else "")
    else:
        found = ""
    return found if VIDEO.fullmatch(found) else ""


def irc_line(line):
    """{tags, nick, command, args} of one line from the Twitch chat."""
    tags = {}
    if line.startswith("@"):
        raw, _, line = line[1:].partition(" ")
        for part in raw.split(";"):
            key, _, value = part.partition("=")
            tags[key] = re.sub(r"\\(.?)", lambda m: {":": ";", "s": " ", "r": "\r", "n": "\n"}.get(m[1], m[1]), value)
    nick = ""
    if line.startswith(":"):
        source, _, line = line[1:].partition(" ")
        nick = source.partition("!")[0]
    head, colon, last = line.partition(" :")
    args = head.split()
    return {"tags": tags, "nick": nick, "command": args[0] if args else "", "args": args[1:] + ([last] if colon else [])}


def number(value):
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return 0


def twitch_message(msg):
    """A line of the chat as a message for the studio, or None."""
    tags, args = msg["tags"], msg["args"]
    if msg["command"] not in ("PRIVMSG", "USERNOTICE"):
        return None
    badges = {b.partition("/")[0] for b in tags.get("badges", "").split(",")}
    text = args[1] if len(args) > 1 else ""
    if text.startswith("\x01ACTION "):
        text = text[8:].rstrip("\x01")
    out = {
        "id": tags.get("id", ""), "from": "twitch", "who": tags.get("user-id") or msg["nick"], "name": tags.get("display-name") or tags.get("login") or msg["nick"], "text": text,
        "color": tags.get("color", ""), "crew": tags.get("mod") == "1" or bool(badges & {"broadcaster", "moderator"}), "member": tags.get("subscriber") == "1" or bool(badges & {"subscriber", "founder"}),
    }
    if msg["command"] == "USERNOTICE":
        kind = tags.get("msg-id", "")
        if kind == "raid":
            out.update(what="raid", amount=number(tags.get("msg-param-viewerCount")))
        elif kind in JOINED:
            out.update(what="joined", amount=max(1, number(tags.get("msg-param-mass-gift-count"))), member=True)
        elif not text:
            return None
    elif number(tags.get("bits")):
        out.update(what="bits", amount=number(tags["bits"]))
    elif tags.get("custom-reward-id"):
        out.update(what="reward", reward=tags["custom-reward-id"][:60])
    return out


def youtube_message(item):
    s, a = item.get("snippet") or {}, item.get("authorDetails") or {}
    kind = s.get("type")
    out = {"id": item.get("id") or "", "from": "youtube", "who": a.get("channelId") or "", "name": a.get("displayName") or "", "text": (s.get("textMessageDetails") or {}).get("messageText") or s.get("displayMessage") or "",
           "color": "", "crew": bool(a.get("isChatModerator") or a.get("isChatOwner")), "member": bool(a.get("isChatSponsor"))}
    if kind == "textMessageEvent":
        return out
    if kind in ("superChatEvent", "superStickerEvent"):
        d = s.get("superChatDetails") or s.get("superStickerDetails") or {}
        return {**out, "text": d.get("userComment") or "", "what": "money", "amount": number(d.get("amountMicros")) / 1e6, "money": clean_text(d.get("amountDisplayString"), 20)}
    if kind in ("newSponsorEvent", "memberMilestoneChatEvent", "membershipGiftingEvent"):
        many = number((s.get("membershipGiftingDetails") or {}).get("giftMembershipsCount"))
        return {**out, "text": (s.get("memberMilestoneChatDetails") or {}).get("userComment") or "", "what": "joined", "amount": max(1, many), "member": True}
    return None


def chosen(text, options):
    """Which answer of a vote a message names: "2", "!2", "!vote 2" or the answer itself."""
    words = " ".join(text.split()).casefold()
    words = re.sub(r"^!vote ", "", words).lstrip("!#")
    if re.fullmatch(r"\d", words):
        return int(words) - 1 if 1 <= int(words) <= len(options) else None
    return next((i for i, o in enumerate(options) if " ".join(o.split()).casefold() == words), None)


class StreamChat:
    """`changed()` is called whenever there is something new for the studio."""

    def __init__(self, guests, changed=lambda: None, twitch=None, youtube=None, tls=None):
        self.guests, self.changed = guests, changed
        self.twitch_at, self.youtube_at = twitch or TWITCH, youtube or YOUTUBE
        self.tls = ssl.create_default_context() if tls is None else tls
        self.lock = threading.RLock()
        self.options = {"twitch": "", "youtube": "", "key": "", "every": 8, "vote": True, "say": "off", "songs": False}
        self.runs = {"twitch": 0, "youtube": 0}     # Counts up with every new connection wanted; older threads stop.
        self.stops = {}
        self.status = {"twitch": {"state": "off", "error": ""}, "youtube": {"state": "off", "error": ""}}
        self.messages = collections.deque(maxlen=KEPT)
        self.gone = collections.deque(maxlen=KEPT)
        self.count = 0
        self.version = 0
        self.said = {}
        self.sock = None

    @property
    def on(self):
        return bool(self.options["twitch"] or self.options["youtube"])

    def configure(self, cfg):
        cfg = cfg if isinstance(cfg, dict) else {}
        text = lambda k, most: cfg[k].strip()[:most] if isinstance(cfg.get(k), str) else ""
        every = cfg.get("every")
        on = cfg.get("enabled") is True
        want = {"twitch": channel_name(text("twitch", 200)) if on else "", "youtube": video_id(text("youtube", 300)) if on else "", "key": text("key", 200),
                "every": min(120, max(2, every)) if type(every) in (int, float) else 8, "vote": cfg.get("vote") is not False, "say": cfg.get("say") if cfg.get("say") in ("ask", "show") else "off", "songs": cfg.get("songs") is True}
        with self.lock:
            old, self.options = self.options, want
        if on and (want["say"] != "off" or want["songs"]):
            self.guests.load()
        if want["twitch"] != old["twitch"]:
            self._restart("twitch", self._twitch)
        if (want["youtube"], want["key"]) != (old["youtube"], old["key"]):
            self._restart("youtube", self._youtube)
        if on and text("twitch", 200) and not want["twitch"]:
            self._tell("twitch", "error", "That is not the name of a Twitch channel.")
        if on and text("youtube", 300) and not want["youtube"]:
            self._tell("youtube", "error", "That is not the address of a YouTube stream.")

    def close(self):
        self.configure({})

    def info(self):
        with self.lock:
            return {k: dict(v) for k, v in self.status.items()}

    def event(self, since):
        """What came after version `since`. Old messages carry their age, so nothing is set off twice."""
        now = time.monotonic()
        with self.lock:
            fresh = [m for m in self.messages if m["n"] > since][-MOST_AT_ONCE:]
            gone = [g for n, g in self.gone if n > since]
            return {"kind": "chat", "status": self.info(), "messages": [{**{k: v for k, v in m.items() if k not in ("n", "at")}, "age": round(now - m["at"], 1)} for m in fresh], "gone": gone}

    def _tell(self, where, state, error=""):
        with self.lock:
            if self.status[where] == {"state": state, "error": error}:
                return
            self.status[where] = {"state": state, "error": error}
            self.version += 1
        self.changed()

    # ── What people write ──
    def take(self, msg):
        msg = {**msg, "id": msg["from"][0] + (clean_text(str(msg["id"]), 200) or secrets.token_hex(6)), "who": clean_text(str(msg["who"]), 80), "name": clean_text(msg["name"], 40), "text": clean_text(msg["text"], 300),
               "color": msg["color"] if re.fullmatch(r"#[0-9a-fA-F]{6}", msg["color"]) else ""}
        with self.lock:
            self.version += 1
            self.count += 1
            self.messages.append({**msg, "n": self.version, "at": time.monotonic()})
        self._join_in(msg)
        self.changed()

    def _join_in(self, msg):
        o, guests, who = self.options, self.guests, (msg["from"], msg["who"])
        poll = guests.poll
        if o["vote"] and poll and poll["open"] and msg["who"]:
            choice = chosen(msg["text"], poll["options"])
            if choice is not None:
                try:
                    guests.vote(who, {"poll": poll["id"], "choice": choice}, own_name=True)
                except Refused:
                    pass
                return
        m = re.match(r"!(say|song)\s+(.+)", msg["text"], re.I)
        if not m or (o["say"] == "off" if m[1].lower() == "say" else not o["songs"]):
            return
        now = time.monotonic()
        with self.lock:
            if now - self.said.get(who, -1e9) < SAY_EVERY:
                return
            if len(self.said) > MAX_PEOPLE:
                self.said = {k: t for k, t in self.said.items() if now - t < SAY_EVERY}
            self.said[who] = now
        song = m[1].lower() == "song"
        guests.put("song" if song else "message", m[2], msg["name"], ok=not song and o["say"] == "show", source=msg["id"])

    def remove(self, where, ident=None, who=None):
        """A moderator took back one message, everything of one person, or the whole chat."""
        with self.lock:
            ids = [m["id"] for m in self.messages if m["from"] == where and (ident is None or m["id"] == where[0] + ident) and (who is None or m["who"] == who)]
            if not ids:
                return
            self.version += 1
            self.messages = collections.deque((m for m in self.messages if m["id"] not in ids), KEPT)
            self.gone.extend((self.version, i) for i in ids)
        self.guests.take_back(ids)
        self.changed()

    # ── Connections ──
    def _restart(self, where, work):
        with self.lock:
            self.runs[where] += 1
            run = self.runs[where]
            stop = self.stops.get(where)
            self.stops[where] = fresh = threading.Event()
            sock = self.sock if where == "twitch" else None
        if stop:
            stop.set()
        if sock:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
        if not self.options[where]:
            return self._tell(where, "off")
        self._tell(where, "connecting")
        threading.Thread(target=self._keep, args=(where, work, run, fresh), daemon=True).start()

    def _keep(self, where, work, run, stop):
        wait = 2
        while self.runs[where] == run:
            began = time.monotonic()
            try:
                error = work(stop)
            except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
                error = "The chat could not be read (%s)." % (getattr(exc, "strerror", None) or type(exc).__name__)
            if self.runs[where] != run or stop.is_set():
                return
            self._tell(where, "error", error or "The chat closed the connection.")
            wait = 2 if time.monotonic() - began > 60 else min(120, wait * 2)
            if stop.wait(wait):
                return

    def _twitch(self, stop):
        channel = self.options["twitch"]
        with socket.create_connection(self.twitch_at, timeout=15) as plain:
            sock = self.tls.wrap_socket(plain, server_hostname=self.twitch_at[0]) if self.tls else plain
            with sock:
                self.sock = sock
                # Reading needs no account: this is Twitch's own name for a guest.
                sock.sendall(("CAP REQ :twitch.tv/tags twitch.tv/commands\r\nPASS guest\r\nNICK justinfan%d\r\nJOIN #%s\r\n" % (10000 + secrets.randbelow(80000), channel)).encode())
                sock.settimeout(360)    # Twitch asks for a sign of life every five minutes.
                rest = b""
                while not stop.is_set():
                    data = sock.recv(65536)
                    if not data:
                        return ""
                    *lines, rest = (rest + data).split(b"\r\n")
                    if len(rest) > MAX_LINE:
                        rest = b""
                    for line in lines:
                        msg = irc_line(line.decode("utf-8", "replace"))
                        what = msg["command"]
                        if what == "PING":
                            sock.sendall(("PONG :%s\r\n" % (msg["args"][-1] if msg["args"] else "")).encode())
                        elif what == "ROOMSTATE":
                            self._tell("twitch", "connected")
                        elif what == "RECONNECT":
                            return "Twitch asked to connect again."
                        elif what == "CLEARMSG":
                            self.remove("twitch", ident=msg["tags"].get("target-msg-id", ""))
                        elif what == "CLEARCHAT":
                            self.remove("twitch", who=msg["tags"].get("target-user-id") if len(msg["args"]) > 1 else None)
                        else:
                            found = twitch_message(msg)
                            if found:
                                self.take(found)
        return ""

    def _ask_youtube(self, path, **query):
        request = urllib.request.Request("%s/%s?%s" % (self.youtube_at, path, urllib.parse.urlencode(query)), headers={"X-Goog-Api-Key": self.options["key"], "User-Agent": "EidolariumStudio/1.0"})
        with urllib.request.urlopen(request, timeout=20) as answer:
            return json.loads(answer.read(8 << 20))

    def _youtube(self, stop):
        if not self.options["key"]:
            return "Enter a YouTube API key."
        try:
            found = self._ask_youtube("videos", part="liveStreamingDetails", id=self.options["youtube"]).get("items") or []
            chat = (found[0].get("liveStreamingDetails") or {}).get("activeLiveChatId") if found else None
            if not chat:
                return "That stream is not live, or its chat is off." if found else "YouTube does not know that stream."
            page, first = None, True
            while not stop.is_set():
                data = self._ask_youtube("liveChat/messages", liveChatId=chat, part="id,snippet,authorDetails", **({"pageToken": page} if page else {}))
                self._tell("youtube", "connected")
                page = data.get("nextPageToken") or page
                for item in data.get("items") or []:
                    kind = (item.get("snippet") or {}).get("type")
                    if kind == "messageDeletedEvent":
                        self.remove("youtube", ident=item["snippet"]["messageDeletedDetails"]["deletedMessageId"])
                    elif kind == "userBannedEvent":
                        self.remove("youtube", who=item["snippet"]["userBannedDetails"]["bannedUserDetails"]["channelId"])
                    elif not first:         # The first answer is what was written before.
                        found = youtube_message(item)
                        if found:
                            self.take(found)
                if data.get("offlineAt"):
                    return "The stream has ended."
                first = False
                if stop.wait(max(self.options["every"], number(data.get("pollingIntervalMillis")) / 1000)):
                    return ""
        except urllib.error.HTTPError as exc:
            try:
                reason = json.loads(exc.read(65536))["error"]["errors"][0]["reason"]
            except (OSError, ValueError, KeyError, IndexError, TypeError):
                reason = ""
            return {"quotaExceeded": "Today's allowance of this YouTube API key is used up.", "liveChatEnded": "The stream has ended.", "liveChatDisabled": "The chat of that stream is off.",
                    "badRequest": "YouTube did not accept the API key.", "keyInvalid": "YouTube did not accept the API key.", "accessNotConfigured": "Turn on the YouTube Data API v3 for this key in the Google Cloud console.",
                    }.get(reason, "YouTube answered %d." % exc.code)
        return ""
