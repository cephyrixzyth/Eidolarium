"""Room lights that take colours over the home network without a hub: LIFX bulbs, strips and
tiles, Govee lamps with their LAN control on, and Nanoleaf panels. The pixels of the lights'
universes fill the lamps one after the other, in the order of their addresses.

LIFX: lan.developer.lifx.com. Govee: the LAN control guide, and the segment stream its own
desktop app uses. Nanoleaf: the OpenAPI, with external control over UDP."""
import base64
import http.client
import json
import math
import re
import socket
import struct
import threading
import time

from light_devices import pixels_of

KINDS = ("lifx", "govee", "nanoleaf")
LIFX_PORT = 56700
GOVEE_GROUP = "239.255.255.250"
GOVEE_SCAN, GOVEE_ANSWER, GOVEE_CONTROL = 4001, 4002, 4003
GOVEE_MAX_PARTS = 84  # What fits one message whose length is a single byte.
NANOLEAF_PORT = 16021
NANOLEAF_STREAM = 60222
SSDP = ("239.255.255.250", 1900)
# Parts of a Nanoleaf layout without lights: rhythm module, controllers, connectors, power.
NANOLEAF_DARK = {1, 12, 16, 19, 20}
MAX_LAMPS = 40
MAX_PIXELS = 2048
REPEAT = 2.0  # A colour that stays is sent again this often, in case a packet was lost.
BLACK = b"\0\0\0"


def clean_name(text, fallback):
    text = "".join(c for c in str(text or "") if c.isprintable()).strip()
    return text[:40] or fallback


def fit_places(points):
    """Places from any flat layout, y up, as fractions of a square, y down."""
    if not points:
        return []
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    span = max(max(xs) - min(xs), max(ys) - min(ys)) or 1
    mx, my = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    return [[round(0.5 + 0.8 * (x - mx) / span, 4), round(0.5 - 0.8 * (y - my) / span, 4)] for x, y in points]


class Lamp:
    """One lamp: `count` pixels, and `places` for them when the lamp knows its own shape."""
    kind = ""
    every = 0.05

    def __init__(self, host, ident, name, count=1, places=None):
        self.host, self.ident, self.name = host, ident, name
        self.count = max(1, min(MAX_PIXELS, count))
        self.places = places
        self.started = False
        self.last, self.at = None, 0.0

    def show(self, sock, colours, now):
        """Sends the colours when they changed or were last sent a while ago."""
        wait = self.every if colours != self.last else REPEAT
        if self.started and now - self.at < wait:
            return
        if not self.started:
            self.start(sock)
            self.started = True
        self.at, self.last = now, colours
        self.paint(sock, colours)

    def rest(self, sock):
        if self.started:
            self.started, self.last = False, None
            self.stop(sock)

    def start(self, sock):
        pass

    def stop(self, sock):
        pass

    def paint(self, sock, colours):
        raise NotImplementedError

    def told(self):
        return {"id": self.ident, "name": self.name, "address": self.host, "pixels": self.count, "places": self.places}


# -- LIFX --------------------------------------------------------------------

def lifx_packet(kind, payload=b"", target=b"", source=0x45494C55, sequence=0, answer=False):
    return struct.pack("<HHI8s6xBB8xH2x", 36 + len(payload), 1024 | 0x1000 | (0 if target else 0x2000), source, target,
                       1 if answer else 0, sequence & 255, kind) + payload


def lifx_read(data):
    """(target, kind, payload), or None for anything that is not a LIFX packet."""
    if len(data) < 36:
        return None
    size, protocol = struct.unpack_from("<HH", data)
    if size != len(data) or protocol & 0xFFF != 1024:
        return None
    return data[8:16], struct.unpack_from("<H", data, 32)[0], data[36:]


def lifx_colour(rgb, kelvin=3500):
    r, g, b = (v / 255 for v in rgb)
    top, low = max(r, g, b), min(r, g, b)
    span = top - low
    if not span:
        hue = 0.0
    elif top == r:
        hue = ((g - b) / span) % 6
    elif top == g:
        hue = (b - r) / span + 2
    else:
        hue = (r - g) / span + 4
    return struct.pack("<4H", round(hue / 6 * 65535), round(span / top * 65535) if top else 0, round(top * 65535), kelvin)


def lifx_tiles(payload):
    """[(x, y, width, height)] of a chain of tiles; x and y are their middles in tiles."""
    if len(payload) < 882:
        return []
    out = []
    for i in range(min(16, payload[881])):
        x, y, width, height = struct.unpack_from("<ffBB", payload, 1 + 55 * i + 8)
        if 0 < width <= 64 and 0 < height <= 64:
            out.append((x if math.isfinite(x) else i, y if math.isfinite(y) else 0.0, width, height))
    return out


class Lifx(Lamp):
    kind = "lifx"

    def __init__(self, host, target, port=None, name="", zones=0, extended=False, tiles=()):
        self.tiles, self.zones, self.extended = list(tiles), zones, extended
        self.target, self.port, self.sequence = target, port or LIFX_PORT, 0
        places = None
        if self.tiles:
            dots = []
            for x, y, w, h in self.tiles:
                side = max(w, h)
                dots += [(x + (c + 0.5 - w / 2) / side, y - (r + 0.5 - h / 2) / side) for r in range(h) for c in range(w)]
            places = fit_places(dots[:MAX_PIXELS])
        super().__init__(host, target[:6].hex(), name or "LIFX " + target[3:6].hex(), sum(t[2] * t[3] for t in self.tiles) or zones or 1, places)
        # An older strip takes a message for every run of zones, so it gets fewer frames.
        self.every = 0.25 if zones and not extended else 0.05

    def tell(self, sock, kind, payload):
        self.sequence += 1
        sock.sendto(lifx_packet(kind, payload, self.target, sequence=self.sequence), (self.host, self.port))

    def start(self, sock):
        self.tell(sock, 21, struct.pack("<H", 65535))

    def paint(self, sock, colours):
        fade = round(self.every * 1000)
        hsbk = [lifx_colour(c) for c in colours]
        if self.tiles:
            at = 0
            for i, (_, _, width, height) in enumerate(self.tiles):
                rows = max(1, 64 // width)
                for y in range(0, height, rows):
                    part = b"".join(hsbk[at + y * width:at + min(height, y + rows) * width])
                    self.tell(sock, 715, struct.pack("<6BI", i, 1, 0, 0, y, width, fade) + part.ljust(512, b"\0"))
                at += width * height
        elif self.zones and self.extended:
            for at in range(0, len(hsbk), 82):
                part = hsbk[at:at + 82]
                last = at + 82 >= len(hsbk)
                self.tell(sock, 510, struct.pack("<IBHB", fade, 1 if last else 0, at, len(part)) + b"".join(part).ljust(656, b"\0"))
        elif self.zones:
            runs = []
            for i, colour in enumerate(hsbk[:256]):
                if runs and runs[-1][2] == colour:
                    runs[-1][1] = i
                else:
                    runs.append([i, i, colour])
            for run in runs:
                self.tell(sock, 501, struct.pack("<BB8sIB", *run, fade, 1 if run is runs[-1] else 0))
        else:
            self.tell(sock, 102, b"\0" + hsbk[0] + struct.pack("<I", fade))


def find_lifx(sock, hosts, wait=0.8):
    """Every LIFX lamp that answers at the given addresses (broadcast ones or a lamp's own)."""
    found = {}

    def listen(seconds):
        end = time.monotonic() + seconds
        while (left := end - time.monotonic()) > 0:
            sock.settimeout(left)
            try:
                data, sender = sock.recvfrom(2048)
            except (socket.timeout, ConnectionError):
                continue
            packet = lifx_read(data)
            if not packet or packet[0] == bytes(8):
                continue
            target, kind, body = packet
            if kind == 3 and len(body) >= 5 and body[0] == 1 and len(found) < MAX_LAMPS:
                port = struct.unpack_from("<I", body, 1)[0]
                found.setdefault(target, {"host": sender[0], "port": port if 0 < port < 65536 else LIFX_PORT, "name": "", "zones": 0, "extended": False, "tiles": []})
            lamp = found.get(target)
            if not lamp or lamp["host"] != sender[0]:
                continue
            if kind == 25:
                lamp["name"] = clean_name(body[:32].split(b"\0")[0].decode("utf-8", "replace"), "")
            elif kind == 512 and len(body) >= 2:
                lamp["zones"], lamp["extended"] = min(1024, struct.unpack_from("<H", body)[0]), True
            elif kind in (503, 506) and body and not lamp["extended"]:
                lamp["zones"] = body[0]
            elif kind == 702:
                lamp["tiles"] = lifx_tiles(body)

    for _ in range(2):
        for host in hosts:
            try:
                sock.sendto(lifx_packet(2, answer=True), (host, LIFX_PORT))
            except OSError:
                pass
        listen(wait / 2)
    for _ in range(2):
        for target, lamp in found.items():
            for kind, body in ((23, b""), (511, b""), (502, b"\x00\xff"), (701, b"")):
                try:
                    sock.sendto(lifx_packet(kind, body, target, answer=True), (lamp["host"], lamp["port"]))
                except OSError:
                    pass
        if found:
            listen(wait / 2)
    return [Lifx(v["host"], target, v["port"], v["name"], v["zones"], v["extended"], v["tiles"]) for target, v in found.items()]


# -- Govee -------------------------------------------------------------------

def govee_message(cmd, data):
    return json.dumps({"msg": {"cmd": cmd, "data": data}}, separators=(",", ":")).encode()


def govee_stream(command, data):
    """The segment stream: a small packet with its checksum, wrapped in a message."""
    body = b"\xbb" + struct.pack(">HB", len(data), command) + data
    check = 0
    for value in body:
        check ^= value
    return govee_message("razer", {"pt": base64.b64encode(body + bytes((check,))).decode()})


class Govee(Lamp):
    kind = "govee"

    def __init__(self, host, ident="", name="", parts=1):
        super().__init__(host, ident or host, name or "Govee lamp", min(GOVEE_MAX_PARTS, parts))
        self.every = 0.05 if self.count > 1 else 0.1
        self.on, self.dark_since, self.opened = False, None, 0.0

    def tell(self, sock, message):
        sock.sendto(message, (self.host, GOVEE_CONTROL))

    def start(self, sock):
        self.tell(sock, govee_message("turn", {"value": 1}))
        self.on, self.opened, self.dark_since = True, 0.0, None

    def paint(self, sock, colours):
        now = time.monotonic()
        if self.count > 1:
            # The lamp goes back to its own effect a minute after the stream was opened or last fed.
            if not self.opened or now - self.opened > 20:
                self.tell(sock, govee_stream(0xB1, b"\x01"))
                self.opened = now
            self.tell(sock, govee_stream(0xB0, bytes((0, len(colours))) + b"".join(colours)))
            return
        # A lamp may show black as its dimmest light, so one that stays dark is switched off.
        if colours[0] == BLACK:
            self.dark_since = self.dark_since or now
            if self.on and now - self.dark_since > 1:
                self.on = False
                self.tell(sock, govee_message("turn", {"value": 0}))
            if not self.on:
                return
        else:
            self.dark_since = None
            if not self.on:
                self.on = True
                self.tell(sock, govee_message("turn", {"value": 1}))
        r, g, b = colours[0]
        self.tell(sock, govee_message("colorwc", {"color": {"r": r, "g": g, "b": b}, "colorTemInKelvin": 0}))

    def stop(self, sock):
        if self.count > 1:
            self.tell(sock, govee_stream(0xB1, b"\x00"))


def find_govee(addresses, host="", parts=1, wait=1.2):
    """Lamps answer on a fixed port, so only one program at a time can look for them."""
    found = {}
    answers = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        answers.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        answers.bind(("", GOVEE_ANSWER))
        ask = govee_message("scan", {"account_topic": "reserve"})
        for _ in range(2):
            if host:
                answers.sendto(ask, (host, GOVEE_SCAN))
            for address in [] if host else addresses:
                try:
                    answers.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(address))
                    answers.sendto(ask, (GOVEE_GROUP, GOVEE_SCAN))
                except OSError:
                    pass
            end = time.monotonic() + wait / 2
            while (left := end - time.monotonic()) > 0:
                answers.settimeout(left)
                try:
                    data, sender = answers.recvfrom(4096)
                    message = json.loads(data)["msg"]
                    if message["cmd"] == "scan" and len(found) < MAX_LAMPS:
                        ident = str(message["data"].get("device") or sender[0])[:60]
                        found[ident] = Govee(sender[0], ident, clean_name(message["data"].get("sku"), "Govee lamp"), parts)
                except (socket.timeout, ConnectionError, ValueError, KeyError, TypeError, AttributeError, RecursionError):
                    continue
    except OSError:
        if not host:
            raise
    finally:
        answers.close()
    # An address typed in is believed even when the lamp did not answer the question.
    return list(found.values()) or ([Govee(host, parts=parts)] if host else [])


# -- Nanoleaf ----------------------------------------------------------------

def nanoleaf_request(host, method, path, body=None):
    """(status, answer). The panels speak plain HTTP on their own port."""
    c = http.client.HTTPConnection(host, NANOLEAF_PORT, timeout=3)
    try:
        c.request(method, path, json.dumps(body) if body is not None else None, {"Content-Type": "application/json"} if body is not None else {})
        r = c.getresponse()
        data = r.read(1 << 20)
        return r.status, json.loads(data) if data.strip() else None
    finally:
        c.close()


def read_keys(text):
    """{address: key} from "address=key address=key"."""
    out = {}
    for part in str(text or "").split()[:MAX_LAMPS]:
        host, _, key = part.partition("=")
        if re.fullmatch(r"[A-Za-z0-9.-]{1,120}", host) and re.fullmatch(r"[A-Za-z0-9]{8,128}", key):
            out[host] = key
    return out


def nanoleaf_panels(info):
    """([panel number], [place]) of the panels that light up, left to right."""
    layout = info.get("panelLayout") or {}
    turn = math.radians(float((layout.get("globalOrientation") or {}).get("value") or 0))
    panels = []
    for p in ((layout.get("layout") or {}).get("positionData") or [])[:500]:
        number = int(p["panelId"])
        if p.get("shapeType") in NANOLEAF_DARK or not 0 < number < 65536:
            continue
        x, y = float(p.get("x") or 0), float(p.get("y") or 0)
        panels.append((x * math.cos(turn) - y * math.sin(turn), x * math.sin(turn) + y * math.cos(turn), number))
    panels.sort(key=lambda p: (round(p[0]), -p[1]))
    return [p[2] for p in panels], fit_places([p[:2] for p in panels])


class Nanoleaf(Lamp):
    kind = "nanoleaf"
    every = 0.1  # The panels fade for a tenth of a second at the shortest.

    def __init__(self, host, key, info, request=nanoleaf_request):
        self.panels, places = nanoleaf_panels(info)
        if not self.panels:
            raise ValueError("it has no panels")
        self.key, self.request = key, request
        self.first = info.get("model") == "NL22"  # Light Panels, the triangles of 2016.
        self.port = NANOLEAF_STREAM
        self.before = ""
        super().__init__(host, str(info.get("serialNo") or host)[:60], clean_name(info.get("name"), "Nanoleaf"), len(self.panels), places)

    def start(self, sock):
        path = "/api/v1/%s" % self.key
        _, effect = self.request(self.host, "GET", path + "/effects/select")
        # Names with a star are states, such as a plain colour, and cannot be chosen again.
        self.before = effect if isinstance(effect, str) and not effect.startswith("*") else self.before
        self.request(self.host, "PUT", path + "/state", {"on": {"value": True}})
        status, answer = self.request(self.host, "PUT", path + "/effects",
                                      {"write": {"command": "display", "animType": "extControl", "extControlVersion": "v1" if self.first else "v2"}})
        if status >= 400:
            raise ValueError("it refused to be steered")
        port = answer.get("streamControlPort") if self.first and isinstance(answer, dict) else None
        self.port = port if isinstance(port, int) and 0 < port < 65536 else NANOLEAF_STREAM

    def paint(self, sock, colours):
        if self.first:
            frame = bytes((min(255, len(self.panels)),)) + b"".join(bytes((n & 255, 1)) + c + b"\0\x01" for n, c in list(zip(self.panels, colours))[:255])
        else:
            frame = struct.pack(">H", len(self.panels)) + b"".join(struct.pack(">H3sBH", n, c, 0, 1) for n, c in zip(self.panels, colours))
        sock.sendto(frame, (self.host, self.port))

    def stop(self, sock):
        if self.before:
            self.request(self.host, "PUT", "/api/v1/%s/effects" % self.key, {"select": self.before})


def find_nanoleaf_hosts(addresses, wait=1.5):
    """Addresses of the panels on the network, whether or not they are paired."""
    found = []
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        for _ in range(2):
            for address in addresses:
                try:
                    sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(address))
                    for what in ("nanoleaf_aurora:light", "nanoleaf:nl29", "nanoleaf:nl42", "nanoleaf:nl52", "nanoleaf:nl59"):
                        sock.sendto(("M-SEARCH * HTTP/1.1\r\nHOST: %s:%d\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: %s\r\n\r\n" % (*SSDP, what)).encode(), SSDP)
                except OSError:
                    pass
            end = time.monotonic() + wait / 2
            while (left := end - time.monotonic()) > 0:
                sock.settimeout(left)
                try:
                    data, sender = sock.recvfrom(4096)
                except (socket.timeout, ConnectionError):
                    continue
                if b"nanoleaf" in data.lower() and sender[0] not in found and len(found) < MAX_LAMPS:
                    found.append(sender[0])
    finally:
        sock.close()
    return found


def pair_nanoleaf(host, keys, request=nanoleaf_request):
    """Asks for a key. The power button must have been held until its light flashed."""
    try:
        status, answer = request(host, "POST", "/api/v1/new")
    except (OSError, ValueError, http.client.HTTPException) as exc:
        return {"ok": False, "error": "The panels do not answer at %s (%s)." % (host, getattr(exc, "strerror", None) or exc)}
    key = answer.get("auth_token") if isinstance(answer, dict) else None
    if status == 200 and isinstance(key, str) and re.fullmatch(r"[A-Za-z0-9]{8,128}", key):
        keys = dict(read_keys(keys), **{host: key})
        return {"ok": True, "error": "", "keys": " ".join("%s=%s" % pair for pair in keys.items())}
    return {"ok": False, "error": "Hold the power button on the panels for 5 to 7 seconds until its light flashes, then try again within 30 seconds."}


# -- All of them -------------------------------------------------------------

class RoomLights:
    """Finds the lamps of one maker and feeds them from its own thread, so that a lamp that
    does not answer never holds up the picture."""

    IDLE = 2.0
    AGAIN = 10.0

    def __init__(self, request=nanoleaf_request):
        self.request = request
        self.lock = threading.Condition()
        self.finding = threading.Lock()
        self.target = None
        self.lamps = None
        self.pixels = []
        self.heard = 0.0
        self.fresh = False
        self.error = ""
        self.thread = None
        self.closed = False
        self.sock = None

    def _socket(self, adapter=""):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
            sock.bind((adapter, 0))
        except OSError:
            sock.close()
            raise
        return sock

    def _find(self, target):
        """The lamps in order, or a ValueError that says what to do."""
        kind, host, keys, parts, addresses, adapter = target
        lamps = []
        if kind == "lifx":
            # Home networks are taken as a /24, besides the address that means "everyone here".
            hosts = [host] if host else ["255.255.255.255"] + [a.rsplit(".", 1)[0] + ".255" for a in addresses]
            sock = self._socket(adapter)
            try:
                lamps = find_lifx(sock, hosts)
            finally:
                sock.close()
        elif kind == "govee":
            lamps = find_govee(addresses, host, parts)
        else:
            known = read_keys(keys)
            if host and host not in known:
                raise ValueError("press Pair with the panels first")
            if not known:
                raise ValueError("enter the panels' address in Send to address and press Pair with the panels")
            problem = None
            for address, key in known.items():
                if host and address != host:
                    continue
                try:
                    status, info = self.request(address, "GET", "/api/v1/%s" % key)
                    if status in (401, 403):
                        raise ValueError("the key was refused: pair again")
                    lamps.append(Nanoleaf(address, key, info if isinstance(info, dict) else {}, self.request))
                except (OSError, ValueError, KeyError, TypeError, http.client.HTTPException) as exc:
                    problem = "%s: %s" % (address, getattr(exc, "strerror", None) or exc)
            if problem and not lamps:
                raise ValueError(problem)
        if not lamps:
            raise ValueError("Govee lamps answer only with LAN Control on, in the lamp's settings in the Govee app" if kind == "govee" else "no lamp answered on this network")
        order = lambda lamp: ([int(n) if n.isdigit() else 0 for n in lamp.host.split(".")], lamp.host, lamp.ident)
        return sorted(lamps, key=order)

    def find(self, kind, host, keys, parts, addresses, adapter=""):
        """The lamps for the studio's list, from a fresh look at the network."""
        target = (kind, host, keys, parts, tuple(addresses), adapter)
        try:
            with self.finding:
                lamps = self._find(target)
        except (OSError, ValueError) as exc:
            return {"ok": False, "lamps": [], "error": "Nothing found: %s." % (getattr(exc, "strerror", None) or exc)}
        with self.lock:
            told = [lamp.told() for lamp in lamps]
            if self.target == target:
                # Look again before the next frame, so that new lamps join in.
                self.lamps, self.fresh = None, True
                self.lock.notify_all()
        return {"ok": True, "lamps": told, "error": ""}

    def send(self, kind, host, keys, parts, addresses, adapter, universes):
        """Returns an error in words, or ""."""
        target = (kind, host, keys, parts, tuple(addresses), adapter)
        with self.lock:
            if self.target != target:
                self.target, self.error, self.fresh = target, "", True
            self.pixels = pixels_of(universes)
            self.heard = time.monotonic()
            if not self.thread:
                self.thread = threading.Thread(target=self._loop, daemon=True)
                self.thread.start()
            self.lock.notify_all()
            return self.error

    def _each(self, lamps, sock, act):
        """Runs act for every lamp and returns the first problem in words."""
        problem = ""
        for lamp in lamps:
            try:
                act(lamp, sock)
            except (OSError, ValueError, http.client.HTTPException) as exc:
                lamp.started = False
                lamp.away_until = time.monotonic() + self.AGAIN
                problem = problem or "%s: %s." % (lamp.name, getattr(exc, "strerror", None) or exc)
        return problem

    def _loop(self):
        lamps, sock, looked, target = [], None, None, None
        rest = lambda lamp, s: lamp.rest(s)
        while True:
            with self.lock:
                now = time.monotonic()
                idle = now - self.heard > self.IDLE
                if self.closed or idle and not any(lamp.started for lamp in lamps):
                    if self.closed:
                        break
                    self.lock.wait(1)
                    continue
                fresh, self.fresh = self.fresh, False
                previous, target, pixels = target, self.target, self.pixels
            if idle:
                self._each(lamps, sock, rest)
                continue
            if fresh or looked is None or not lamps and now - looked > self.AGAIN:
                if lamps and previous != target:
                    self._each(lamps, sock, rest)
                error = ""
                try:
                    if sock is None or previous != target:
                        if sock:
                            sock.close()
                        sock = None
                        sock = self._socket(target[5])
                    with self.finding:
                        found = self._find(target)
                    # A lamp that was already lit stays lit, without starting over.
                    lit = {(lamp.host, lamp.ident, lamp.count): lamp for lamp in lamps if lamp.started}
                    lamps = [lit.get((lamp.host, lamp.ident, lamp.count), lamp) for lamp in found]
                except (OSError, ValueError) as exc:
                    if previous != target or not lamps:
                        lamps, error = [], "Lights: %s." % (getattr(exc, "strerror", None) or exc)
                looked = time.monotonic()
                with self.lock:
                    if self.target == target:
                        self.lamps, self.error = lamps, error
                        self.lock.notify_all()
                continue
            at = 0
            shares = {}
            for lamp in lamps:
                run = pixels[at:at + lamp.count]
                at += lamp.count
                shares[lamp] = run + [BLACK] * (lamp.count - len(run)) if run else None

            def paint(lamp, s):
                if shares[lamp] and now >= getattr(lamp, "away_until", 0):
                    lamp.show(s, shares[lamp], now)

            problem = self._each(lamps, sock, paint)
            with self.lock:
                if self.target == target and lamps:
                    waiting = any(now < getattr(lamp, "away_until", 0) for lamp in lamps)
                    self.error = "Lights: " + problem if problem else self.error if waiting else ""
                if not self.closed:
                    self.lock.wait(0.02)
        if sock:
            # The last frame, usually the dark one, and then the lamps get their own look back.
            at = 0
            for lamp in lamps:
                run = self.pixels[at:at + lamp.count]
                at += lamp.count
                if lamp.started and run:
                    last = [bytes(c) for c in run] + [BLACK] * (lamp.count - len(run))
                    self._each([lamp], sock, lambda one, s, last=last: one.paint(s, last))
            self._each(lamps, sock, rest)
            sock.close()

    def close(self):
        self.closed = True
        with self.lock:
            self.lock.notify_all()
        if self.thread:
            self.thread.join(1.5)
