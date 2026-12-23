"""Lights that are not on a DMX network: PC lighting through OpenRGB, Philips Hue
bulbs through their bridge, and WLED's audio sync."""
import http.client
import json
import re
import socket
import struct
import threading
import time

OPENRGB_PORT = 6742
WLED_SOUND = ("239.0.0.1", 11988)
PIXELS_PER_UNIVERSE = 170


def pixels_of(universes):
    """All RGB pixels of the sent universes, 170 to a universe, counted from the first."""
    if not universes:
        return []
    first = min(u for u, _ in universes)
    out = {}
    for u, data in universes:
        for i in range(min(len(data) // 3, PIXELS_PER_UNIVERSE)):
            out[(u - first) * PIXELS_PER_UNIVERSE + i] = bytes(data[i * 3:i * 3 + 3])
    size = min(max(out) + 1, 8192) if out else 0
    return [out.get(i, b"\0\0\0") for i in range(size)]


# -- OpenRGB -----------------------------------------------------------------

def openrgb_packet(device, kind, body=b""):
    return b"ORGB" + struct.pack("<III", device, kind, len(body)) + body


def openrgb_controller(data):
    """(name, number of LEDs) from a controller description, protocol version 0."""
    i = 0

    def take(fmt):
        nonlocal i
        size = struct.calcsize("<" + fmt)
        value = struct.unpack("<" + fmt, data[i:i + size])
        i += size
        return value[0] if len(value) == 1 else value

    def skip(n):
        nonlocal i
        i += n

    def text():
        nonlocal i
        size = take("H")
        value = data[i:i + size].split(b"\0")[0].decode("utf-8", "replace")
        i += size
        return value

    take("Ii")
    name = text()
    for _ in range(4):
        text()  # Description, version, serial number and location.
    modes = take("H")
    take("i")
    for _ in range(modes):
        text()
        take("iIIIIIIII")
        skip(4 * take("H"))
    for _ in range(take("H")):
        text()
        take("iIII")
        skip(take("H"))
    return name, take("H")


class OpenRgb:
    """Sends pixels over every LED OpenRGB knows, device after device."""

    def __init__(self):
        self.sock = None
        self.host = None
        self.devices = []
        self.retry_at = 0.0
        self.error = ""

    def _read(self):
        head = self._exactly(16)
        if head[:4] != b"ORGB":
            raise OSError("this is not an OpenRGB server")
        size = struct.unpack("<I", head[12:16])[0]
        if size > 4 << 20:
            raise OSError("the answer is too long")
        return struct.unpack("<I", head[8:12])[0], self._exactly(size)

    def _exactly(self, n):
        out = b""
        while len(out) < n:
            part = self.sock.recv(n - len(out))
            if not part:
                raise OSError("OpenRGB closed the connection")
            out += part
        return out

    def _ask(self, device, kind):
        self.sock.sendall(openrgb_packet(device, kind))
        while True:
            got, body = self._read()
            if got == kind:
                return body

    def _open(self, host):
        self.close()
        self.host = host
        self.sock = socket.create_connection((host, OPENRGB_PORT), timeout=1.5)
        self.sock.sendall(openrgb_packet(0, 50, b"Eidolarium\0"))
        count = struct.unpack("<I", self._ask(0, 0)[:4])[0]
        for device in range(min(count, 64)):
            name, leds = openrgb_controller(self._ask(device, 1))
            self.devices.append((device, name, leds))
            self.sock.sendall(openrgb_packet(device, 1100))  # Direct control.

    def send(self, host, universes):
        """Returns an error in words, or ""."""
        host = host or "127.0.0.1"
        if self.sock is None or host != self.host:
            if host == self.host and time.monotonic() < self.retry_at:
                return self.error
            try:
                self._open(host)
            except (OSError, struct.error, IndexError) as exc:
                self.close()
                self.retry_at = time.monotonic() + 5
                self.error = "OpenRGB does not answer at %s. Start its SDK server (%s)." % (host, getattr(exc, "strerror", None) or exc)
                return self.error
        pixels = pixels_of(universes)
        at = 0
        try:
            for device, _, leds in self.devices:
                run = pixels[at:at + leds]
                at += leds
                if not run:
                    break
                run += [b"\0\0\0"] * (leds - len(run))
                body = struct.pack("<IH", 6 + 4 * leds, leds) + b"".join(p + b"\0" for p in run)
                self.sock.sendall(openrgb_packet(device, 1050, body))
        except OSError as exc:
            self.close()
            self.retry_at = time.monotonic() + 5
            self.error = "OpenRGB stopped answering (%s)." % (exc.strerror or exc)
            return self.error
        self.error = ""
        return ""

    def close(self):
        if self.sock:
            self.sock.close()
        self.sock, self.host, self.devices = None, None, []


# -- Philips Hue -------------------------------------------------------------

def hue_state(rgb):
    """The bridge's colour (CIE x, y and brightness) for an sRGB colour."""
    r, g, b = [((v / 255 + 0.055) / 1.055) ** 2.4 if v > 10 else v / 255 / 12.92 for v in rgb]
    x = r * 0.4124 + g * 0.3576 + b * 0.1805
    y = r * 0.2126 + g * 0.7152 + b * 0.0722
    z = r * 0.0193 + g * 0.1192 + b * 0.9505
    if y < 0.002:
        return {"on": False, "transitiontime": 1}
    total = x + y + z
    return {"on": True, "bri": max(1, min(254, round(254 * max(rgb) / 255))), "xy": [round(x / total, 4), round(y / total, 4)], "transitiontime": 1}


class Hue:
    """Colours for Hue bulbs through the bridge's ordinary commands. The bridge takes about
    ten a second for all bulbs together, so the bulb that is furthest off goes first."""

    RATE = 0.1

    def __init__(self, request=None):
        self.request = request or self._request
        self.lock = threading.Condition()
        self.want = {}
        self.sent = {}
        self.target = None
        self.lights = None
        self.error = ""
        self.thread = None
        self.closed = False

    @staticmethod
    def _request(host, method, path, body=None):
        c = http.client.HTTPConnection(host, 80, timeout=3)
        try:
            c.request(method, path, json.dumps(body) if body is not None else None)
            return json.loads(c.getresponse().read(1 << 20))
        finally:
            c.close()

    def pair(self, host):
        """Asks the bridge for a key. Its round button must have been pressed just before."""
        try:
            answer = self.request(host, "POST", "/api", {"devicetype": "eidolarium#studio", "generateclientkey": True})
            first = answer[0] if isinstance(answer, list) and answer else {}
        except (OSError, ValueError, http.client.HTTPException) as exc:
            return {"ok": False, "error": "The Hue Bridge does not answer (%s)." % exc}
        key = (first.get("success") or {}).get("username")
        if isinstance(key, str) and re.fullmatch(r"[A-Za-z0-9-]{8,128}", key):
            # The second key is for entertainment areas (hue_stream.py). Very old bridges give none.
            client = first["success"].get("clientkey")
            client = client if isinstance(client, str) and re.fullmatch(r"[0-9A-Fa-f]{32}", client) else ""
            return {"ok": True, "key": key, "clientKey": client, "error": ""}
        if (first.get("error") or {}).get("type") == 101:
            return {"ok": False, "error": "Press the round button on the Hue Bridge, then try again within 30 seconds."}
        return {"ok": False, "error": "The Hue Bridge refused."}

    def send(self, host, key, universes):
        if not host or not key:
            return "Hue needs the bridge's address in Send to address, and a key: press Pair with the Hue Bridge."
        with self.lock:
            if self.target != (host, key):
                self.target, self.lights, self.sent, self.error = (host, key), None, {}, ""
            self.want = dict(enumerate(pixels_of(universes)[:50]))
            if not self.thread:
                self.thread = threading.Thread(target=self._loop, daemon=True)
                self.thread.start()
            self.lock.notify_all()
            return self.error

    def _next(self):
        """The bulb whose colour is furthest from what it was last told."""
        far = lambda i: sum(abs(a - b) for a, b in zip(self.want[i], self.sent[i])) if i in self.sent else 999
        waiting = [i for i in self.want if self.lights and i < len(self.lights)]
        best = max(waiting, key=far, default=None)
        return best if best is not None and far(best) > 4 else None

    def _loop(self):
        while not self.closed:
            with self.lock:
                target, lights = self.target, self.lights
                pick = self._next() if lights is not None else None
                rgb = self.want.get(pick)
                if lights is not None and pick is None:
                    self.lock.wait(1)
                    continue
            error, wait = "", self.RATE
            try:
                host, key = target
                if lights is None:
                    found = self.request(host, "GET", "/api/%s/lights" % key)
                    if not isinstance(found, dict):
                        raise ValueError("the key was refused: pair again")
                    ids = sorted((i for i, v in found.items() if isinstance(v, dict) and "xy" in (v.get("state") or {})), key=lambda i: (len(i), i))
                    if not ids:
                        raise ValueError("it has no colour lights")
                    with self.lock:
                        if self.target == target:
                            self.lights = ids
                else:
                    self.request(host, "PUT", "/api/%s/lights/%s/state" % (key, lights[pick]), hue_state(rgb))
                    with self.lock:
                        if self.target == target:
                            self.sent[pick] = rgb
            except (OSError, ValueError, http.client.HTTPException) as exc:
                error, wait = "Hue Bridge: %s." % (getattr(exc, "strerror", None) or exc), 3
            with self.lock:
                if self.target == target:
                    self.error = error
            time.sleep(wait)

    def close(self):
        self.closed = True
        with self.lock:
            self.lock.notify_all()


# -- WLED audio sync ---------------------------------------------------------

def wled_sound_packet(level, bands, peak, hz, count):
    """WLED's audio sync packet, version 2. level and the 16 bands are 0 to 1."""
    byte = lambda v: max(0, min(255, round(255 * v)))
    bands = [byte(v) for v in (list(bands) + [0] * 16)[:16]]
    raw = 255.0 * max(0.0, min(1.0, level))
    return struct.pack("<6s2xffBB16sHff", b"00002\0", raw, raw, 1 if peak else 0, count & 255, bytes(bands), 0, max(bands) * 16.0, max(1.0, min(11025.0, hz)))
