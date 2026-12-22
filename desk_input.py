"""Control input from the lighting network and from tracking systems.

Art-Net and sACN (E1.31) universes from a lighting desk, ArtTrigger messages,
Art-Net timecode, the list of Art-Net nodes (ArtPoll), PosiStageNet trackers and
TUIO objects. Everything is read-only: the only packets sent are ArtPoll
questions, and only when someone presses the button for them.
"""
import collections
import math
import socket
import struct
import threading
import time

ARTNET_PORT = 6454
SACN_PORT = 5568
PSN_GROUP, PSN_PORT = "236.10.10.10", 56565
TUIO_PORT = 3333
SOURCE_TIMEOUT = 2.5  # E1.31's own limit for "this source has gone".
MAX_UNIVERSES = 16
MAX_SOURCES = 64
MAX_TRACKERS = 64


# -- Parsers -----------------------------------------------------------------

def parse_artdmx(data):
    """(universe, channel bytes) of an ArtDmx packet, or None."""
    if len(data) < 20 or data[:8] != b"Art-Net\0" or data[8:10] != b"\x00\x50":
        return None
    universe = struct.unpack("<H", data[14:16])[0] & 0x7FFF
    length = struct.unpack(">H", data[16:18])[0]
    if not 1 <= length <= 512 or len(data) < 18 + length:
        return None
    return universe, data[18:18 + length]


def parse_sacn(data):
    """{universe, data, priority, source, name, ended} of an E1.31 data packet, or None."""
    if len(data) < 126 or data[4:16] != b"ASC-E1.17\0\0\0" or data[18:22] != b"\0\0\0\x04" or data[40:44] != b"\0\0\0\x02":
        return None
    options, universe = data[112], struct.unpack(">H", data[113:115])[0]
    count = struct.unpack(">H", data[123:125])[0]
    # Preview data is not for the stage, and only start code 0 is levels.
    if options & 0x80 or data[117] != 0x02 or not 1 <= count <= 513 or len(data) < 125 + count or data[125] != 0:
        return None
    return {"universe": universe, "data": data[126:125 + count], "priority": min(200, data[108]), "source": data[22:38].hex(),
            "name": data[44:108].split(b"\0")[0].decode("utf-8", "replace"), "ended": bool(options & 0x40)}


def parse_arttrigger(data):
    """(key, sub key) of an ArtTrigger for every kind of device, or None."""
    if len(data) < 18 or data[:8] != b"Art-Net\0" or data[8:10] != b"\x00\x99":
        return None
    if data[14:16] != b"\xff\xff":
        return None  # Meant for one maker's equipment.
    return data[16], data[17]


def trigger_command(key, sub):
    """The studio command for an ArtTrigger. Key 0 is a typed letter, 1 a macro
    and 3 a show number; macros and shows count cues from 1."""
    if key in (1, 3) and sub >= 1:
        return {"type": "cue", "index": sub - 1}
    if key == 0:
        action = {32: "nextCue", ord("b"): "blackout", ord("B"): "blackout", ord("f"): "freeze", ord("F"): "freeze"}.get(sub)
        return {"type": "action", "id": action} if action else None
    return None


def artpoll_packet():
    return b"Art-Net\0" + struct.pack("<H", 0x2000) + struct.pack(">H", 14) + b"\0\0"


def parse_poll_reply(data):
    """{ip, name, about, outputs, inputs} of an ArtPollReply, or None."""
    if len(data) < 194 or data[:8] != b"Art-Net\0" or data[8:10] != b"\x00\x21":
        return None
    text = lambda a, n: data[a:a + n].split(b"\0")[0].decode("latin-1").strip()
    net, sub = data[18] & 0x7F, data[19] & 0x0F
    base = net << 8 | sub << 4
    ports = min(4, data[173])
    outs = [base | data[190 + i] & 0x0F for i in range(ports) if data[174 + i] & 0x80]
    ins = [base | data[186 + i] & 0x0F for i in range(ports) if data[174 + i] & 0x40]
    return {"ip": ".".join(map(str, data[10:14])), "name": text(44, 64) or text(26, 18), "about": text(108, 64), "outputs": outs, "inputs": ins}


def _chunks(data):
    """PosiStageNet chunks: (id, body) with a little-endian header."""
    i = 0
    while i + 4 <= len(data):
        head = struct.unpack("<I", data[i:i + 4])[0]
        size = head >> 16 & 0x7FFF
        body = data[i + 4:i + 4 + size]
        if len(body) < size:
            return
        yield head & 0xFFFF, body
        i += 4 + size


def parse_psn(data):
    """{tracker id: {"pos": (x, y, z)} or {"name": ...}} of a PosiStageNet packet."""
    out = {}
    for root, body in _chunks(data):
        if root not in (0x6755, 0x6756):
            continue
        for kind, trackers in _chunks(body):
            if kind != (0x0001 if root == 0x6755 else 0x0002):
                continue
            for tid, fields in _chunks(trackers):
                for field, value in _chunks(fields):
                    if field != 0:
                        continue
                    if root == 0x6756:
                        out.setdefault(tid, {})["name"] = value.decode("utf-8", "replace")[:60]
                    elif len(value) >= 12:
                        pos = struct.unpack("<3f", value[:12])
                        if all(map(math.isfinite, pos)):
                            out.setdefault(tid, {})["pos"] = pos
    return out


class Tuio:
    """TUIO 1.1 objects and cursors from OSC bundles: x and y, 0 to 1."""

    def __init__(self):
        self.sessions = {}

    def feed(self, messages):
        """Returns {name: (x, y)} for what is on the table now, or None when nothing was TUIO."""
        seen = False
        for address, args in messages:
            if address not in ("/tuio/2Dobj", "/tuio/2Dcur") or not args:
                continue
            seen = True
            kind = "obj" if address.endswith("obj") else "cur"
            if args[0] == "alive":
                alive = set(args[1:])
                self.sessions = {k: v for k, v in self.sessions.items() if k[0] != kind or k[1] in alive}
            elif args[0] == "set":
                at = 3 if kind == "obj" else 2
                if len(args) < at + 2 or not all(isinstance(a, (int, float)) and math.isfinite(a) for a in args[at:at + 2]):
                    continue
                if len(self.sessions) < MAX_TRACKERS or (kind, args[1]) in self.sessions:
                    self.sessions[(kind, args[1])] = (args[2] if kind == "obj" else None, float(args[at]), float(args[at + 1]))
        if not seen:
            return None
        out, fingers = {}, 0
        for (kind, _), (marker, x, y) in sorted(self.sessions.items(), key=lambda kv: (kv[0][0], str(kv[0][1]))):
            if kind == "obj":
                out["marker%s" % marker] = (x, y)
            else:
                fingers += 1
                out["finger%d" % fingers] = (x, y)
        return out


# -- Receiver ----------------------------------------------------------------

class DeskInput:
    """Listens as configured and keeps the newest levels of each universe.

    `changed()` is called after anything the studio should hear about, and
    `on_timecode(data, sender)` and `on_command(cmd)` get what they are named for."""

    def __init__(self, changed=lambda: None, on_packet=lambda data, sender: None, on_command=lambda cmd: None, osc_parse=None, own=lambda ip, port: False, own_cid=""):
        self.changed, self.on_packet, self.on_command = changed, on_packet, on_command
        self.osc_parse, self.own, self.own_cid = osc_parse, own, own_cid
        self.lock = threading.Lock()
        self.config = {"protocol": "off", "universes": (), "triggers": False, "tracking": "off", "listen": False}
        self.errors = {}
        self.sources = {}
        self.nodes = {}
        self.trackers = {}
        self.names = {}
        self.socks = {}
        self.poll_until = 0.0
        self.version = 0
        self.last_trigger = ((), 0.0)

    def configure(self, cfg, listen=False):
        """listen: Art-Net is wanted anyway, for timecode."""
        cfg = cfg if isinstance(cfg, dict) else {}
        universes = cfg.get("universes") if isinstance(cfg.get("universes"), list) else []
        want = {
            "protocol": cfg.get("protocol") if cfg.get("protocol") in ("artnet", "sacn") else "off",
            "universes": tuple(sorted({u for u in universes if type(u) is int and 0 <= u <= 63999}))[:MAX_UNIVERSES],
            "triggers": cfg.get("triggers") is True,
            "tracking": cfg.get("tracking") if cfg.get("tracking") in ("psn", "tuio") else "off",
            "listen": bool(listen),
        }
        if want == self.config:
            return
        with self.lock:
            if want["protocol"] != self.config["protocol"]:
                self.sources.clear()
            self.sources = {k: v for k, v in self.sources.items() if k[0] in want["universes"]}
            if want["tracking"] != self.config["tracking"]:
                self.trackers.clear()
            self.config = want
            self.version += 1
        self._listen()
        self.changed()

    def _listen(self):
        c = self.config
        polling = self.poll_until > time.monotonic()
        want = {}
        if c["protocol"] == "artnet" or c["triggers"] or c["listen"] or polling:
            want["artnet"] = (ARTNET_PORT, ())
        if c["protocol"] == "sacn" and c["universes"]:
            want["sacn"] = (SACN_PORT, tuple("239.255.%d.%d" % (u >> 8, u & 255) for u in c["universes"] if 1 <= u <= 63999))
        if c["tracking"] == "psn":
            want["psn"] = (PSN_PORT, (PSN_GROUP,))
        if c["tracking"] == "tuio":
            want["tuio"] = (TUIO_PORT, ())
        for kind in list(self.socks):
            if want.get(kind) != self.socks[kind][1]:
                self.socks.pop(kind)[0].close()
        self.errors = {}
        for kind, (port, groups) in want.items():
            if kind in self.socks:
                continue
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            try:
                # Other lighting software on this computer may be listening as well.
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
                sock.settimeout(1)
                sock.bind(("0.0.0.0", port))
            except OSError as exc:
                sock.close()
                self.errors[kind] = "Cannot listen on port %d (%s)." % (port, exc.strerror or exc)
                continue
            for group in groups:
                try:
                    sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, socket.inet_aton(group) + b"\0\0\0\0")
                except OSError as exc:
                    # Packets sent straight to this computer still arrive.
                    self.errors[kind] = "This network does not carry %s (%s)." % (group, exc.strerror or exc)
            self.socks[kind] = (sock, (port, groups))
            threading.Thread(target=self._loop, args=(kind, sock), daemon=True).start()

    def _loop(self, kind, sock):
        handle = {"artnet": self.artnet, "sacn": self.sacn, "psn": self.psn, "tuio": self._tuio(Tuio())}[kind]
        while (self.socks.get(kind) or (None,))[0] is sock:
            try:
                data, sender = sock.recvfrom(65535)
            except socket.timeout:
                if kind == "artnet" and self.poll_until and self.poll_until < time.monotonic():
                    self.poll_until = 0.0
                    self._listen()
                continue
            except OSError:
                return
            try:
                handle(data, sender)
            except Exception:
                # One malformed packet must never end the listener for the rest of the show.
                continue

    # -- Packets --

    def artnet(self, data, sender):
        if self.own(sender[0], sender[1]):
            return  # Our own lights, heard back from the broadcast.
        frame = parse_artdmx(data)
        if frame:
            if self.config["protocol"] == "artnet":
                self._levels(frame[0], sender[0], frame[1], 100, sender[0])
            return
        node = parse_poll_reply(data)
        if node:
            with self.lock:
                if len(self.nodes) < 256:
                    self.nodes[(node["ip"], node["name"], tuple(node["outputs"]))] = node
            return
        trigger = parse_arttrigger(data)
        if trigger:
            now = time.monotonic()
            # Desks repeat a trigger to be sure it arrives: act once.
            if self.config["triggers"] and not (self.last_trigger[0] == trigger and now - self.last_trigger[1] < 0.3):
                self.last_trigger = (trigger, now)
                cmd = trigger_command(*trigger)
                if cmd:
                    self.on_command(cmd)
            return
        self.on_packet(data, sender)

    def sacn(self, data, sender):
        frame = parse_sacn(data)
        if not frame or frame["source"] == self.own_cid:
            return
        if frame["ended"]:
            with self.lock:
                self.sources.pop((frame["universe"], frame["source"]), None)
                self.version += 1
            self.changed()
            return
        self._levels(frame["universe"], frame["source"], frame["data"], frame["priority"], frame["name"] or sender[0])

    def _levels(self, universe, source, data, priority, name):
        if universe not in self.config["universes"]:
            return
        now = time.monotonic()
        with self.lock:
            key = (universe, source)
            entry = self.sources.get(key)
            if entry is None:
                if len(self.sources) >= MAX_SOURCES:
                    return
                entry = self.sources[key] = {"times": collections.deque(maxlen=45), "data": None, "since": now}
            entry["times"].append(now)
            entry.update(at=now, priority=priority, name=name[:64])
            fresh = entry["data"] != data
            entry["data"] = data
            if fresh:
                self.version += 1
        if fresh:
            self.changed()

    def psn(self, data, sender):
        found = parse_psn(data)
        moved = False
        with self.lock:
            for tid, item in found.items():
                if "name" in item:
                    self.names[tid] = item["name"]
                if "pos" in item and (len(self.trackers) < MAX_TRACKERS or str(tid) in self.trackers):
                    pos = tuple(round(v, 4) for v in item["pos"])
                    moved = moved or self.trackers.get(str(tid)) != pos
                    self.trackers[str(tid)] = pos
            if moved:
                self.version += 1
        if moved:
            self.changed()

    def _tuio(self, table):
        def handle(data, sender):
            found = table.feed(self.osc_parse(data))
            if found is None:
                return
            found = {k: (round(x, 4), round(y, 4)) for k, (x, y) in found.items()}
            with self.lock:
                moved = found != self.trackers
                if moved:
                    # Lifted markers stay out of the list, so a mapped control holds its value.
                    self.trackers = found
                    self.version += 1
            if moved:
                self.changed()
        return handle

    # -- What the studio and the lights read --

    def _live(self, universe, now):
        return [s for (u, _), s in self.sources.items() if u == universe and s["data"] is not None and now - s["at"] < SOURCE_TIMEOUT]

    def levels(self, universe):
        """The universe's levels from the source with the highest priority; sources
        that share it are merged, highest level first. None when nothing is sent."""
        with self.lock:
            live = self._live(universe, time.monotonic())
            if not live:
                return None
            top = max(s["priority"] for s in live)
            frames = [s["data"] for s in live if s["priority"] == top]
        if len(frames) == 1:
            return frames[0]
        size = max(map(len, frames))
        return bytes(map(max, *(f.ljust(size, b"\0") for f in frames)))

    @property
    def active(self):
        return self.config["protocol"] != "off" or self.config["tracking"] != "off"

    def event(self):
        out = {}
        for u in self.config["universes"]:
            data = self.levels(u)
            if data is not None:
                out[str(u)] = data.hex()
        with self.lock:
            trackers = {k: list(v) for k, v in self.trackers.items()}
        return {"kind": "desk", "universes": out, "trackers": trackers}

    def info(self):
        now = time.monotonic()
        with self.lock:
            sources = []
            for (universe, _), s in sorted(self.sources.items(), key=lambda kv: (kv[0][0], kv[1]["name"])):
                times = [t for t in s["times"] if now - t < SOURCE_TIMEOUT]
                gaps = [b - a for a, b in zip(times, times[1:])]
                mean = sum(gaps) / len(gaps) if gaps else 0
                sources.append({"universe": universe, "name": s["name"], "priority": s["priority"], "live": now - s["at"] < SOURCE_TIMEOUT,
                                "fps": round(1 / mean, 1) if mean else 0, "jitter": round(1000 * max((abs(g - mean) for g in gaps), default=0), 1),
                                "channels": len(s["data"] or b"")})
            return {"protocol": self.config["protocol"], "sources": sources, "errors": dict(self.errors),
                    "trackers": [{"id": k, "name": self.names.get(int(k), "") if k.isdigit() else ""} for k in self.trackers]}

    def merge(self, universe, data, mode):
        """Our own frame for a universe, combined with the desk's: "htp" takes the higher
        level of each channel, "backup" passes the desk through while it is sending."""
        desk = self.levels(universe) if mode in ("htp", "backup") else None
        if desk is None:
            return data
        if mode == "backup":
            return desk
        size = max(len(desk), len(data))
        return bytes(map(max, desk.ljust(size, b"\0"), bytes(data).ljust(size, b"\0")))

    def find_nodes(self, broadcast, wait=2.5):
        """Asks every Art-Net device on the network who it is."""
        with self.lock:
            self.nodes.clear()
        self.poll_until = time.monotonic() + wait + 1
        self._listen()
        if "artnet" not in self.socks:
            return {"ok": False, "error": self.errors.get("artnet", "Cannot listen for Art-Net."), "nodes": []}
        try:
            # Asked from the Art-Net port, because some nodes answer to the sender.
            self.socks["artnet"][0].sendto(artpoll_packet(), (broadcast, ARTNET_PORT))
        except OSError as exc:
            return {"ok": False, "error": "The question could not be sent (%s)." % (exc.strerror or exc), "nodes": []}
        time.sleep(wait)
        with self.lock:
            nodes = sorted(self.nodes.values(), key=lambda n: tuple(map(int, n["ip"].split("."))))
        return {"ok": True, "error": "", "nodes": nodes}

    def close(self):
        self.poll_until = 0.0
        self.configure({})
