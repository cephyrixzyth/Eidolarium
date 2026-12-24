"""Tempo and beat from Denon DJ and Numark players over StagelinQ. Standard library only.

A player announces itself on UDP port 51337. This follower announces itself too, asks the
player where its services are, and listens to two of them: BeatInfo (beat position and
tempo of each deck) and StateMap (which deck plays, which is the tempo master, the track).
It never changes anything on a player. The message layouts follow the MIT-licensed
go-stagelinq (icedream) and StageLinq (chrisle) projects.
"""
import json
import os
import socket
import struct
import threading
import time

PORT = 51337
MARK = b"airD"
HOWDY, EXIT = "DISCOVERER_HOWDY_", "DISCOVERER_EXIT_"
NAME, SOFTWARE = "eidolarium", "eidolarium"
DECKS = 4
STATES = [s % n for n in range(1, DECKS + 1) for s in
          ("/Engine/Deck%d/PlayState", "/Client/Deck%d/DeckIsMaster", "/Engine/Deck%d/Track/SongName", "/Engine/Deck%d/Track/ArtistName")]
MAX_MESSAGE = 1 << 20
STALE = 3.0


def text(value):
    raw = value.encode("utf-16-be")
    return struct.pack(">I", len(raw)) + raw


class Reader:
    def __init__(self, data):
        self.data, self.at = data, 0

    def take(self, n):
        if self.at + n > len(self.data):
            raise ValueError("cut short")
        self.at += n
        return self.data[self.at - n:self.at]

    def number(self, form):
        return struct.unpack(">" + form, self.take(struct.calcsize(form)))[0]

    def text(self):
        return self.take(self.number("I")).decode("utf-16-be", "replace")


def announcement(token, action=HOWDY):
    return MARK + token + text(NAME) + text(action) + text(SOFTWARE) + text("1.0") + struct.pack(">H", 0)


def parse_announcement(data):
    """{"token", "name", "action", "software", "port"} or None."""
    try:
        r = Reader(data)
        if r.take(4) != MARK:
            return None
        return {"token": r.take(16), "name": r.text(), "action": r.text(), "software": r.text(), "version": r.text(), "port": r.number("H")}
    except (ValueError, struct.error):
        return None


def parse_beats(data):
    """[(beat, beats in the track, bpm)] for each deck, or None."""
    try:
        r = Reader(data)
        if r.number("I") != 2:
            return None
        r.take(8)
        return [(r.number("d"), r.number("d"), r.number("d")) for _ in range(min(8, r.number("I")))]
    except (ValueError, struct.error):
        return None


def parse_state(data):
    """(name, value) of a StateMap message, or None."""
    try:
        r = Reader(data)
        if r.take(4) != b"smaa" or r.number("I") != 0:
            return None
        name, value = r.text(), json.loads(r.text())
    except (ValueError, struct.error):
        return None
    if not isinstance(value, dict):
        return None
    return name, value.get("state", value.get("string", value.get("value")))


class Player:
    """One device: its main connection and the two services."""

    def __init__(self, host, port, token, name, owner):
        self.host, self.port, self.name, self.owner = host, port, name, owner
        self.token = token
        self.decks = {}
        self.closed = False
        self.socks = []
        self.seen = time.monotonic()
        threading.Thread(target=self._guard, args=(self._main,), daemon=True).start()

    def _guard(self, run, *args):
        try:
            run(*args)
        except (OSError, ValueError, struct.error) as exc:
            if not self.closed:
                self.owner.error = "%s: %s" % (self.name or self.host, getattr(exc, "strerror", None) or exc)
        finally:
            # One part gone: start over with the next announcement.
            self.close()

    def close(self):
        self.closed = True
        for sock in self.socks:
            try:
                sock.shutdown(socket.SHUT_RDWR)  # wakes a thread that is reading from it
            except OSError:
                pass
            sock.close()

    def _connect(self, port):
        sock = socket.create_connection((self.host, port), timeout=4)
        self.socks.append(sock)
        if self.closed:
            sock.close()
            raise OSError("closed")
        return sock

    def _exact(self, sock, n):
        data = b""
        while len(data) < n:
            part = sock.recv(n - len(data))
            if not part:
                raise OSError("it closed the connection")
            data += part
        return data

    def _main(self):
        sock, mine = self._connect(self.port), self.owner.token
        sock.sendall(struct.pack(">I", 2) + mine)
        started, beat = set(), time.monotonic()
        sock.settimeout(0.25)
        head = b""
        while not self.closed:
            if time.monotonic() - beat > 0.25:
                beat = time.monotonic()
                sock.sendall(struct.pack(">I", 1) + mine + self.token + bytes(8))
            try:
                part = sock.recv(20 - len(head))
            except socket.timeout:
                continue
            if not part:
                raise OSError("it closed the connection")
            head += part
            if len(head) < 20:
                continue
            kind, head = struct.unpack(">I", head[:4])[0], b""
            sock.settimeout(4)
            if kind == 0:
                size = struct.unpack(">I", self._exact(sock, 4))[0]
                if size > 1024:
                    raise OSError("it sent something unknown")
                name = self._exact(sock, size).decode("utf-16-be", "replace")
                port = struct.unpack(">H", self._exact(sock, 2))[0]
                if name in ("BeatInfo", "StateMap") and name not in started:
                    started.add(name)
                    threading.Thread(target=self._guard, args=(self._service, name, port), daemon=True).start()
            elif kind == 1:
                self._exact(sock, 24)
                self.seen = time.monotonic()
            elif kind != 2:
                raise OSError("it sent something unknown")
            sock.settimeout(0.25)

    def _service(self, name, port):
        sock = self._connect(port)
        sock.settimeout(None)
        sock.sendall(struct.pack(">I", 0) + self.owner.token + text(name) + struct.pack(">H", sock.getsockname()[1]))
        if name == "BeatInfo":
            sock.sendall(struct.pack(">II", 4, 0))
        else:
            for state in STATES:
                body = b"smaa" + struct.pack(">I", 0x7D2) + text(state) + struct.pack(">I", 0)
                sock.sendall(struct.pack(">I", len(body)) + body)
        while not self.closed:
            size = struct.unpack(">I", self._exact(sock, 4))[0]
            if size > MAX_MESSAGE:
                raise OSError("it sent something unknown")
            data = self._exact(sock, size)
            if name == "BeatInfo":
                beats = parse_beats(data)
                if beats:
                    self.owner.beats(self, beats, time.monotonic())
            else:
                state = parse_state(data)
                if state:
                    self.state(*state)

    def state(self, name, value):
        parts = name.split("/")
        if len(parts) < 4 or not parts[2].startswith("Deck") or not parts[2][4:].isdigit():
            return
        deck = self.decks.setdefault(int(parts[2][4:]), {})
        key = {"PlayState": "playing", "DeckIsMaster": "master", "SongName": "title", "ArtistName": "artist"}.get(parts[-1])
        if key in ("playing", "master"):
            deck[key] = value is True
        elif key:
            deck[key] = str(value or "")[:200]


class StagelinqFollower:
    """The same shape as ProDjLinkFollower: start, stop, devices, current_master, error."""

    def __init__(self, report, player=0, port=PORT, targets=("255.255.255.255",), rate=0.05):
        self.report, self.player, self.port, self.targets, self.rate = report, player, port, targets, rate
        self.token = os.urandom(16)
        self.error = ""
        self.players = {}
        self.sock = None
        self.following = None
        self.last = 0.0
        self.lock = threading.Lock()

    def start(self):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            if hasattr(socket, "SO_REUSEPORT"):
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
            sock.bind(("", self.port))
        except OSError as exc:
            sock.close()
            self.error = "Cannot listen on port %d (%s). Close other StagelinQ software on this computer." % (self.port, exc.strerror or exc)
            return
        sock.settimeout(0.5)
        self.sock = sock
        threading.Thread(target=self._loop, args=(sock,), daemon=True).start()

    def stop(self):
        sock, self.sock = self.sock, None
        for player in list(self.players.values()):
            player.close()
        if sock:
            self._say(sock, EXIT)
            sock.close()

    def _say(self, sock, action=HOWDY):
        for target in self.targets:
            try:
                sock.sendto(announcement(self.token, action), (target, self.port))
            except OSError:
                pass

    def _loop(self, sock):
        said = 0.0
        while self.sock is sock:
            if time.monotonic() - said > 1:
                said = time.monotonic()
                self._say(sock)
            try:
                data, (host, _) = sock.recvfrom(2048)
            except socket.timeout:
                continue
            except OSError:
                return
            self.handle(data, host)

    def handle(self, data, host):
        found = parse_announcement(data)
        # Other software that listens, as this does, has no port to connect to.
        if not found or found["token"] == self.token or not found["port"]:
            return
        key = (host, found["token"])
        known = self.players.get(key)
        if found["action"] == EXIT:
            if known:
                self.players.pop(key).close()
        elif not known or known.closed:
            self.players[key] = Player(host, found["port"], found["token"], found["name"], self)

    def decks(self):
        """{number: (player, deck of that player)}: numbered through all players, by address."""
        out, first = {}, 1
        for _, player in sorted(self.players.items()):
            if player.closed:
                continue
            count = max([n for n, d in player.decks.items() if "bpm" in d] or [0])
            for n in range(1, count + 1):
                out[first + n - 1] = (player, player.decks.setdefault(n, {}))
            first += count
        return out

    @property
    def devices(self):
        return {n: {"player": n, "name": (d.get("title") or p.name)[:60], "bpm": round(d.get("bpm") or 0, 2), "seen": d.get("seen", 0)} for n, (p, d) in self.decks().items()}

    def current_master(self, now):
        return next((n for n, (_, d) in self.decks().items() if d.get("master") and now - d.get("seen", 0) < STALE), None)

    def beats(self, player, beats, now):
        with self.lock:
            for n, (beat, _, bpm) in enumerate(beats, 1):
                deck = player.decks.setdefault(n, {})
                # BeatInfo alone tells a running deck too, before or without StateMap.
                deck["moving"] = beat != deck.get("beat")
                deck.update(beat=beat, bpm=bpm, seen=now)
            decks = self.decks()
            running = lambda n: n in decks and decks[n][1].get("playing", decks[n][1].get("moving")) and 20 <= decks[n][1].get("bpm", 0) <= 400 and now - decks[n][1]["seen"] < STALE
            if self.player:
                pick = self.player
            else:
                master = self.current_master(now)
                pick = master if running(master) else self.following if running(self.following) else next((n for n in decks if running(n)), None)
            if not running(pick) or decks[pick][0] is not player or (pick == self.following and now - self.last < self.rate):
                return
            self.following, self.last = pick, now
            deck = decks[pick][1]
            out = {"source": "stagelinq", "bpm": round(deck["bpm"], 2), "beat": 4000.0 + deck["beat"], "at": now, "peers": len(decks), "player": pick,
                   "playerName": player.name, "playing": True, "master": self.current_master(now), "track": {"title": deck.get("title", ""), "artist": deck.get("artist", "")}}
        self.report(out)
