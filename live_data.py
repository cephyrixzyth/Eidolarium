"""Live data for the studio: MQTT topics and OSC addresses it watches, kept as
their newest value. Standard library only."""
import json
import math
import secrets
import select
import socket
import ssl
import threading
import time

MAX_WATCHED = 64
MAX_PACKET = 1 << 18
KEEPALIVE = 30
# How often the studio hears about a topic that changes all the time.
MIN_GAP = 1 / 30
REFUSED = {1: "it speaks another version of MQTT", 2: "it refused the client name", 3: "it is not available",
           4: "the user name or password is wrong", 5: "this user is not allowed in"}


class SecureSocket:
    """A TLS connection that one thread reads while others write. OpenSSL allows
    one call at a time, so waiting happens outside the lock."""

    def __init__(self, sock, host, checked):
        context = ssl.create_default_context()
        if not checked:
            context.check_hostname = False
            context.verify_mode = ssl.CERT_NONE
        self.lock = threading.Lock()
        self.timeout = sock.gettimeout()
        self.sock = context.wrap_socket(sock, server_hostname=host)
        self.sock.setblocking(False)

    def settimeout(self, seconds):
        self.timeout = seconds

    def _do(self, call):
        end = None if self.timeout is None else time.monotonic() + self.timeout
        while True:
            reads, writes = [], []
            with self.lock:
                try:
                    return call()
                except ssl.SSLWantReadError:
                    reads = [self.sock]
                except ssl.SSLWantWriteError:
                    writes = [self.sock]
            left = None if end is None else end - time.monotonic()
            try:
                ready = select.select(reads, writes, [], left if left is None else max(0, left))
            except ValueError as exc:  # Closed by another thread.
                raise OSError("closed") from exc
            if not any(ready):
                raise TimeoutError("timed out")

    def recv(self, most):
        try:
            return self._do(lambda: self.sock.recv(most))
        except ssl.SSLEOFError:
            return b""

    def sendall(self, data):
        view = memoryview(data)
        while view:
            view = view[self._do(lambda: self.sock.send(view)):]

    def shutdown(self, how):
        self.sock.shutdown(how)

    def close(self):
        self.sock.close()


def _text(value):
    data = value.encode("utf-8")
    return len(data).to_bytes(2, "big") + data


def _length(n):
    out = bytearray()
    while True:
        n, low = n >> 7, n & 127
        out.append(low | (128 if n else 0))
        if not n:
            return bytes(out)


def packet(kind, body=b""):
    return bytes((kind,)) + _length(len(body)) + body


def connect_packet(client, user="", password=""):
    flags = 0x02 | (0x80 if user else 0) | (0x40 if user and password else 0)
    body = _text("MQTT") + bytes((4, flags)) + KEEPALIVE.to_bytes(2, "big") + _text(client)
    if user:
        body += _text(user) + (_text(password) if password else b"")
    return packet(0x10, body)


def subscribe_packet(number, topics):
    return packet(0x82, number.to_bytes(2, "big") + b"".join(_text(t) + b"\0" for t in topics))


def publish_packet(topic, value, retain=False):
    return packet(0x31 if retain else 0x30, _text(topic) + value.encode("utf-8"))


def parse_publish(first, body):
    """(topic, text) of a message from the broker, or None."""
    if len(body) < 2:
        return None
    size = int.from_bytes(body[:2], "big")
    start = 2 + size + (2 if first & 0x06 else 0)
    if len(body) < start:
        return None
    return body[2:2 + size].decode("utf-8", "replace"), body[start:].decode("utf-8", "replace")


def valid_topic(topic, watching=True):
    """Topic names as MQTT defines them; + and # only for topics that are watched."""
    if not isinstance(topic, str) or not topic or len(topic.encode("utf-8", "replace")) > 250 or any(ord(c) < 32 for c in topic):
        return False
    if not watching:
        return "+" not in topic and "#" not in topic
    parts = topic.split("/")
    return all(("+" not in p or p == "+") and ("#" not in p or (p == "#" and i == len(parts) - 1)) for i, p in enumerate(parts))


def topic_matches(pattern, topic):
    want, have = pattern.split("/"), topic.split("/")
    if topic.startswith("$") and want[0] in ("+", "#"):
        return False
    for i, part in enumerate(want):
        if part == "#":
            return True
        if i >= len(have) or part not in ("+", have[i]):
            return False
    return len(want) == len(have)


def plain(value):
    """An OSC or MQTT value as what JSON can carry, short."""
    if isinstance(value, bool) or (isinstance(value, (int, float)) and math.isfinite(value)):
        return value
    return value[:4000] if isinstance(value, str) else str(value)[:200]


class LiveData:
    """`changed()` is called whenever there is something new for the studio."""

    def __init__(self, changed=lambda: None):
        self.changed = changed
        self.lock = threading.Lock()
        self.osc = frozenset()
        self.topics = ()
        self.broker = None
        self.values = {}      # key: [value, count, version]
        self.told = {}        # key: when the studio last heard about it
        self.version = 0
        self.status = "off"
        self.error = ""
        self.sock = None
        self.run = 0          # Counts up with every new connection wanted; older threads stop.
        self.number = 0
        self.later = None

    # What to watch ----------------------------------------------------------

    def configure(self, cfg):
        cfg = cfg if isinstance(cfg, dict) else {}
        listed = lambda name: [v for v in cfg.get(name) if isinstance(v, str)] if isinstance(cfg.get(name), list) else []
        osc = frozenset(a for a in listed("osc")[:MAX_WATCHED] if a.startswith("/") and len(a) <= 120)
        topics = tuple(dict.fromkeys(t for t in listed("topics") if valid_topic(t)))[:MAX_WATCHED]
        text = lambda key, most: cfg.get(key).strip()[:most] if isinstance(cfg.get(key), str) else ""
        port = cfg.get("port")
        broker = (text("host", 200), port if type(port) is int and 1 <= port <= 65535 else 1883, text("user", 200), (cfg.get("password") or "")[:200] if isinstance(cfg.get("password"), str) else "",
                  cfg.get("tls") if cfg.get("tls") in ("on", "unchecked") else "")
        broker = broker if broker[0] else None
        with self.lock:
            reconnect = broker != self.broker
            fresh = [t for t in topics if t not in self.topics]
            gone = [t for t in self.topics if t not in topics]
            self.osc, self.topics = osc, topics
            self.values = {k: v for k, v in self.values.items() if self._wanted(k)}
            self.broker = broker
        if reconnect:
            self._restart()
        elif self.status == "connected":
            if gone:
                self._send(packet(0xA2, self._next_number() + b"".join(_text(t) for t in gone)))
            if fresh:
                self._send(subscribe_packet(int.from_bytes(self._next_number(), "big"), fresh))

    def _wanted(self, key):
        kind, name = key.split(":", 1)
        return name in self.osc if kind == "osc" else name in self.topics

    def _next_number(self):
        self.number = self.number % 65535 + 1
        return self.number.to_bytes(2, "big")

    # Values -----------------------------------------------------------------

    def _put(self, key, value):
        now = time.monotonic()
        with self.lock:
            if not self._wanted(key):
                return
            count = self.values.get(key, (None, 0, 0))[1] + 1
            soon = now - self.told.get(key, -1) < MIN_GAP
            if not soon:
                self.told[key] = now
                self.version += 1
            # A value that comes too soon is kept and told a moment later.
            self.values[key] = [value, count, None if soon else self.version]
            if soon and not self.later:
                self.later = threading.Timer(MIN_GAP, self._catch_up)
                self.later.daemon = True
                self.later.start()
        if not soon:
            self.changed()

    def _catch_up(self):
        with self.lock:
            self.later = None
            self.version += 1
            for key, entry in self.values.items():
                if entry[2] is None:
                    entry[2] = self.version
                    self.told[key] = time.monotonic()
        self.changed()

    def heard_osc(self, address, args):
        if address in self.osc:
            values = [plain(a) for a in list(args)[:8]]
            self._put("osc:" + address, values[0] if len(values) == 1 else values if values else True)

    def event(self, since):
        """What changed after version `since`, with how often each value has come."""
        with self.lock:
            changed = {k: [v, n] for k, (v, n, at) in self.values.items() if at is not None and at > since}
        return {"kind": "data", "values": changed} if changed else None

    def info(self):
        return {"mqtt": self.status, "error": self.error}

    # MQTT -------------------------------------------------------------------

    def _restart(self):
        self.run += 1
        self._drop()
        self.status, self.error = ("connecting" if self.broker else "off"), ""
        if self.broker:
            threading.Thread(target=self._loop, args=(self.run, self.broker), daemon=True).start()

    def _drop(self):
        sock, self.sock = self.sock, None
        if sock:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            sock.close()

    def _send(self, data):
        sock = self.sock
        if not sock:
            return False
        try:
            sock.sendall(data)
            return True
        except OSError:
            return False

    def _loop(self, run, broker):
        wait = 1
        while self.run == run:
            try:
                sock = self._reach(broker)
            except ssl.SSLCertVerificationError as exc:
                problem = "The MQTT broker's certificate is not trusted (%s). For a broker of your own, choose Encrypted, certificate not checked." % (exc.verify_message or "unknown")
            except (ssl.SSLError, ConnectionResetError, ConnectionAbortedError):  # Aborted: how Windows says it
                problem = "The MQTT broker does not answer with encryption on this port." if broker[4] else "The MQTT broker closed the connection."
            except OSError as exc:
                problem = "Cannot reach the MQTT broker (%s)." % (exc.strerror or exc)
            else:
                if self.run != run:
                    sock.close()
                    return
                self.sock = sock
                problem = self._talk(run, sock, broker)
                sock.close()
            if self.run != run:
                return
            if self.status == "connected":
                wait = 1
            self.status, self.error = "error", problem
            time.sleep(wait)
            wait = min(wait * 2, 30)

    @staticmethod
    def _reach(broker):
        sock = socket.create_connection(broker[:2], timeout=5)
        if not broker[4]:
            return sock
        try:
            return SecureSocket(sock, broker[0], broker[4] == "on")
        except TimeoutError as exc:
            sock.close()
            raise ssl.SSLError("no answer") from exc
        except BaseException:
            sock.close()
            raise

    def _talk(self, run, sock, broker):
        """Runs one connection until it ends. Returns why it ended."""
        try:
            sock.sendall(connect_packet("eidolarium-" + secrets.token_hex(5), broker[2], broker[3]))
            first, body = self._read(sock)
            if first >> 4 != 2 or len(body) < 2:
                return "The address does not answer as an MQTT broker."
            if body[1]:
                return "The MQTT broker said no: %s." % REFUSED.get(body[1], "code %d" % body[1])
            self.status, self.error = "connected", ""
            with self.lock:
                topics = self.topics
            if topics:
                sock.sendall(subscribe_packet(int.from_bytes(self._next_number(), "big"), topics))
            sock.settimeout(KEEPALIVE / 2)
            quiet, told = False, time.monotonic()
            while self.run == run:
                # The broker counts what it hears from here, however much it sends itself.
                if time.monotonic() - told >= KEEPALIVE / 2:
                    told = time.monotonic()
                    sock.sendall(packet(0xC0))
                try:
                    first, body = self._read(sock)
                except TimeoutError:
                    if quiet:
                        return "The MQTT broker stopped answering."
                    quiet, told = True, time.monotonic()
                    sock.sendall(packet(0xC0))
                    continue
                quiet = False
                if first >> 4 == 3:
                    message = parse_publish(first, body)
                    if message:
                        for pattern in self.topics:
                            if topic_matches(pattern, message[0]):
                                self._put("mqtt:" + pattern, plain(message[1]))
        except (OSError, ValueError):
            pass
        return "The connection to the MQTT broker ended."

    def _read(self, sock):
        def exactly(n):
            data = bytearray()
            while len(data) < n:
                try:
                    more = sock.recv(n - len(data))
                except TimeoutError:
                    if data:
                        raise ValueError("cut off") from None
                    raise
                if not more:
                    raise ValueError("closed")
                data += more
            return bytes(data)
        first = exactly(1)[0]
        size = shift = 0
        try:
            while True:
                b = exactly(1)[0]
                size |= (b & 127) << shift
                shift += 7
                if not b & 128:
                    break
                if shift > 21:
                    raise ValueError("bad length")
            if size > MAX_PACKET:
                raise ValueError("too long")
            return first, exactly(size) if size else b""
        except TimeoutError:
            raise ValueError("cut off") from None

    def publish(self, data):
        data = data if isinstance(data, dict) else {}
        topic, value = data.get("topic"), data.get("value")
        if not valid_topic(topic, watching=False):
            return {"ok": False, "error": "Enter an MQTT topic without + or #."}
        if self.status != "connected":
            return {"ok": False, "error": self.error or "No MQTT broker is connected. Set one in Settings, Live data."}
        text = value if isinstance(value, str) else json.dumps(value)
        ok = self._send(publish_packet(topic, text[:4000], data.get("retain") is True))
        return {"ok": ok} if ok else {"ok": False, "error": "The MQTT broker did not take the message."}

    def close(self):
        self.run += 1
        self._send(packet(0xE0))
        self._drop()
        self.status = "off"
        if self.later:
            self.later.cancel()
