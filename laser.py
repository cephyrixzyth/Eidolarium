"""Laser projectors through a network DAC: Ether Dream (TCP) and IDN, the ILDA Digital
Network (UDP). Nothing is sent until somebody arms the output in the studio, and the
light goes out by itself when the studio falls silent, its tab closes, the connection
fails or the output is stopped. laser-frame.js draws the frames; the checks here run
again on every point, so a fault in the page cannot hold a beam still.

None of this makes a show safe for people in the beam's path."""
import math
import secrets
import select
import socket
import struct
import threading
import time

ETHERDREAM_PORT, ETHERDREAM_CALL = 7765, 7654
IDN_PORT = 7255
RATES = (5000, 45000)
MAX_POINTS = 6000
QUIET, GONE = 0.35, 3.0  # Seconds without a new frame until dark, and until disarmed.
STILL, STILL_SECONDS = 0.01, 0.002  # As in laser-frame.js.
MIN_SIZE = 0.06
DARK_STEP = 0.08
CENTRE = (0.0, 0.0, 0, 0, 0)


def read_points(data):
    """[(x, y, r, g, b)] with x and y from -1 to 1, or None."""
    if len(data) % 7 or len(data) > MAX_POINTS * 7:
        return None
    return [(max(-1.0, x / 32767), max(-1.0, y / 32767), r, g, b) for x, y, r, g, b in struct.iter_unpack(">hhBBB", data)]


class Guard:
    """Passes points on, dark where the beam would stand still, whichever frames they come from."""

    def __init__(self, rate, level):
        self.most = max(4, int(rate * STILL_SECONDS))
        self.top = max(0, min(255, round(255 * level)))
        self.spot, self.held, self.at = None, 0, (0.0, 0.0)

    def frame(self, points):
        lit = [p for p in points if p[2] or p[3] or p[4]]
        if lit and max(max(p[i] for p in lit) - min(p[i] for p in lit) for i in (0, 1)) < MIN_SIZE:
            points = [(x, y, 0, 0, 0) for x, y, *_ in points]
        out = []
        if points:
            # The mirrors travel dark from where the last frame ended.
            (x0, y0), (x1, y1) = self.at, points[0][:2]
            steps = math.ceil(math.hypot(x1 - x0, y1 - y0) / DARK_STEP)
            out += [(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps, 0, 0, 0) for i in range(1, steps)]
        for x, y, r, g, b in points:
            if r or g or b:
                if self.spot and math.hypot(x - self.spot[0], y - self.spot[1]) < STILL:
                    self.held += 1
                else:
                    self.spot, self.held = (x, y), 1
                if self.held > self.most:
                    r = g = b = 0
            out.append((x, y, min(r, self.top), min(g, self.top), min(b, self.top)))
            self.at = (x, y)
        return out


# -- Devices ---------------------------------------------------------------------
# Each has room() for how many points it takes now, send(points) and close(). They
# keep little in hand, so that a stop is a stop.

class Refused(OSError):
    """The DAC answered, and did not take it."""

    def __init__(self, code):
        super().__init__({0x46: "its memory is full", 0x49: "it did not take the command", 0x21: "its emergency stop is on"}.get(code, "it answered %02X" % code))
        self.code = code


class EtherDream:
    AHEAD = 0.06  # Seconds of points kept in the DAC.

    def __init__(self, host, rate):
        self.rate, self.playing, self.full, self.at = rate, False, 0, time.monotonic()
        self.capacity = 1700
        self.sock = socket.create_connection((host, ETHERDREAM_PORT), timeout=2)
        try:
            self.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            engine, playback = self._answer()
            if engine == 3:
                engine, playback = self._ask(b"c")
            if engine == 3:
                raise OSError("its own emergency stop is on")
            if playback:
                self._ask(b"s")
            self._ask(b"p")
        except BaseException:
            self.sock.close()
            raise

    def _answer(self):
        data = b""
        while len(data) < 22:
            part = self.sock.recv(22 - len(data))
            if not part:
                raise OSError("it closed the connection")
            data += part
        code, _, _, engine, playback, _, _, _, _, full, _, _ = struct.unpack("<BBBBBBHHHHII", data)
        self.full, self.at = full, time.monotonic()
        if code != 0x61:
            raise Refused(code)
        return engine, playback

    def _ask(self, message):
        self.sock.sendall(message)
        return self._answer()

    def room(self):
        left = max(0, self.full - (time.monotonic() - self.at) * self.rate) if self.playing else self.full
        return int(min(self.capacity, self.rate * self.AHEAD) - left)

    def send(self, points):
        body = b"".join(struct.pack("<HhhHHHHHH", 0, round(x * 32767), round(y * 32767), r * 257, g * 257, b * 257, max(r, g, b) * 257, 0, 0) for x, y, r, g, b in points)
        data = b"d" + struct.pack("<H", len(points)) + body
        try:
            engine, _ = self._ask(data)
        except Refused as exc:
            if not self.playing or exc.code != 0x49:
                raise
            # It ran dry, for example while this computer was busy: start again.
            self.playing = False
            self._ask(b"p")
            engine, _ = self._ask(data)
        if engine == 3:
            raise OSError("its emergency stop is on")
        if not self.playing:
            self._ask(b"b" + struct.pack("<HI", 0, self.rate))
            self.playing = True

    def close(self):
        try:
            # The emergency stop shuts the light off at once, without playing out what is left.
            self.sock.settimeout(0.5)
            self.sock.sendall(b"\0")
            self._answer()
        except OSError:
            pass
        self.sock.close()


class Idn:
    AHEAD = 0.03
    # X and Y with 16 bits, then red, green and blue.
    SHAPE = struct.pack(">8H", 0x4200, 0x4010, 0x4210, 0x4010, 0x527E, 0x5214, 0x51CC, 0)

    def __init__(self, host, rate):
        self.rate, self.sequence, self.described = rate, 0, 0.0
        self.sock = socket.socket(socket.getaddrinfo(host, IDN_PORT, type=socket.SOCK_DGRAM)[0][0], socket.SOCK_DGRAM)
        try:
            self.sock.connect((host, IDN_PORT))
            # Without an answer to this, nothing there would ever stop on our word either.
            self.sock.settimeout(1.5)
            self.sock.send(struct.pack(">BBH", 0x10, 0, 0))
            while self.sock.recv(1500)[:1] != b"\x11":
                pass
        except BaseException:
            self.sock.close()
            raise
        self.started = self.next = time.monotonic()

    def _message(self, chunk, body, config=b"", command=0x40):
        self.sequence = (self.sequence + 1) & 0xFFFF
        at = int((self.next - self.started) * 1e6) & 0xFFFFFFFF
        head = struct.pack(">HBBI", 8 + len(config) + len(body), 0x80 | (0x40 if config else 0), chunk, at)
        self.sock.send(struct.pack(">BBH", command, 0, self.sequence) + head + config + body)

    def room(self):
        now = time.monotonic()
        # What a stall missed is not made up for: it would all be queued as light.
        return int((now + self.AHEAD - max(self.next, now)) * self.rate)

    def send(self, points):
        now = time.monotonic()
        self.next = max(self.next, now)
        for i in range(0, len(points), 180):
            part = points[i:i + 180]
            config = b""
            if now - self.described > 0.2:
                self.described = now
                config = struct.pack(">BBBB", 4, 1, 0, 1) + self.SHAPE
            span = len(part) / self.rate
            body = struct.pack(">I", round(span * 1e6)) + b"".join(struct.pack(">hhBBB", round(x * 32767), round(y * 32767), r, g, b) for x, y, r, g, b in part)
            self._message(1, body, config)
            self.next += span

    def close(self):
        try:
            self.send([CENTRE] * max(20, int(self.rate * 0.01)))
            self._message(0, b"", struct.pack(">BBBB", 0, 2, 0, 0), 0x44)
            self.sock.send(struct.pack(">BBH", 0x46, 0, (self.sequence + 1) & 0xFFFF))
        except OSError:
            pass
        self.sock.close()


DEVICES = {"etherdream": EtherDream, "idn": Idn}


def find(broadcasts, seconds=1.4):
    """DACs that answer on this network: [{"device", "host", "name"}]."""
    found, socks = {}, []
    try:
        ether = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        socks.append(ether)
        ether.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            ether.bind(("", ETHERDREAM_CALL))  # Ether Dreams call out once a second.
        except OSError:
            pass
        idn = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        socks.append(idn)
        idn.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        idn.bind(("", 0))
        for address in broadcasts:
            try:
                idn.sendto(struct.pack(">BBH", 0x10, 0, 1), (address, IDN_PORT))
            except OSError:
                pass
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            for sock in select.select(socks, [], [], max(0, end - time.monotonic()))[0]:
                try:
                    data, (host, _) = sock.recvfrom(1500)
                except OSError:
                    continue
                if sock is ether and len(data) == 36:
                    found[("etherdream", host)] = "Ether Dream " + data[:6].hex(":")
                elif sock is idn and data[:1] == b"\x11" and len(data) >= 44:
                    found[("idn", host)] = data[24:44].split(b"\0")[0].decode("utf-8", "replace") or "IDN projector"
    finally:
        for sock in socks:
            sock.close()
    return [{"device": device, "host": host, "name": name} for (device, host), name in sorted(found.items())]


# -- The output ------------------------------------------------------------------

class LaserOut:
    def __init__(self, devices=DEVICES):
        self.devices = devices
        self.lock = threading.Condition()
        self.token = None
        self.owner = None
        self.points, self.fresh = [], False
        self.heard = 0.0
        self.state, self.error = "off", ""
        self.thread = None

    def info(self):
        return {"armed": self.token is not None, "state": self.state, "error": self.error}

    def arm(self, data, owner):
        """Starts the output, dark. Returns {"ok", "token"}: frames are taken with that token only."""
        device, host, rate, level = (data.get(k) for k in ("device", "host", "pps", "level"))
        number = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
        if device not in self.devices or not number(rate) or not RATES[0] <= rate <= RATES[1] or not number(level) or not 0 <= level <= 1:
            return {"ok": False, "error": "The laser settings make no sense."}
        self.stop()
        with self.lock:
            self.token = token = secrets.token_urlsafe(18)
            self.owner, self.points, self.fresh = owner, [], False
            self.heard = time.monotonic()
            self.state, self.error = "connecting", ""
            self.thread = threading.Thread(target=self._run, args=(token, device, host, int(rate), level), daemon=True)
            self.thread.start()
            self.lock.wait_for(lambda: self.token != token or self.state == "on", 6)
            ready = self.token == token and self.state == "on"
            error = self.error
        if not ready:
            self.stop(token)
            return {"ok": False, "error": error or "The laser DAC does not answer."}
        return {"ok": True, "token": token, "error": ""}

    def frame(self, token, data):
        points = read_points(data)
        with self.lock:
            if not self.token or token != self.token:
                return {"ok": False, "armed": False, "error": self.error or "The laser is not armed."}
            if points is None:
                return {"ok": False, "armed": True, "error": "Malformed laser frame."}
            self.points, self.fresh, self.heard = points, True, time.monotonic()
        return {"ok": True, "armed": True, "error": ""}

    def stop(self, token=None, error=""):
        """Light off now. With a token, only if that arming is still the current one."""
        with self.lock:
            if token is not None and token != self.token:
                return
            thread, self.token, self.owner = self.thread, None, None
            self.state, self.error = "off", error
            self.lock.notify_all()
        if thread and thread is not threading.current_thread():
            thread.join(2)

    def owner_gone(self, owner):
        """The studio tab that armed the laser closed."""
        with self.lock:
            token = self.token if self.owner == owner else None
        if token:
            self.stop(token, "The studio tab that armed the laser closed.")

    def _run(self, token, device, host, rate, level):
        link, error = None, ""
        try:
            link = self.devices[device](host, rate)
            guard, waiting, shown = Guard(rate, level), [], []
            with self.lock:
                if self.token == token:
                    self.state = "on"
                    self.heard = time.monotonic()
                    self.lock.notify_all()
            while True:
                with self.lock:
                    if self.token != token:
                        return
                    silent = time.monotonic() - self.heard
                    if silent > GONE:
                        error = "No picture came from the studio for %d seconds, so the laser was disarmed." % GONE
                        return
                    if silent > QUIET:
                        # Dark at once, not at the end of the drawing.
                        shown, waiting = [], [p[:2] + (0, 0, 0) for p in waiting[:200]]
                    elif self.fresh:
                        shown, self.fresh = self.points, False
                room = link.room()
                if room < 40:
                    time.sleep(0.003)
                    continue
                while len(waiting) < room:
                    waiting += guard.frame(shown or [CENTRE] * 40)
                link.send(waiting[:room])
                waiting = waiting[room:]
        except (OSError, ValueError, struct.error) as exc:
            error = "The laser DAC at %s: %s." % (host, "no answer" if isinstance(exc, socket.timeout) else getattr(exc, "strerror", None) or exc)
        finally:
            if link:
                link.close()
            self.stop(token, error)
