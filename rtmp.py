"""Sends a live picture and sound to a streaming server over RTMP or RTMPS.
Standard library only.

The studio encodes H.264 and AAC in the browser and hands over FLV tags; what is in a
tag is exactly what an RTMP message carries, so nothing is encoded again here."""
import os
import select
import socket
import ssl
import struct
import time
import urllib.parse

CHUNK = 4096
WAIT = 15.0
SET_CHUNK, ACK, CONTROL, WINDOW, BANDWIDTH, AUDIO, VIDEO, DATA, COMMAND = 1, 3, 4, 5, 6, 8, 9, 18, 20
PING, PONG = 6, 7
LARGEST = 1 << 24


class RtmpError(OSError):
    pass


# ── Values (AMF 0) ──

def pack(*values):
    out = b""
    for v in values:
        if v is None:
            out += b"\5"
        elif isinstance(v, bool):
            out += b"\1" + bytes([v])
        elif isinstance(v, (int, float)):
            out += b"\0" + struct.pack(">d", v)
        elif isinstance(v, str):
            data = v.encode()
            out += b"\2" + struct.pack(">H", len(data)) + data if len(data) < 65536 else b"\x0c" + struct.pack(">I", len(data)) + data
        else:
            pairs = b"".join(struct.pack(">H", len(k.encode())) + k.encode() + pack(w) for k, w in v.items())
            out += b"\3" + pairs + b"\0\0\x09"
    return out


def unpack(data, at=0, depth=0):
    """(value, where the next one begins)"""
    if depth > 16:
        raise ValueError("too deep")
    kind, at = data[at], at + 1
    if kind == 0:
        return struct.unpack_from(">d", data, at)[0], at + 8
    if kind == 1:
        return bool(data[at]), at + 1
    if kind in (2, 12):
        size, at = (struct.unpack_from(">H", data, at)[0], at + 2) if kind == 2 else (struct.unpack_from(">I", data, at)[0], at + 4)
        return data[at:at + size].decode("utf-8", "replace"), at + size
    if kind in (3, 8):
        out, at = {}, at + (4 if kind == 8 else 0)
        while data[at:at + 3] != b"\0\0\x09":
            size = struct.unpack_from(">H", data, at)[0]
            name = data[at + 2:at + 2 + size].decode("utf-8", "replace")
            out[name], at = unpack(data, at + 2 + size, depth + 1)
        return out, at + 3
    if kind == 10:
        count, at = struct.unpack_from(">I", data, at)[0], at + 4
        out = []
        for _ in range(min(count, 1000)):
            value, at = unpack(data, at, depth + 1)
            out.append(value)
        return out, at
    if kind == 11:
        return None, at + 10
    if kind in (5, 6):
        return None, at
    raise ValueError("unknown value")


def values(data):
    out, at = [], 0
    while at < len(data):
        value, at = unpack(data, at)
        out.append(value)
    return out


def place(url, key):
    """(secure, host, port, app, stream name) of a server address and its key."""
    parts = urllib.parse.urlsplit(url.strip())
    secure = parts.scheme.lower() == "rtmps"
    path = parts.path.strip("/") + ("?" + parts.query if parts.query else "")
    app, name = (path, key.strip()) if key and key.strip() else path.rpartition("/")[::2]
    if not parts.hostname or not app or not name:
        raise ValueError("The server address needs an application and a stream key, such as rtmp://server/live and a key.")
    return secure, parts.hostname, parts.port or (443 if secure else 1935), app, name


def tags(data):
    """[(type, milliseconds, content)] of FLV tags; ValueError for anything else."""
    out, at = [], 0
    while at < len(data):
        if at + 15 > len(data) or data[at] not in (AUDIO, VIDEO):
            raise ValueError("not a tag")
        size = int.from_bytes(data[at + 1:at + 4], "big")
        when = int.from_bytes(data[at + 4:at + 7], "big") | data[at + 7] << 24
        body = data[at + 11:at + 11 + size]
        if len(body) != size or at + 15 + size > len(data):
            raise ValueError("cut short")
        out.append((data[at], when, body))
        at += 15 + size
    return out


class RtmpPush:
    """One stream to one server. connect(), then send() from one thread; abort() from any."""

    def __init__(self, url, key, about=None, context=None):
        self.secure, self.host, self.port, self.app, self.name = place(url, key or "")
        scheme = "rtmps" if self.secure else "rtmp"
        usual = self.port == (443 if self.secure else 1935)
        host = "[%s]" % self.host if ":" in self.host else self.host
        self.address = "%s://%s%s/%s" % (scheme, host, "" if usual else ":%d" % self.port, self.app)
        self.about, self.context = about or {}, context
        self.sock = None
        self.stopped, self.connecting = False, True
        self.stream = 0
        self.calls = 0
        self.incoming = bytearray()
        self.chunk_in, self.parts = 128, {}
        self.heard, self.acked, self.window = 0, 0, 2500000

    # ── Going out ──
    def _write(self, data):
        view = memoryview(data)
        end = time.monotonic() + WAIT
        while view:
            if self.stopped:
                raise RtmpError("The stream was stopped.")
            if time.monotonic() > end:
                raise RtmpError("The server takes no more data.")
            # A server that is slow to read must not keep its own messages waiting.
            readable, writable, _ = select.select([self.sock], [self.sock], [], 0.5)
            if readable:
                self._read()
            if writable:
                try:
                    sent = self.sock.send(view[:65536])
                except (ssl.SSLWantReadError, ssl.SSLWantWriteError, BlockingIOError):
                    time.sleep(0.002)
                    continue
                if sent:
                    view, end = view[sent:], time.monotonic() + WAIT

    def _message(self, channel, kind, body, when=0, stream=0):
        when &= 0xFFFFFFFF
        late = struct.pack(">I", when) if when >= 0xFFFFFF else b""
        head = bytes([channel]) + min(when, 0xFFFFFF).to_bytes(3, "big") + len(body).to_bytes(3, "big") + bytes([kind]) + struct.pack("<I", stream) + late
        out = [head, body[:CHUNK]]
        for at in range(CHUNK, len(body), CHUNK):
            out += [bytes([0xC0 | channel]) + late, body[at:at + CHUNK]]
        return b"".join(out)

    def _call(self, name, *args, stream=0):
        self.calls += 1
        self._write(self._message(3 if not stream else 4, COMMAND, pack(name, self.calls, *args), stream=stream))
        return self.calls

    # ── Coming in ──
    def _read(self):
        """Takes what has arrived and answers what must be answered at once."""
        try:
            data = self.sock.recv(65536)
        except (ssl.SSLWantReadError, ssl.SSLWantWriteError, BlockingIOError):
            return
        if not data:
            raise RtmpError("The server closed the connection.")
        self.incoming += data
        self.heard += len(data)

    def _messages(self):
        """[(type, content)] that are complete."""
        out = []
        while True:
            got = self._chunk()
            if got is None:
                return out
            if got:
                kind, body = got
                if kind == SET_CHUNK and len(body) >= 4:
                    self.chunk_in = max(1, min(LARGEST, int.from_bytes(body[:4], "big") & 0x7FFFFFFF))
                elif kind == WINDOW and len(body) >= 4:
                    self.window = max(1, int.from_bytes(body[:4], "big"))
                elif kind == BANDWIDTH and len(body) >= 4:
                    self._write(self._message(2, WINDOW, body[:4]))
                elif kind == CONTROL and body[:2] == struct.pack(">H", PING):
                    self._write(self._message(2, CONTROL, struct.pack(">H", PONG) + body[2:6]))
                else:
                    out.append(got)
            if self.heard - self.acked >= self.window:
                self.acked = self.heard
                self._write(self._message(2, ACK, struct.pack(">I", self.heard & 0xFFFFFFFF)))

    def _chunk(self):
        """One chunk: a finished message, () for a part of one, or None when more has to arrive."""
        data = self.incoming
        if not data:
            return None
        form, channel, at = data[0] >> 6, data[0] & 63, 1
        if channel < 2:
            at = 2 + channel
            if len(data) < at:
                return None
            channel = 64 + data[1] + (data[2] << 8 if channel else 0)
        last = self.parts.get(channel, {"size": 0, "kind": 0, "late": False, "body": b""})
        size, kind, late, body = last["size"], last["kind"], last["late"], last["body"]
        head = (11, 7, 3, 0)[form]
        if len(data) < at + head:
            return None
        if head:
            late = data[at:at + 3] == b"\xff\xff\xff"
        if head >= 7:
            size, kind = int.from_bytes(data[at + 3:at + 6], "big"), data[at + 6]
        at += head + (4 if late else 0)
        n = min(self.chunk_in, size - len(body))
        if len(data) < at + n:
            return None
        body += bytes(data[at:at + n])
        del data[:at + n]
        whole = len(body) >= size
        self.parts[channel] = {"size": size, "kind": kind, "late": late, "body": b"" if whole else body}
        return (kind, body) if whole else ()

    def _wait(self, done):
        end = time.monotonic() + WAIT
        while time.monotonic() < end and not self.stopped:
            for kind, body in self._messages():
                if kind == 17:
                    kind, body = COMMAND, body[1:]
                if kind != COMMAND:
                    continue
                got = values(body)
                about = next((v for v in got[2:] if isinstance(v, dict) and ("code" in v or "description" in v)), {})
                why = str(about.get("description") or about.get("code") or "")
                if got[0] in ("_error", "close") or about.get("level") == "error":
                    # Some servers do not know the calls that only older ones need.
                    if got[0] == "_error" and got[1] not in self.needed:
                        continue
                    raise RtmpError("The server refused the stream" + (": " + why if why else ".") )
                answer = done(got, about)
                if answer is not None:
                    return answer
            pending = getattr(self.sock, "pending", lambda: 0)()
            if pending or select.select([self.sock], [], [], 0.25)[0]:
                self._read()
        raise RtmpError("The stream was stopped." if self.stopped else "The server did not answer.")

    # ── The stream ──
    def connect(self):
        try:
            sock = socket.create_connection((self.host, self.port), timeout=WAIT)
        except OSError as exc:
            raise RtmpError("The server could not be reached (%s)." % (exc.strerror or exc)) from exc
        self.sock = sock
        if self.stopped:
            raise RtmpError("The stream was stopped.")
        sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        if self.secure:
            try:
                self.sock = (self.context or ssl.create_default_context()).wrap_socket(sock, server_hostname=self.host)
            except OSError as exc:
                raise RtmpError("The secure connection failed (%s)." % (getattr(exc, "verify_message", "") or exc)) from exc
        first = struct.pack(">II", 0, 0) + os.urandom(1528)
        self.sock.sendall(b"\3" + first)
        answer = b""
        while len(answer) < 1537:
            got = self.sock.recv(1537 - len(answer))
            if not got:
                raise RtmpError("That address did not answer like an RTMP server.")
            answer += got
            if answer[0] != 3:
                raise RtmpError("That address did not answer like an RTMP server.")
        self.sock.sendall(answer[1:])
        rest = 1536
        while rest:
            got = self.sock.recv(rest)
            if not got:
                raise RtmpError("The server closed the connection.")
            rest -= len(got)
        self.sock.setblocking(False)
        self.needed = set()
        self._write(self._message(2, SET_CHUNK, struct.pack(">I", CHUNK)))
        call = self._call("connect", {"app": self.app, "type": "nonprivate", "flashVer": "FMLE/3.0 (compatible; Eidolarium)", "tcUrl": self.address})
        self.needed.add(call)
        self._wait(lambda got, _: True if got[0] == "_result" and got[1] == call else None)
        self._call("releaseStream", None, self.name)
        self._call("FCPublish", None, self.name)
        made = self._call("createStream", None)
        self.needed.add(made)
        self.stream = int(self._wait(lambda got, _: got[3] if got[0] == "_result" and got[1] == made and len(got) > 3 and isinstance(got[3], float) else None))
        self.needed.add(self._call("publish", None, self.name, "live", stream=self.stream))
        self._wait(lambda _, about: True if about.get("code") == "NetStream.Publish.Start" else None)
        about = {"encoder": "Eidolarium", "videocodecid": 7, "audiocodecid": 10, **self.about}
        self._write(self._message(4, DATA, pack("@setDataFrame", "onMetaData", about), stream=self.stream))
        self.connecting = False

    def send(self, data):
        """Sends FLV tags."""
        self._write(b"".join(self._message(6 if kind == VIDEO else 4, kind, body, when, self.stream) for kind, when, body in tags(data)))
        self.listen()

    def listen(self):
        """Hears what the server says, such as that it ends the stream."""
        while getattr(self.sock, "pending", lambda: 0)() or select.select([self.sock], [], [], 0)[0]:
            self._read()
        for kind, body in self._messages():
            if kind == COMMAND:
                about = next((v for v in values(body)[2:] if isinstance(v, dict)), {})
                if about.get("level") == "error":
                    raise RtmpError("The server ended the stream: %s" % (about.get("description") or about.get("code") or "no reason given"))

    def close(self):
        if self.sock and self.stream and not self.stopped:
            try:
                self._call("FCUnpublish", None, self.name)
                self._call("deleteStream", None, self.stream)
            except OSError:
                pass
        self.abort()

    def abort(self):
        self.stopped = True
        if self.sock:
            try:
                self.sock.close()
            except OSError:
                pass

    kill = abort
