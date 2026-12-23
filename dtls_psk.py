"""A small DTLS 1.2 client for one cipher, TLS_PSK_WITH_AES_128_GCM_SHA256 (RFC 5487,
RFC 6347). Python's ssl module has no DTLS, and Philips Hue's entertainment stream
accepts nothing else. Standard library only."""
import hashlib
import hmac
import os
import socket
import struct
import time

VERSION = b"\xfe\xfd"
CIPHER = 0x00A8
CHANGE_CIPHER, ALERT, HANDSHAKE, DATA = 20, 21, 22, 23
HELLO, SERVER_HELLO, VERIFY, SERVER_KEY, SERVER_DONE, CLIENT_KEY, FINISHED = 1, 2, 3, 12, 14, 16, 20


class DtlsError(OSError):
    pass


# -- AES-128 in GCM (FIPS 197, SP 800-38D) -------------------------------------

def _tables():
    box, p, q = [0] * 256, 1, 1
    while True:
        p ^= (p << 1 & 255) ^ (0x1B if p & 128 else 0)
        q ^= q << 1
        q ^= q << 2
        q = (q ^ q << 4) & 255
        if q & 128:
            q ^= 9
        turn = lambda n: (q << n | q >> (8 - n)) & 255
        box[p] = q ^ turn(1) ^ turn(2) ^ turn(3) ^ turn(4) ^ 0x63
        if p == 1:
            break
    box[0] = 0x63
    rows = [[], [], [], []]
    for s in box:
        d = (s << 1 & 255) ^ (0x1B if s & 128 else 0)
        word = d << 24 | s << 16 | s << 8 | (d ^ s)
        for k in range(4):
            rows[k].append((word >> 8 * k | word << (32 - 8 * k)) & 0xFFFFFFFF)
    return box, rows


SBOX, (T0, T1, T2, T3) = _tables()


class AesGcm:
    def __init__(self, key):
        words = list(struct.unpack(">4I", key))
        rcon = 1
        for i in range(4, 44):
            t = words[i - 1]
            if i % 4 == 0:
                t = SBOX[t >> 16 & 255] << 24 | SBOX[t >> 8 & 255] << 16 | SBOX[t & 255] << 8 | SBOX[t >> 24]
                t ^= rcon << 24
                rcon = (rcon << 1) ^ (0x11B if rcon & 128 else 0)
            words.append(words[i - 4] ^ t)
        self.words = words
        # What each byte of a block contributes when multiplied by the hash key.
        power = int.from_bytes(self.block(bytes(16)), "big")
        bits = []
        for _ in range(128):
            bits.append(power)
            power = power >> 1 ^ (0xE1 << 120 if power & 1 else 0)
        self.table = []
        for place in range(16):
            row = [0] * 256
            for bit in range(8):
                step = 128 >> bit
                for v in range(0, 256, step * 2):
                    for k in range(step):
                        row[v + step + k] ^= bits[place * 8 + bit]
            self.table.append(row)

    def block(self, data):
        w = self.words
        a, b, c, d = (x ^ k for x, k in zip(struct.unpack(">4I", data), w))
        for r in range(4, 40, 4):
            a, b, c, d = (
                T0[a >> 24] ^ T1[b >> 16 & 255] ^ T2[c >> 8 & 255] ^ T3[d & 255] ^ w[r],
                T0[b >> 24] ^ T1[c >> 16 & 255] ^ T2[d >> 8 & 255] ^ T3[a & 255] ^ w[r + 1],
                T0[c >> 24] ^ T1[d >> 16 & 255] ^ T2[a >> 8 & 255] ^ T3[b & 255] ^ w[r + 2],
                T0[d >> 24] ^ T1[a >> 16 & 255] ^ T2[b >> 8 & 255] ^ T3[c & 255] ^ w[r + 3])
        last = lambda p, q, s, t, k: (SBOX[p >> 24] << 24 | SBOX[q >> 16 & 255] << 16 | SBOX[s >> 8 & 255] << 8 | SBOX[t & 255]) ^ k
        return struct.pack(">4I", last(a, b, c, d, w[40]), last(b, c, d, a, w[41]), last(c, d, a, b, w[42]), last(d, a, b, c, w[43]))

    def _tag(self, nonce, sealed, extra):
        pad = lambda data: data + bytes(-len(data) % 16)
        text = pad(extra) + pad(sealed) + struct.pack(">QQ", len(extra) * 8, len(sealed) * 8)
        y = 0
        for i in range(0, len(text), 16):
            y ^= int.from_bytes(text[i:i + 16], "big")
            z = 0
            for row, v in zip(self.table, y.to_bytes(16, "big")):
                z ^= row[v]
            y = z
        return (y ^ int.from_bytes(self.block(nonce + b"\0\0\0\1"), "big")).to_bytes(16, "big")

    def _mix(self, nonce, data):
        stream = b"".join(self.block(nonce + struct.pack(">I", i + 2)) for i in range((len(data) + 15) // 16))
        n = len(data)
        return (int.from_bytes(data, "big") ^ int.from_bytes(stream[:n], "big")).to_bytes(n, "big")

    def seal(self, nonce, data, extra):
        sealed = self._mix(nonce, data)
        return sealed + self._tag(nonce, sealed, extra)

    def open(self, nonce, data, extra):
        """The text, or None when it was changed on the way."""
        if len(data) < 16:
            return None
        sealed, tag = data[:-16], data[-16:]
        return self._mix(nonce, sealed) if hmac.compare_digest(tag, self._tag(nonce, sealed, extra)) else None


def prf(secret, label, seed, size):
    seed = label + seed
    out, a = b"", seed
    while len(out) < size:
        a = hmac.new(secret, a, hashlib.sha256).digest()
        out += hmac.new(secret, a + seed, hashlib.sha256).digest()
    return out[:size]


# -- The connection ------------------------------------------------------------

class DtlsClient:
    """Connects, then send() passes data on. Raises DtlsError or another OSError."""

    def __init__(self, host, port, identity, key, timeout=6.0):
        self.sock = socket.socket(socket.getaddrinfo(host, port, type=socket.SOCK_DGRAM)[0][0], socket.SOCK_DGRAM)
        self.epoch, self.sequence = 0, 0
        self.seal_with = self.open_with = None
        self.message, self.log = 0, b""
        self.parts, self.next_message = {}, 0
        try:
            self.sock.connect((host, port))
            self._handshake(identity, key, time.monotonic() + timeout)
        except BaseException:
            self.sock.close()
            raise

    def _record(self, kind, body):
        place = struct.pack(">HHI", self.epoch, self.sequence >> 32, self.sequence & 0xFFFFFFFF)
        self.sequence += 1
        if self.epoch:
            cipher, salt = self.seal_with
            body = place + cipher.seal(salt + place, body, place + bytes((kind,)) + VERSION + struct.pack(">H", len(body)))
        return bytes((kind,)) + VERSION + place + struct.pack(">H", len(body)) + body

    def _say(self, kind, body):
        """A handshake message, whole, as the running hash wants it too."""
        size = len(body).to_bytes(3, "big")
        text = bytes((kind,)) + size + struct.pack(">H", self.message) + b"\0\0\0" + size + body
        self.message += 1
        self.log += text
        return HANDSHAKE, text

    def _receive(self, wait):
        """Records from one datagram as (kind, body)."""
        self.sock.settimeout(max(0.01, wait))
        try:
            data = self.sock.recv(65535)
        except socket.timeout:
            return []
        out, i = [], 0
        while i + 13 <= len(data):
            kind, place, size = data[i], data[i + 3:i + 11], struct.unpack(">H", data[i + 11:i + 13])[0]
            body = data[i + 13:i + 13 + size]
            i += 13 + size
            if place[:2] == b"\0\1":
                if not self.open_with or len(body) < 24:
                    continue
                cipher, salt = self.open_with
                body = cipher.open(salt + body[:8], body[8:], place + bytes((kind,)) + VERSION + struct.pack(">H", len(body) - 24))
                if body is None:
                    continue
            if kind == ALERT and len(body) >= 2:
                if body[0] == 2 or body[1] == 0:
                    raise DtlsError("it closed the secure connection (code %d)" % body[1])
                continue
            out.append((kind, body))
        return out

    def _messages(self, wait):
        """Whole handshake messages, in order, as (kind, body)."""
        for kind, body in self._receive(wait):
            while kind == HANDSHAKE and len(body) >= 12:
                what, size, number = body[0], int.from_bytes(body[1:4], "big"), struct.unpack(">H", body[4:6])[0]
                at, length = int.from_bytes(body[6:9], "big"), int.from_bytes(body[9:12], "big")
                piece, body = body[12:12 + length], body[12 + length:]
                if number < self.next_message or size > 1 << 16 or at + length > size or len(piece) != length:
                    continue
                self.parts.setdefault(number, (what, size, {}))[2][at] = piece
        while self.next_message in self.parts:
            what, size, pieces = self.parts[self.next_message]
            whole = b""
            for at in sorted(pieces):
                if at > len(whole):
                    break
                whole = whole[:at] + pieces[at] if at + len(pieces[at]) > len(whole) else whole
            if len(whole) < size:
                return
            del self.parts[self.next_message]
            head = bytes((what,)) + size.to_bytes(3, "big") + struct.pack(">H", self.next_message) + b"\0\0\0" + size.to_bytes(3, "big")
            self.next_message += 1
            yield what, whole, head + whole

    def _exchange(self, flight, wanted, deadline):
        """Sends a flight, again each time nothing comes back, until `wanted` arrives."""
        got, pause = {}, 0.5
        while True:
            # A repeated flight needs new record numbers, not new messages.
            for epoch, kind, body in flight:
                if epoch != self.epoch:
                    self.epoch, self.sequence = epoch, self.kept.get(epoch, 0)
                self.sock.send(self._record(kind, body))
                self.kept[epoch] = self.sequence
            until = min(deadline, time.monotonic() + pause)
            pause *= 2
            while time.monotonic() < until:
                for what, body, text in self._messages(until - time.monotonic()):
                    got[what] = body
                    if what not in (VERIFY, FINISHED):
                        self.log += text
                    if what in wanted:
                        return got
            if time.monotonic() >= deadline:
                raise DtlsError("it did not answer the secure greeting")

    def _handshake(self, identity, key, deadline):
        self.kept = {}
        ours = os.urandom(32)

        def hello(cookie):
            # The second suite says that this client never renegotiates.
            return VERSION + ours + b"\0" + bytes((len(cookie),)) + cookie + struct.pack(">HHH", 4, CIPHER, 0x00FF) + b"\1\0"

        first = self._say(HELLO, hello(b""))
        got = self._exchange([(0, *first)], (VERIFY, SERVER_DONE), deadline)
        if VERIFY in got:
            # The question and the first hello are left out of the running hash.
            self.log = b""
            body = got[VERIFY]
            if len(body) < 3 or len(body) < 3 + body[2]:
                raise DtlsError("its secure greeting makes no sense")
            got = self._exchange([(0, *self._say(HELLO, hello(body[3:3 + body[2]])))], (SERVER_DONE,), deadline)
        answer = got.get(SERVER_HELLO, b"")
        if len(answer) < 38 or len(answer) < 38 + answer[34] or struct.unpack(">H", answer[35 + answer[34]:37 + answer[34]])[0] != CIPHER:
            raise DtlsError("it chose another kind of encryption")
        theirs = answer[2:34]
        client_key = self._say(CLIENT_KEY, struct.pack(">H", len(identity)) + identity)
        size = struct.pack(">H", len(key))
        master = prf(size + bytes(len(key)) + size + key, b"master secret", ours + theirs, 48)
        block = prf(master, b"key expansion", theirs + ours, 40)
        self.seal_with = AesGcm(block[:16]), block[32:36]
        self.open_with = AesGcm(block[16:32]), block[36:40]
        finished = self._say(FINISHED, prf(master, b"client finished", hashlib.sha256(self.log).digest(), 12))
        got = self._exchange([(0, *client_key), (0, CHANGE_CIPHER, b"\1"), (1, *finished)], (FINISHED,), deadline)
        if not hmac.compare_digest(got[FINISHED], prf(master, b"server finished", hashlib.sha256(self.log).digest(), 12)):
            raise DtlsError("the key does not match")
        self.log = b""

    def send(self, data):
        self.sock.send(self._record(DATA, data))

    def check(self):
        """Raises when the other side has closed the connection."""
        while self._receive(0):
            pass

    def close(self):
        try:
            self.sock.send(self._record(ALERT, b"\1\0"))
        except OSError:
            pass
        self.sock.close()
