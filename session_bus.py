"""Asks other programs on a Linux desktop something over D-Bus, the way playerctl does.
Standard library only. It calls methods and reads the answers; it offers none itself."""
import os
import socket
import struct
import urllib.parse

LIMIT = 16 << 20
WAIT = 2.0
CALL, ANSWER, ERROR = 1, 2, 3
PATH, INTERFACE, MEMBER, ERROR_NAME, REPLY_TO, DESTINATION, SENDER, SIGNATURE = range(1, 9)
PLAIN = {"n": "h", "q": "H", "i": "i", "u": "I", "x": "q", "t": "Q", "d": "d", "h": "I"}
ALIGN = {"y": 1, "g": 1, "v": 1, "n": 2, "q": 2, "x": 8, "t": 8, "d": 8, "(": 8, "{": 8}


def bus_addresses(env=os.environ):
    """Where the bus of this desktop session may be, as connect() wants it."""
    out = []
    for one in env.get("DBUS_SESSION_BUS_ADDRESS", "").split(";"):
        kind, _, rest = one.partition(":")
        part = dict(p.split("=", 1) for p in rest.split(",") if "=" in p)
        if kind == "unix" and "path" in part:
            out.append(os.fsencode(urllib.parse.unquote(part["path"])))
        elif kind == "unix" and "abstract" in part:
            out.append(b"\0" + os.fsencode(urllib.parse.unquote(part["abstract"])))
    if not out and hasattr(os, "getuid"):
        usual = os.path.join(env.get("XDG_RUNTIME_DIR") or "/run/user/%d" % os.getuid(), "bus")
        if os.path.exists(usual):
            out.append(os.fsencode(usual))
    return out


def whole_type(signature, at):
    """Where the type that begins at `at` ends."""
    c = signature[at]
    if c == "a":
        return whole_type(signature, at + 1)
    if c in "({":
        close = ")" if c == "(" else "}"
        at += 1
        while signature[at] != close:
            at = whole_type(signature, at)
    return at + 1


class Reader:
    def __init__(self, data, order, at=0):
        self.data, self.order, self.at = data, order, at

    def take(self, n):
        if n < 0 or self.at + n > len(self.data):
            raise ValueError("cut short")
        self.at += n
        return self.data[self.at - n:self.at]

    def number(self, form):
        size = struct.calcsize("=" + form)
        self.at += -self.at % size
        return struct.unpack(self.order + form, self.take(size))[0]

    def values(self, signature, depth=0):
        out, at = [], 0
        while at < len(signature):
            end = whole_type(signature, at)
            out.append(self.value(signature[at:end], depth))
            at = end
        return out

    def value(self, kind, depth=0):
        if depth > 32:
            raise ValueError("too deep")
        c = kind[0]
        if c == "y":
            return self.take(1)[0]
        if c == "b":
            return bool(self.number("I"))
        if c in PLAIN:
            return self.number(PLAIN[c])
        if c in "so":
            text = self.take(self.number("I"))
            self.take(1)
            return text.decode("utf-8", "replace")
        if c == "g":
            text = self.take(self.take(1)[0])
            self.take(1)
            return text.decode("ascii", "replace")
        if c == "v":
            inner = self.value("g")
            if not inner or whole_type(inner, 0) != len(inner):
                raise ValueError("bad variant")
            return self.value(inner, depth + 1)
        if c == "(":
            self.at += -self.at % 8
            return tuple(self.values(kind[1:-1], depth + 1))
        if c == "a":
            length, inner = self.number("I"), kind[1:]
            self.at += -self.at % ALIGN.get(inner[0], 4)
            end = self.at + length
            if end > len(self.data):
                raise ValueError("cut short")
            if inner == "y":
                return self.take(length)
            items = []
            while self.at < end:
                if inner[0] == "{":
                    self.at += -self.at % 8
                    items.append(self.values(inner[1:-1], depth + 1))
                else:
                    items.append(self.value(inner, depth + 1))
                    if len(items) > 1 << 16:
                        raise ValueError("too long")
            return dict(items) if inner[0] == "{" else items
        raise ValueError("unknown type")


def string(text):
    data = text.encode()
    return struct.pack("<I", len(data)) + data + b"\0"


def pad(data, n):
    return data + bytes(-len(data) % n)


def call_message(serial, destination, path, interface, member, args=()):
    """A method call; every argument is text."""
    body = b""
    for a in args:
        body = pad(body, 4) + string(a)
    fields = b""
    for code, kind, text in ((PATH, "o", path), (INTERFACE, "s", interface), (MEMBER, "s", member), (DESTINATION, "s", destination)):
        fields = pad(fields, 8) + bytes((code, 1)) + kind.encode() + b"\0" + string(text)
    if args:
        fields = pad(fields, 8) + bytes((SIGNATURE, 1)) + b"g\0" + bytes((len(args),)) + b"s" * len(args) + b"\0"
    head = b"l" + bytes((CALL, 0, 1)) + struct.pack("<III", len(body), serial, len(fields)) + fields
    return pad(head, 8) + body


class SessionBus:
    """One connection: with SessionBus() as bus: bus.call(...). Raises OSError when nothing answers."""

    def __init__(self, addresses=None, wait=WAIT):
        self.serial = 0
        self.sock = None
        problem = OSError("There is no desktop session to ask.")
        for address in bus_addresses() if addresses is None else addresses:
            sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            sock.settimeout(wait)
            try:
                sock.connect(address)
                self.sock = sock
                self._sign_in()
                self.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "Hello")
                return
            except OSError as exc:
                problem, self.sock = exc, None
                sock.close()
        raise problem

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    def close(self):
        if self.sock:
            self.sock.close()
        self.sock = None

    def _sign_in(self):
        self.sock.sendall(b"\0AUTH EXTERNAL " + str(os.getuid()).encode().hex().encode() + b"\r\n")
        line = b""
        while not line.endswith(b"\r\n"):
            got = self.sock.recv(1)
            if not got or len(line) > 1000:
                raise OSError("The desktop session did not answer.")
            line += got
        if not line.startswith(b"OK"):
            raise OSError("The desktop session refused this program.")
        self.sock.sendall(b"BEGIN\r\n")

    def _exactly(self, n):
        out = bytearray()
        while len(out) < n:
            got = self.sock.recv(n - len(out))
            if not got:
                raise OSError("The desktop session closed the connection.")
            out += got
        return bytes(out)

    def _message(self):
        head = self._exactly(16)
        order = {b"l": "<", b"B": ">"}.get(head[:1])
        if not order:
            raise ValueError("not a message")
        body, _, fields = struct.unpack(order + "III", head[4:])
        if body + fields > LIMIT:
            raise ValueError("too long")
        head += self._exactly(fields + -fields % 8)
        about = dict(Reader(head, order, 12).value("a(yv)"))
        return head[1], about, Reader(self._exactly(body), order)

    def call(self, destination, path, interface, member, *args):
        """The list of values a method answers with."""
        self.serial += 1
        self.sock.sendall(call_message(self.serial, destination, path, interface, member, args))
        try:
            for _ in range(1000):  # Signals may come in between.
                kind, about, body = self._message()
                if about.get(REPLY_TO) != self.serial or kind not in (ANSWER, ERROR):
                    continue
                values = body.values(about.get(SIGNATURE, ""))
                if kind == ERROR:
                    raise OSError(str(values[0]) if values else str(about.get(ERROR_NAME, "error")))
                return values
        except (ValueError, IndexError, TypeError, struct.error) as exc:
            raise OSError("The desktop session sent something unreadable.") from exc
        raise OSError("The desktop session did not answer.")
