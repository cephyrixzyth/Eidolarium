"""Cues and clips on a lighting desk: CITP with its media extension MSEX (1.0 to 1.2).

A desk that speaks CITP finds the studio on the network, lists the cues and the clip
layers with pictures, sees which one plays, and can watch the program. It chooses them
over DMX as before (Desk control in the settings): the value on a channel is the number
in the library here. What the library holds comes from the studio page.
"""
import base64
import binascii
import socket
import struct
import sys
import threading
import time
import uuid

GROUPS, PORT = ("239.224.0.180", "224.0.0.180"), 4809
MAX_MESSAGE = 1 << 20
VERSIONS = ((1, 0), (1, 1), (1, 2))
MEDIA = 1
FORMATS = (b"RGB8", b"JPEG")
SEND_MS = 2000
MAX_BUFFER = 60000  # It has to fit into one datagram, and its size into 16 bits.


def wide(value):
    return str(value).replace("\0", "").encode("utf-16-le", "replace") + b"\0\0"


def packet(layer, body, reply=0):
    return struct.pack("<4sBBHIHH4s", b"CITP", 1, 0, reply, 20 + len(body), 1, 0, layer) + body


def msex(kind, body, version, reply=0):
    return packet(b"MSEX", bytes(version) + kind + body, reply)


def location(port, name, state="Running"):
    return packet(b"PINF", b"PLoc" + struct.pack("<H", port) + b"MediaServer\0" + name.encode("ascii", "replace") + b"\0" + state.encode() + b"\0")


def library_id(number, version):
    """How a library is named: a number, or since 1.1 a place in a tree of one level."""
    return bytes((number,)) if version < (1, 1) else bytes((1, number, 0, 0) if number else 4)


class Request:
    """Reads the fields of one MSEX request, whose widths depend on its version."""

    def __init__(self, data, version):
        self.data, self.version, self.at = data, version, 0

    def take(self, form):
        size = struct.calcsize("<" + form)
        if self.at + size > len(self.data):
            raise ValueError("cut short")
        self.at += size
        return struct.unpack("<" + form, self.data[self.at - size:self.at])[0]

    def library(self):
        """0 is the root. None is a place that is not here."""
        if self.version < (1, 1):
            return self.take("B")
        level, first, _, _ = (self.take("B") for _ in range(4))
        return 0 if level == 0 else first if level == 1 else None

    def numbers(self, read=None):
        """The numbers asked for, or None for all of them."""
        count = self.take("H" if self.version >= (1, 2) else "B")
        return [read() if read else self.take("B") for _ in range(count)] or None


def jpeg_size(data):
    at = 2
    while at + 9 < len(data) and data[at] == 0xFF:
        if data[at + 1] in (0xC0, 0xC1, 0xC2):
            height, width = struct.unpack(">HH", data[at + 5:at + 9])
            return width, height
        at += 2 + struct.unpack(">H", data[at + 2:at + 4])[0]
    return None


class Citp:
    """ask(question) puts a question to the studio page and returns its answer or {}."""

    def __init__(self, ask, preview, name="Eidolarium", groups=GROUPS, port=PORT):
        self.ask, self.preview, self.name, self.groups, self.port = ask, preview, name, groups, port
        self.uuid = str(uuid.uuid5(uuid.NAMESPACE_DNS, "eidolarium." + socket.gethostname()))
        self.lock = threading.Lock()
        self.server = self.sock = None
        self.peers = []
        self.error = ""
        self.state = {}
        self.libraries, self.fetched = [], 0.0
        self.pictures = {}
        self.stream = None

    # -- Running ------------------------------------------------------------------
    def configure(self, on):
        if on is True and not self.server:
            try:
                self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
                self.sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 1)
                self.server = socket.create_server(("", 0))
                self.server.settimeout(0.5)  # closing it does not wake accept() everywhere
                self.error = ""
            except OSError as exc:
                self.error = "CITP: %s" % (exc.strerror or exc)
                return
            for run in (self._accept, self._announce):
                threading.Thread(target=run, args=(self.server,), daemon=True).start()
        elif on is not True and self.server:
            self.close()

    def close(self):
        server, self.server = self.server, None
        if server:
            server.close()
            self.sock.close()
        for peer in list(self.peers):
            peer.close()

    def info(self):
        return {"on": self.server is not None, "error": self.error, "port": self.server.getsockname()[1] if self.server else 0, "desks": [p.label for p in list(self.peers)]}

    def cast(self, data):
        for group in self.groups:
            try:
                self.sock.sendto(data, (group, self.port))
            except OSError as exc:
                self.error = "CITP: %s" % (exc.strerror or exc)

    def _announce(self, server):
        port = server.getsockname()[1]
        said = shown = 0.0
        while self.server is server:
            now = time.monotonic()
            if now - said >= 1:
                said = now
                self.cast(location(port, self.name))
            if now - shown >= 0.25:
                shown = now
                for peer in list(self.peers):
                    peer.status(now)
            stream = self.stream
            if stream and now > stream["until"]:
                self.stream = None
            elif stream and now >= stream["next"]:
                stream["next"] = now + 1 / stream["fps"]
                self._frame(stream)
            time.sleep(0.02)

    def _accept(self, server):
        while self.server is server:
            try:
                sock, (host, _) = server.accept()
            except socket.timeout:
                continue
            except OSError:
                return
            if self.server is not server:
                sock.close()
                return
            peer = Peer(self, sock, host)
            self.peers.append(peer)
            peer.start()  # once it is listed, so that a desk which leaves at once does not stay there

    # -- What the studio has --------------------------------------------------------
    def shelf(self, fresh=False):
        """[{"name", "dmx", "items": [{"n", "name"}]}]: the cues, then each clip layer."""
        with self.lock:
            if not self.libraries or fresh or time.monotonic() - self.fetched > 5:
                answer = self.ask({"kind": "library"})
                if isinstance(answer.get("libraries"), list):
                    self.libraries = [{"name": str(b.get("name", "")), "dmx": str(b.get("dmx", "")), "items": [
                        {"n": i["n"], "name": str(i.get("name", ""))} for i in b.get("items", []) if type(i.get("n")) is int and 1 <= i["n"] <= 255]}
                        for b in answer["libraries"][:16] if isinstance(b, dict)]
                    self.fetched = time.monotonic()
            return self.libraries

    def picture(self, library, n, width, height, form):
        """(width, height, bytes) of one element, or None."""
        width, height = max(8, min(width, 512)), max(8, min(height, 512))
        key = library, n, width, height, form
        kept = self.pictures.get(key)
        if kept and time.monotonic() - kept[0] < 60:
            return kept[1]
        got = decoded(self.ask({"kind": "picture", "library": library, "n": n, "width": width, "height": height, "format": form.decode()}))
        if got:
            if len(self.pictures) > 400:
                self.pictures.clear()
            self.pictures[key] = time.monotonic(), got
        return got

    def update(self, state):
        self.state = state

    def playing(self):
        """The number that plays in each library, 0 for none."""
        cue, clips = self.state.get("cueIndex"), self.state.get("clipsOn")
        number = lambda i: i + 1 if type(i) is int and 0 <= i < 255 else 0  # one byte in the protocol
        return [number(cue)] + [number(s) for s in (clips if isinstance(clips, list) else [])]

    def _frame(self, stream):
        if stream["form"] == b"JPEG":
            data = self.preview()
            size = jpeg_size(data) if data else None
            got = (*size, data) if size and len(data) <= MAX_BUFFER else None
        else:
            got = decoded(self.ask({"kind": "picture", "library": 0, "n": 0, "width": stream["width"], "height": stream["height"], "format": "RGB8"}))
        if got:
            width, height, data = got
            body = (self.uuid.encode() if stream["version"] >= (1, 2) else b"") + struct.pack("<H4sHHH", 1, stream["form"], width, height, len(data))
            self.cast(msex(b"StFr", body + colours(data, stream["form"], stream["version"]), stream["version"]))


def decoded(answer):
    try:
        width, height = answer["width"], answer["height"]
        data = base64.b64decode(answer["data"], validate=True)
        return (width, height, data) if type(width) is int and type(height) is int and 0 < len(data) <= MAX_BUFFER else None
    except (KeyError, TypeError, ValueError, binascii.Error):
        return None


def colours(data, form, version):
    """MSEX 1.0 has blue first."""
    if form != b"RGB8" or version >= (1, 1):
        return data
    out = bytearray(data)
    out[0::3], out[2::3] = data[2::3], data[0::3]
    return bytes(out)


class Peer:
    """One desk."""

    def __init__(self, owner, sock, host):
        self.owner, self.sock, self.label = owner, sock, host
        self.version = (1, 0)
        self.greeted = False
        self.last = None
        self.since = time.monotonic()
        self.writing = threading.Lock()
        sock.settimeout(None)
        # A desk that stops reading must not hold up the others. Reading may still wait.
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_SNDTIMEO, struct.pack("=L", SEND_MS) if sys.platform == "win32" else struct.pack("@ll", SEND_MS // 1000, SEND_MS % 1000 * 1000))

    def start(self):
        threading.Thread(target=self._read, daemon=True).start()

    def close(self):
        if self in self.owner.peers:
            self.owner.peers.remove(self)
        try:
            self.sock.shutdown(socket.SHUT_RDWR)  # makefile() keeps the connection open past close()
        except OSError:
            pass
        self.sock.close()

    def send(self, data):
        try:
            with self.writing:
                self.sock.sendall(data)
        except OSError:
            self.close()

    def _read(self):
        file = self.sock.makefile("rb")
        self.send(packet(b"PINF", b"PNam" + self.owner.name.encode("ascii", "replace") + b"\0"))
        try:
            while True:
                head = file.read(20)
                if len(head) < 20 or head[:4] != b"CITP":
                    return
                _, _, _, index, size, _, _, layer = struct.unpack("<4sBBHIHH4s", head)
                if not 20 <= size <= MAX_MESSAGE:
                    return
                body = file.read(size - 20)
                if layer == b"PINF" and body[:4] == b"PNam":
                    self.label = body[4:].split(b"\0")[0].decode("latin-1")[:60] or self.label
                elif layer == b"MSEX" and len(body) >= 6:
                    try:
                        self.answer(body[2:6], body[6:], max(VERSIONS[0], min(tuple(body[:2]), VERSIONS[-1])), index)
                    except (ValueError, struct.error):
                        self.refuse(body[2:6], tuple(body[:2]), index)
        except (OSError, ValueError):
            pass
        finally:
            self.close()

    def refuse(self, kind, version, index):
        if version >= (1, 2):
            self.send(msex(b"Nack", kind, (1, 2), index))

    def greet(self, index=0):
        self.greeted = True
        v, shelf = self.version, self.owner.shelf()
        layers = bytes((len(shelf),)) + b"".join(b["dmx"].encode("ascii", "replace") + b"\0" for b in shelf)
        if v < (1, 2):
            body = wide("Eidolarium") + bytes((1, 0)) + layers
        else:
            body = (self.owner.uuid.encode() + wide("Eidolarium") + bytes((1, 0, 0, len(VERSIONS))) + b"".join(struct.pack("<H", a << 8 | b) for a, b in VERSIONS)
                    + struct.pack("<H", 1) + (bytes((len(FORMATS),)) + b"".join(FORMATS)) * 2 + layers)
        self.send(msex(b"SInf", body, v, index))

    def status(self, now):
        # A desk that knows only MSEX 1.0 does not say hello first.
        if not self.greeted:
            if now - self.since < 1:
                return
            self.greeted = True
            threading.Thread(target=self.greet, daemon=True).start()
        shelf, body = self.owner.libraries, b""
        playing = (self.owner.playing() + [0] * 16)[:len(shelf)]
        for i, (book, n) in enumerate(zip(shelf, playing)):
            name = next((item["name"] for item in book["items"] if item["n"] == n), "")
            where = library_id(i + 1, self.version)
            if self.version >= (1, 2):
                where = bytes((MEDIA,)) + where
            elif self.version >= (1, 1):
                where = where[1:2]
            body += bytes((i, 0)) + where + bytes((n,)) + wide(name) + struct.pack("<IIBI", 0, 0, 30, 1 if n else 0)
        self.send(msex(b"LSta", bytes((len(shelf),)) + body, self.version))

    def answer(self, kind, data, version, index):
        ask, owner = Request(data, version), self.owner
        count = lambda items: struct.pack("<H" if version >= (1, 2) else "B", len(items))
        reply = lambda name, body: self.send(msex(name, body, version, index))
        serial = struct.pack("<I", 0) if version >= (1, 2) else b""
        if kind == b"CInf":
            offered = [divmod(ask.take("H"), 256) for _ in range(ask.take("B"))]
            self.version = max([v for v in VERSIONS if v in offered] or [(1, 0)])
            return self.greet(index)
        if kind == b"GELI":
            what = ask.take("B")
            parent = ask.library() if version >= (1, 1) else 0
            wanted = ask.numbers()
            shelf = list(enumerate(owner.shelf(True), 1)) if what == MEDIA and parent == 0 else []
            shelf = [(n, b) for n, b in shelf if wanted is None or n in wanted]
            body = b""
            for n, book in shelf:
                size = count(book["items"])
                body += library_id(n, version) + serial + bytes((n, n)) + wide(book["name"]) + (b"" if version < (1, 1) else count([])) + size
            return reply(b"ELIn", bytes((what,)) + count(shelf) + body)
        if kind == b"GEIn":
            what, library, wanted = ask.take("B"), ask.library(), ask.numbers()
            items = [i for i in self.items(what, library) if wanted is None or i["n"] in wanted]
            body = b"".join(bytes((i["n"],)) + serial + bytes((i["n"], i["n"])) + wide(i["name"]) + struct.pack("<QHHIB", 0, 1280, 720, 0, 30) for i in items)
            return reply(b"MEIn", library_id(library or 0, version) + count(items) + body)
        if kind in (b"GELT", b"GETh"):
            form = struct.pack("<I", ask.take("I"))
            width, height, _, what = ask.take("H"), ask.take("H"), ask.take("B"), ask.take("B")
            if form not in FORMATS:
                raise ValueError("format")
            if kind == b"GELT":
                wanted = ask.numbers(ask.library)
                jobs = [(n, 0) for n in range(1, len(owner.shelf()) + 1) if what == MEDIA and (wanted is None or n in wanted)]
            else:
                library, wanted = ask.library(), ask.numbers()
                jobs = [(library, i["n"]) for i in self.items(what, library) if wanted is None or i["n"] in wanted]
            for library, n in jobs:
                first = n or next((i["n"] for i in self.items(what, library)), 0)
                got = first and owner.picture(library, first, width, height, form)
                if got:
                    head = bytes((what,)) + library_id(library, version) + (bytes((n,)) if n else b"")
                    reply(b"EThn" if n else b"ELTh", head + form + struct.pack("<HHH", got[0], got[1], len(got[2])) + colours(got[2], form, version))
            return None
        if kind == b"GVSr":
            return reply(b"VSrc", struct.pack("<HH", 1, 1) + wide("Program") + struct.pack("<BBHHH", 0, 0xFF, 0, 1280, 720))
        if kind == b"RqSt":
            source, form = ask.take("H"), struct.pack("<I", ask.take("I"))
            width, height, fps, seconds = ask.take("H"), ask.take("H"), ask.take("B"), ask.take("B")
            if source != 1 or form not in FORMATS:
                raise ValueError("source")
            now = time.monotonic()
            # Raw pictures are made by the studio page, one question each.
            fps = max(1, min(fps, 5 if form == b"RGB8" else 15))
            owner.stream = {"form": form, "width": width, "height": height, "fps": fps, "version": version, "until": now + max(seconds, 0.5 / fps), "next": now}
            return None
        return self.refuse(kind, version, index)

    def items(self, what, library):
        shelf = self.owner.shelf()
        return shelf[library - 1]["items"] if what == MEDIA and library and library <= len(shelf) else []
