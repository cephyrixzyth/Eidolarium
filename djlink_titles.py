"""Track titles from Pioneer players over Pro DJ Link. Standard library only.

Players tell what they have loaded only to devices that announce themselves as one of them, and
answer questions about a track only to numbers 1 to 4. So, when the person asks for titles, this
takes a free number, says hello every second and a half as rekordbox and mixers do, and asks the
player that holds the track (its USB stick, card or computer) for the title, artist and album.

The protocol is described by Deep Symmetry at djl-analysis.deepsymmetry.org."""
import socket
import struct
import threading
import time
import uuid

MAGIC = b"Qspt1WmJOL"
ANNOUNCE_PORT = 50000
ASK_PORT = 12523
NAME = b"Eidolarium"
HELLO_EVERY = 1.5
LISTEN_FIRST = 4.0  # A player says hello every second and a half, so by then all have.
DEVICE_STALE = 8.0
WORDS = {0x0004: "title", 0x0007: "artist", 0x0002: "album"}
NO_NUMBER = "Track titles need a free player number from 1 to 4, and all four are in use."


# -- Hello -------------------------------------------------------------------

def hello_packet(number, mac, ip, peers=1):
    return MAGIC + b"\x06\x00" + NAME.ljust(20, b"\0") + b"\x01\x02\x00\x36" + bytes((number, 1)) + mac + socket.inet_aton(ip) + bytes((max(1, min(255, peers)), 0, 0, 0, 1, 0))


def parse_hello(data):
    """(number, name, address) from a player's or mixer's hello, or None."""
    if len(data) < 0x36 or data[:10] != MAGIC or data[10] != 6:
        return None
    return data[0x24], data[0x0C:0x20].split(b"\0", 1)[0].decode("ascii", "replace").strip(), socket.inet_ntoa(data[0x2C:0x30])


def parse_loaded(data):
    """What a player's status says it has loaded: (player that holds it, slot, kind, number), or None."""
    if len(data) < 0x30 or data[:10] != MAGIC or data[10] != 0x0A or not data[0x28] or not data[0x29]:
        return None
    number = int.from_bytes(data[0x2C:0x30], "big")
    return (data[0x28], data[0x29], data[0x2A], number) if number else None


# -- Questions about a track -------------------------------------------------

def number_field(value, size=4):
    return {1: b"\x0f", 2: b"\x10", 4: b"\x11"}[size] + value.to_bytes(size, "big")


def message(transaction, kind, *numbers):
    """A question whose arguments are all numbers, which is all that titles need."""
    return (number_field(0x872349AE) + number_field(transaction) + number_field(kind, 2) + number_field(len(numbers), 1)
            + b"\x14\0\0\0\x0c" + (b"\x06" * len(numbers)).ljust(12, b"\0") + b"".join(number_field(n) for n in numbers))


class Answers:
    """Reads the player's messages field by field."""

    def __init__(self, sock):
        self.sock = sock
        self.left = 4 << 20  # More than any answer about one track and its cover.

    def take(self, n):
        self.left -= n
        if self.left < 0:
            raise ValueError("the answer is too long")
        out = b""
        while len(out) < n:
            part = self.sock.recv(n - len(out))
            if not part:
                raise ConnectionError("the player hung up")
            out += part
        return out

    def field(self):
        kind = self.take(1)[0]
        if kind in (0x0F, 0x10, 0x11):
            return int.from_bytes(self.take({0x0F: 1, 0x10: 2, 0x11: 4}[kind]), "big")
        size = int.from_bytes(self.take(4), "big")
        if kind == 0x14:
            return self.take(size)
        if kind == 0x26:
            return self.take(size * 2).decode("utf-16-be", "replace").split("\0", 1)[0]
        raise ValueError("an unknown field")

    def message(self):
        """(kind, [argument])."""
        if self.field() != 0x872349AE:
            raise ValueError("not a message")
        self.field()
        kind, count = self.field(), self.field()
        self.field()
        return kind, [self.field() for _ in range(count)]


def ask_track(host, me, loaded, timeout=4.0):
    """{"title", "artist", "album"} of a loaded track, and its cover as "picture" when it
    has one, from the player at `host`."""
    _, slot, kind, number = loaded
    with socket.create_connection((host, ASK_PORT), timeout=timeout) as sock:
        sock.sendall(b"\0\0\0\x0fRemoteDBServer\0")
        port = int.from_bytes(Answers(sock).take(2), "big")
    if port in (0, 0xFFFF):
        raise ValueError("it shares no tracks")
    with socket.create_connection((host, port), timeout=timeout) as sock:
        answers = Answers(sock)
        sock.sendall(number_field(1))
        answers.field()
        sock.sendall(message(0xFFFFFFFE, 0, me))
        answers.message()
        place = me << 24 | 1 << 16 | slot << 8 | kind
        # Tracks that rekordbox prepared, or anything else on the stick or disc.
        sock.sendall(message(1, 0x2002 if kind == 1 else 0x2202, place, number))
        found, args = answers.message()
        count = args[1] if found == 0x4000 and len(args) > 1 else 0
        if not 0 < count < 256:
            return None
        sock.sendall(message(2, 0x3000, place, 0, count, 0, count, 0))
        out, art = {"title": "", "artist": "", "album": ""}, 0
        for _ in range(count + 2):
            found, args = answers.message()
            if found == 0x4201:
                break
            if found == 0x4101 and len(args) > 6 and isinstance(args[6], int) and isinstance(args[3], str):
                word = WORDS.get(args[6] & 0xFFFF)
                if word:
                    out[word] = args[3].strip()[:300]
                if word == "title" and len(args) > 8 and isinstance(args[8], int):
                    art = args[8]
        if art:
            try:
                sock.sendall(message(3, 0x2003, me << 24 | 8 << 16 | slot << 8 | kind, art))
                picture = next((a for a in answers.message()[1] if isinstance(a, bytes)), b"")
                out.update({"picture": picture} if picture else {})
            except (OSError, ValueError):
                pass  # The words are worth having without the picture.
        return out if out["title"] else None


# -- The follower ------------------------------------------------------------

def own_address(host):
    """This computer's address on the network where `host` is."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.connect((host, 9))
        return probe.getsockname()[0]


def broadcast_of(address):
    parts = address.split(".")
    return "169.254.255.255" if parts[:2] == ["169", "254"] else ".".join(parts[:3]) + ".255"


class TitleReader:
    """Keeps `tracks`: {player: {"title", "artist", "album"}} for what every player has loaded."""

    def __init__(self, port=ANNOUNCE_PORT, ask=ask_track, listen_first=LISTEN_FIRST):
        self.port, self.ask, self.listen_first = port, ask, listen_first
        self.lock = threading.Condition()
        self.devices = {}   # number: (address, name, when)
        self.loaded = {}    # player: what it holds
        self.known = {}     # what is loaded: its words, or None when it has none
        self.tries = {}
        self.tracks = {}
        self.number = 0
        self.sock = None
        self.error = ""

    def start(self):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
            sock.bind(("0.0.0.0", self.port))
        except OSError as exc:
            sock.close()
            self.error = "Track titles need port %d, which another app such as rekordbox uses (%s)." % (self.port, exc.strerror or exc)
            return False
        sock.settimeout(0.5)
        self.sock = sock
        threading.Thread(target=self._hello_loop, args=(sock,), daemon=True).start()
        threading.Thread(target=self._ask_loop, args=(sock,), daemon=True).start()
        return True

    def stop(self):
        sock, self.sock = self.sock, None
        if sock:
            sock.close()
        with self.lock:
            self.lock.notify_all()

    def heard(self, data, now):
        """A hello from the network. Our own comes back too and is not a player."""
        hello = parse_hello(data)
        if not hello or hello[1] == NAME.decode():
            return
        number, name, address = hello
        with self.lock:
            self.devices[number] = (address, name, now)

    def pick(self, now):
        """A free number, kept until a real player turns up with it."""
        with self.lock:
            used = {n for n, d in self.devices.items() if now - d[2] < DEVICE_STALE}
            if self.number in used or not self.number:
                self.number = next((n for n in (4, 3, 2, 1) if n not in used), 0)
            self.error = "" if self.number or not used else NO_NUMBER
            return self.number if used else 0

    def _hello_loop(self, sock):
        mac = uuid.getnode().to_bytes(6, "big")
        begun, said = time.monotonic(), 0.0
        while self.sock is sock:
            try:
                self.heard(sock.recvfrom(2048)[0], time.monotonic())
            except (socket.timeout, ConnectionError):
                pass
            except OSError:
                return
            now = time.monotonic()
            if now - begun < self.listen_first or now - said < HELLO_EVERY:
                continue
            said = now
            number = self.pick(now)
            if not number:
                continue
            with self.lock:
                hosts = {d[0] for d in self.devices.values() if now - d[2] < DEVICE_STALE}
            try:
                for me in {own_address(h) for h in hosts}:
                    sock.sendto(hello_packet(number, mac, me, len(hosts) + 1), (broadcast_of(me), self.port))
            except OSError as exc:
                self.error = "Track titles: the players cannot be reached (%s)." % (exc.strerror or exc)

    def status(self, data):
        """A player's status packet: remembers what it has loaded."""
        if len(data) < 0x22 or data[10] != 0x0A:
            return
        player, loaded = data[0x21], parse_loaded(data)
        with self.lock:
            if self.loaded.get(player) == loaded:
                return
            self.loaded[player] = loaded
            self.tracks.pop(player, None)
            if loaded in self.known:
                if self.known[loaded]:
                    self.tracks[player] = self.known[loaded]
            else:
                self.lock.notify_all()

    def _wanted(self):
        now = time.monotonic()
        for loaded in list(self.loaded.values()):
            if loaded and loaded not in self.known and self.number and loaded[0] in self.devices and self.tries.get(loaded, (0, 0))[1] <= now:
                return loaded
        return None

    def _ask_loop(self, sock):
        while self.sock is sock:
            with self.lock:
                loaded = self._wanted()
                if not loaded:
                    self.lock.wait(0.5)
                    continue
                host, me = self.devices[loaded[0]][0], self.number
            try:
                words, done = self.ask(host, me, loaded), True
            except (OSError, ValueError, struct.error):
                words, done = None, False
            with self.lock:
                tries = self.tries.get(loaded, (0, 0))[0] + 1
                if done or tries >= 4:
                    self.tries.pop(loaded, None)
                    if len(self.known) > 500:
                        self.known.clear()
                    self.known[loaded] = words
                    for player, holds in self.loaded.items():
                        if holds == loaded and words:
                            self.tracks[player] = words
                else:
                    # A player that is busy loading answers a moment later.
                    self.tries[loaded] = (tries, time.monotonic() + tries)
