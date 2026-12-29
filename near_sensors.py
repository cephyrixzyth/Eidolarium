"""Hands over a Leap Motion controller and eyes in front of an eye tracker.

Both makers' own programs already share what they see with other programs on this
computer: the hand tracking service as a WebSocket with JSON, the eye tracker's
Control program as lines of XML over TCP. Both are read as named values from 0 to 1.
"""
import json
import math
import re
import socket
import threading
import time

HANDS_PORT = 6437
EYES_PORT = 4242
RETRY = 3.0
STEP = 1 / 60  # The studio hears about at most this many changes a second.
# Millimetres over the sensor that count as 0 and as 1.
REACH = {"across": (-200, 200), "height": (80, 450), "near": (150, -150)}


def _share(value, low, high):
    return round(min(1.0, max(0.0, (value - low) / (high - low))), 4)


def _numbers(value, count):
    return isinstance(value, list) and len(value) >= count and all(isinstance(v, (int, float)) and math.isfinite(v) for v in value[:count])


def read_hands(frame, seen=()):
    """{name: value} for a frame of the hand tracking service. seen: the hands known so
    far; one that has gone keeps its place and only says that it is not there."""
    out = {}
    if not isinstance(frame, dict) or not isinstance(frame.get("hands"), list):
        return None
    for hand in frame["hands"][:4]:
        if not isinstance(hand, dict) or not _numbers(hand.get("palmPosition"), 3):
            continue
        name = "Left hand" if hand.get("type") == "left" else "Right hand"
        if name + ": there" in out:
            continue
        x, y, z = hand["palmPosition"][:3]
        out[name + ": there"] = 1.0
        out[name + ": across"] = _share(x, *REACH["across"])
        out[name + ": height"] = _share(y, *REACH["height"])
        out[name + ": near"] = _share(z, *REACH["near"])
        for key, label in (("grabStrength", "fist"), ("pinchStrength", "pinch")):
            if _numbers([hand.get(key)], 1):
                out[name + ": " + label] = _share(hand[key], 0, 1)
        normal = hand.get("palmNormal")
        if _numbers(normal, 3):
            # The palm faces down with the hand flat; a quarter turn either way is 0 or 1.
            out[name + ": turned"] = _share(math.atan2(normal[0], -normal[1]), -math.pi / 2, math.pi / 2)
    for name in seen:
        out.setdefault(name + ": there", 0.0)
    return out


RECORD = re.compile(r'(\w+)="([^"]*)"')


def read_eyes(line):
    """{name: value} for one line of the eye tracker, or None when it is no record."""
    if not line.lstrip().startswith("<REC"):
        return None
    record = dict(RECORD.findall(line))
    try:
        found = float(record.get("BPOGV", record.get("FPOGV", "0"))) > 0
        x, y = float(record.get("BPOGX", record.get("FPOGX", "nan"))), float(record.get("BPOGY", record.get("FPOGY", "nan")))
    except ValueError:
        return None
    if not (found and math.isfinite(x) and math.isfinite(y)):
        return {"Eyes: there": 0.0}
    # Given from the top left of the screen.
    return {"Eyes: there": 1.0, "Eyes: across": _share(x, 0, 1), "Eyes: height": _share(1 - y, 0, 1)}


class NearSensors:
    """Keeps the newest values. changed() is called after anything the studio should hear."""

    def __init__(self, changed=lambda: None, hands_port=HANDS_PORT, eyes_port=EYES_PORT):
        self.changed = changed
        self.ports = {"hands": hands_port, "eyes": eyes_port}
        self.lock = threading.Lock()
        self.on = {"hands": 0, "eyes": 0}  # Counts up with every start, so an old thread knows to end.
        self.links = {}
        self.values = {}
        self.state = {}
        self.version = 0

    @property
    def active(self):
        return any(n % 2 for n in self.on.values())

    def configure(self, cfg):
        cfg = cfg if isinstance(cfg, dict) else {}
        for kind in self.on:
            want = cfg.get(kind) is True
            if want == bool(self.on[kind] % 2):
                continue
            with self.lock:
                self.on[kind] += 1
                turn = self.on[kind]
                self.values.pop(kind, None)
                self.state[kind] = "waiting" if want else ""
                self.version += 1
                link = self.links.pop(kind, None)
            if link:
                link.close()
            if want:
                threading.Thread(target=self._run, args=(kind, turn), daemon=True).start()
            self.changed()

    def _say(self, kind, turn, state=None, values=None):
        with self.lock:
            if self.on[kind] != turn:
                return False
            if state is not None:
                self.state[kind] = state
                if state != "ready":
                    self.values.pop(kind, None)
            if values is not None:
                old = self.values.get(kind, {})
                new = {**old, **values}
                if new == old:
                    return True
                self.values[kind] = new
            self.version += 1
        self.changed()
        return True

    def _run(self, kind, turn):
        while self.on[kind] == turn:
            try:
                (self._hands if kind == "hands" else self._eyes)(turn)
            except (OSError, ValueError):
                pass
            if not self._say(kind, turn, "waiting"):
                return
            time.sleep(RETRY)

    def _keep(self, kind, turn, link):
        with self.lock:
            if self.on[kind] != turn:
                link.close()
                raise OSError("switched off")
            self.links[kind] = link

    def _hands(self, turn):
        from web_page import Socket
        link = Socket("127.0.0.1", self.ports["hands"], "/v6.json", 3)
        try:
            self._keep("hands", turn, link)
            for wish in ({"enableGestures": False}, {"background": True}, {"focused": True}):
                link.send(json.dumps(wish).encode())
            self._say("hands", turn, "ready")
            seen, told = set(), 0.0
            while self.on["hands"] == turn:
                values = read_hands(json.loads(link.receive()), seen)
                if values is None:
                    continue
                here = {n.split(":")[0] for n, v in values.items() if n.endswith("there") and v}
                now = time.monotonic()
                if now - told < STEP and here == seen:
                    continue
                seen, told = seen | here, now
                self._say("hands", turn, values=values)
        finally:
            link.close()

    def _eyes(self, turn):
        link = socket.create_connection(("127.0.0.1", self.ports["eyes"]), 3)
        try:
            self._keep("eyes", turn, link)
            link.settimeout(None)
            for wish in ("ENABLE_SEND_POG_BEST", "ENABLE_SEND_DATA"):
                link.sendall(('<SET ID="%s" STATE="1" />\r\n' % wish).encode())
            self._say("eyes", turn, "ready")
            told = 0.0
            with link.makefile("r", encoding="utf-8", errors="replace") as lines:
                while self.on["eyes"] == turn:
                    line = lines.readline(65536)
                    if not line:
                        return
                    values = read_eyes(line)
                    now = time.monotonic()
                    if values and now - told >= STEP:
                        told = now
                        self._say("eyes", turn, values=values)
        finally:
            link.close()

    def event(self):
        with self.lock:
            return {k: v for values in self.values.values() for k, v in values.items()}

    def info(self):
        with self.lock:
            return dict(self.state)

    def close(self):
        self.configure({})
