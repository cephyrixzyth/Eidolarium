"""Tempo, beat, track and timecode over TCNet, which show control programs for Pioneer
players speak. Standard library only.

This joins the network as a slave: it says once a second that it is there, listens to
the time packets of the master and asks it for tempo and titles. It never changes
anything. The packet layouts follow the published TCNet description and the
MIT-licensed node-tcnet project."""
import os
import socket
import struct
import threading
import time

PORT, TIME_PORT = 60000, 60001
OPT_IN, OPT_OUT, REQUEST, DATA, TIME = 2, 3, 20, 200, 254
METRICS, META = 2, 4
SLAVE, MASTER = 4, 2
PLAYING = (3, 4)  # playing, looping
LAYERS = "1 2 3 4 A B M C".split()
STALE = 3.0
KINDS = {24: 0, 25: 1, 29: 2, 30: 3}  # Art-Net's numbers for the frame rates
RATE = {0: 24.0, 1: 25.0, 2: 30000 / 1001, 3: 30.0}


def header(node, seq, kind):
    return struct.pack("<HBB3sB8sBBHI", node, 3, 5, b"TCN", kind, b"EIDOLAR\0", seq % 256, SLAVE, 0, int(time.monotonic() * 1e6) % 1000000)


def opt_in(node, seq, port, uptime):
    return header(node, seq, OPT_IN) + struct.pack("<HHHH16s16s4B", 1, port, uptime % 43200, 0, b"EIDOLARIUM", b"EIDOLARIUM", 1, 0, 0, 0)


def opt_out(node, seq, port):
    return header(node, seq, OPT_OUT) + struct.pack("<HH", 1, port)


def request(node, seq, kind, layer):
    return header(node, seq, REQUEST) + bytes((kind, layer))


def words(raw):
    # Titles come in 8-bit text or, from newer versions, two bytes a letter.
    wide = len(raw) > 1 and raw[0] and not raw[1]
    text = raw.decode("utf-16-le" if wide else "utf-8", "replace")
    return text.split("\0")[0].strip()[:200]


def parse(data):
    """One packet as a dict, or None when it is not one this follower uses."""
    if len(data) < 24 or data[4:7] != b"TCN" or data[2] != 3:
        return None
    kind = data[7]
    out = {"kind": kind, "node": struct.unpack_from("<H", data)[0], "name": words(data[8:16]), "role": data[17]}
    if kind in (OPT_IN, OPT_OUT) and len(data) >= 28:
        out["port"] = struct.unpack_from("<H", data, 26)[0]
        return out
    if kind == TIME and len(data) >= 154:
        now, total = struct.unpack_from("<8I", data, 24), struct.unpack_from("<8I", data, 56)
        out["layers"] = []
        for i in range(8):
            mode, state, *code = data[106 + i * 6:112 + i * 6]
            out["layers"].append({"ms": now[i], "total": total[i], "marker": data[88 + i], "state": data[96 + i],
                                  "code": (*code, KINDS.get(mode or data[105], 3)) if state else None})
        return out
    if kind == DATA and len(data) >= 122 and 1 <= data[25] <= 8:
        out.update(data=data[24], layer=data[25] - 1)
        if data[24] == METRICS:
            out.update(state=data[27], master=data[29] == 1, marker=data[31], bpm=struct.unpack_from("<I", data, 112)[0] / 100,
                       number=struct.unpack_from("<I", data, 57)[0], track=struct.unpack_from("<I", data, 118)[0])
            return out
        if data[24] == META and len(data) >= 547:
            out.update(artist=words(data[29:285]), title=words(data[285:541]), track=struct.unpack_from("<I", data, 543)[0])
            return out
    return None


def track_code(ms, kind=3):
    """The place in a track as (hours, minutes, seconds, frames, kind), 30 frames a second."""
    frame = ms * 30 // 1000
    return (frame // 108000 % 24, frame // 1800 % 60, frame // 30 % 60, frame % 30, kind)


class TcnetFollower:
    """The same shape as the other followers: start, stop, devices, current_master, error."""

    def __init__(self, report, player=0, clock="off", on_clock=None, port=PORT, time_port=TIME_PORT, targets=("255.255.255.255",)):
        self.report, self.player, self.clock, self.on_clock = report, player, clock, on_clock
        self.port, self.time_port, self.targets = port, time_port, targets
        self.node = 1 + int.from_bytes(os.urandom(2), "little") % 65000
        self.seq = 0
        self.error = ""
        self.running = False
        self.socks = []
        self.master = None  # (host, port)
        self.layers = [{"bpm": 0.0, "seen": 0.0, "state": 0, "marker": 0, "count": 0, "track": 0} for _ in range(8)]
        self.following = None
        self.told = 0.0
        self.last_code = None
        self.lock = threading.Lock()

    def start(self):
        try:
            for port in (self.port, self.time_port, 0):
                sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
                self.socks.append(sock)
                if port:
                    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    if hasattr(socket, "SO_REUSEPORT"):
                        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
                sock.bind(("", port))
                sock.settimeout(0.5)
        except OSError as exc:
            self.error = "Cannot listen on ports %d and %d (%s). Close other TCNet software on this computer." % (self.port, self.time_port, exc.strerror or exc)
            for sock in self.socks:
                sock.close()
            self.socks = []
            return
        self.running = True
        for sock in self.socks:
            threading.Thread(target=self._listen, args=(sock,), daemon=True).start()
        threading.Thread(target=self._ask, daemon=True).start()

    def stop(self):
        if self.running:
            self.running = False
            self._broadcast(opt_out(self.node, self._next(), self.own_port))
        socks, self.socks = self.socks, []
        for sock in socks:
            sock.close()

    @property
    def own_port(self):
        return self.socks[2].getsockname()[1]

    def _next(self):
        self.seq += 1
        return self.seq

    def _send(self, packet, where):
        try:
            self.socks[2].sendto(packet, where)
        except (OSError, IndexError):
            pass

    def _broadcast(self, packet):
        for target in self.targets:
            self._send(packet, (target, self.port))

    def _ask(self):
        tick, begun = 0, time.monotonic()
        while self.running:
            try:
                if tick % 10 == 0:
                    hello = opt_in(self.node, self._next(), self.own_port, int(time.monotonic() - begun))
                    self._broadcast(hello)
                    if self.master:
                        self._send(hello, self.master)
                if self.master:
                    for i, layer in enumerate(self.layers):
                        # The followed layer often, the others once a second.
                        if i == self.following and tick % 2 == 0 or tick % 10 == i:
                            self._send(request(self.node, self._next(), METRICS, i + 1), self.master)
                        if layer["track"] and layer.get("titled") != layer["track"] and tick % 10 == i:
                            self._send(request(self.node, self._next(), META, i + 1), self.master)
            except (OSError, IndexError):
                return
            tick += 1
            time.sleep(0.1)

    def _listen(self, sock):
        while self.running:
            try:
                data, (host, _) = sock.recvfrom(4096)
            except socket.timeout:
                continue
            except OSError:
                return
            packet = parse(data)
            if packet and packet["node"] != self.node:
                self.handle(packet, host, time.monotonic())

    def handle(self, p, host, now):
        reports = []
        with self.lock:
            if p["kind"] == OPT_IN:
                if p["role"] == MASTER and p["port"]:
                    self.master = (host, p["port"])
            elif p["kind"] == OPT_OUT:
                if self.master and self.master == (host, p["port"]):
                    self.master = None
            elif p["kind"] == DATA:
                layer = self.layers[p["layer"]]
                if p["data"] == METRICS:
                    layer.update(bpm=p["bpm"], sync=p["master"], track=p["track"], seen=now)
                else:
                    layer.update(title=p["title"], artist=p["artist"], titled=p["track"])
            elif p["kind"] == TIME:
                if p["role"] == MASTER and not self.master:
                    self.master = (host, self.port)
                for layer, t in zip(self.layers, p["layers"]):
                    layer.update(state=t["state"], seen=now)
                    if t["marker"] != layer["marker"] and 1 <= t["marker"] <= 4:
                        # The marker is the beat of the bar; the count goes on to the next beat with that place.
                        layer["count"] += (t["marker"] - 1 - layer["count"]) % 4 or 4
                        layer["beat_at"] = now
                    layer["marker"] = t["marker"]
                self._pick(now)
                if self.following is not None:
                    layer = self.layers[self.following]
                    if layer.get("beat_at") == now and self.told != now:
                        self.told = now
                        reports.append(self._tempo(layer, now))
                    self._clock(p["layers"][self.following])
        for out in reports:
            self.report(out)

    def _runs(self, i, now):
        layer = self.layers[i]
        return layer["state"] in PLAYING and 20 <= layer["bpm"] <= 400 and now - layer["seen"] < STALE

    def _pick(self, now):
        if self.player:
            self.following = self.player - 1 if self._runs(self.player - 1, now) else None
            return
        master = self.current_master(now)
        if master:
            self.following = master - 1
        elif self.following is None or not self._runs(self.following, now):
            self.following = next((i for i in range(8) if self._runs(i, now)), None)

    def _tempo(self, layer, now):
        track = {"title": layer.get("title", ""), "artist": layer.get("artist", "")} if layer.get("titled") == layer["track"] else {}
        return {"source": "tcnet", "bpm": round(layer["bpm"], 2), "beat": 4000.0 + layer["count"], "at": now,
                "peers": sum(1 for d in self.layers if d["state"]), "player": self.following + 1, "playerName": "layer " + LAYERS[self.following],
                "playing": True, "master": self.current_master(now), "track": track}

    def _clock(self, t):
        if self.clock == "off" or not self.on_clock:
            return
        code = t["code"] if self.clock == "layer" else track_code(t["ms"])
        if code and code != self.last_code and code[0] < 24 and code[1] < 60 and code[2] < 60 and code[3] < 30:
            self.last_code = code
            self.on_clock(code)

    @property
    def devices(self):
        now = time.monotonic()
        return {i + 1: {"player": i + 1, "name": (d.get("title") or "Layer " + LAYERS[i])[:60], "bpm": round(d["bpm"], 2), "seen": d["seen"]}
                for i, d in enumerate(self.layers) if d["state"] and now - d["seen"] < STALE}

    def current_master(self, now):
        return next((i + 1 for i, d in enumerate(self.layers) if d.get("sync") and self._runs(i, now)), None)
