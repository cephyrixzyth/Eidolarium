"""Reads network cameras over RTSP (H.264, H.265, motion JPEG) and over HTTP (motion
JPEG) with the standard library only. Pictures stay as the camera encoded them; the
page decodes them. Anything else is left to ffmpeg (stream_in.py)."""
import base64
import hashlib
import http.client
import os
import re
import socket
import ssl
import struct
import time
from urllib.parse import unquote, urljoin, urlsplit

WAIT = 10.0
LARGEST = 32 << 20
START = b"\0\0\0\1"
# A camera whose pictures cannot be entered anywhere (no key picture) goes to ffmpeg.
KEY_WAIT = 12.0
SNAPSHOT_PAUSE = 0.2


class CameraError(Exception):
    """What went wrong, for the person who typed the address."""


class Broken(CameraError):
    """The connection ended by itself."""


class NotOurs(Exception):
    """Something only ffmpeg can read."""


REFUSED = {401: "The camera wants a user name and password: rtsp://name:password@address.", 403: "The camera refused that user name and password.",
           404: "There is no stream at that address. Look up the path in the manual of the camera."}


# ── Signing in ──

def challenges(headers):
    """[(kind, {name: value})] of the WWW-Authenticate lines."""
    out = []
    for text in headers:
        for m in re.finditer(r'(Digest|Basic)\b((?:[\s,]*[\w-]+\s*=\s*(?:"[^"]*"|[^\s,"]+))*)', text, re.I):
            out.append((m[1].lower(), {k.lower(): a or b for k, a, b in re.findall(r'([\w-]+)\s*=\s*(?:"([^"]*)"|([^\s,"]+))', m[2])}))
    return out


class SignIn:
    def __init__(self, user, password):
        self.user, self.password = user, password
        self.kind, self.about, self.count = "", {}, 0

    def learn(self, headers):
        """True when a header can be made for one of these."""
        found = challenges(headers)
        for kind, about in sorted(found, key=lambda c: (c[0] != "digest", "256" not in c[1].get("algorithm", ""))):
            if kind == "basic" or about.get("algorithm", "MD5").upper() in ("MD5", "MD5-SESS", "SHA-256", "SHA-256-SESS"):
                self.kind, self.about, self.count = kind, about, 0
                return True
        return False

    def header(self, method, uri):
        if self.kind == "basic":
            return "Basic " + base64.b64encode(("%s:%s" % (self.user, self.password)).encode()).decode()
        if self.kind != "digest":
            return ""
        name = self.about.get("algorithm", "MD5").upper()
        make = hashlib.sha256 if name.startswith("SHA") else hashlib.md5
        h = lambda text: make(text.encode()).hexdigest()  # noqa: E731
        realm, nonce = self.about.get("realm", ""), self.about.get("nonce", "")
        fresh = os.urandom(8).hex()
        one = h("%s:%s:%s" % (self.user, realm, self.password))
        if name.endswith("-SESS"):
            one = h("%s:%s:%s" % (one, nonce, fresh))
        two = h("%s:%s" % (method, uri))
        parts = ['username="%s"' % re.sub(r'(["\\])', r"\\\1", self.user), 'realm="%s"' % realm, 'nonce="%s"' % nonce, 'uri="%s"' % uri]
        if "auth" in re.split(r"[\s,]+", self.about.get("qop", "")):
            self.count += 1
            count = "%08x" % self.count
            parts += ["qop=auth", "nc=" + count, 'cnonce="%s"' % fresh, 'response="%s"' % h(":".join((one, nonce, count, fresh, "auth", two)))]
        else:
            parts += ['cnonce="%s"' % fresh] if name.endswith("-SESS") else []
            parts.append('response="%s"' % h("%s:%s:%s" % (one, nonce, two)))
        if "algorithm" in self.about:
            parts.append("algorithm=" + self.about["algorithm"])
        if "opaque" in self.about:
            parts.append('opaque="%s"' % self.about["opaque"])
        return "Digest " + ", ".join(parts)


# ── What the session holds (SDP) ──

def video_track(text):
    """{"kind", "clock", "control", "sets"} of the first video in a description."""
    track, base, payload = None, "", ""
    for line in text.replace("\r", "").split("\n"):
        if line.startswith("m="):
            if track:
                break
            words = line[2:].split()
            if words and words[0] == "video" and len(words) > 3:
                payload = words[3]
                track = {"kind": "JPEG" if payload == "26" else "", "clock": 90000, "control": "", "sets": []}
        elif line.startswith("a=control:"):
            if track:
                track["control"] = line[10:].strip()
            else:
                base = line[10:].strip()
        elif track and line.startswith("a=rtpmap:"):
            number, _, about = line[9:].partition(" ")
            if number == payload:
                name = about.strip().split("/")
                track["kind"] = {"H264": "H264", "H265": "H265", "HEVC": "H265", "JPEG": "JPEG"}.get(name[0].upper(), name[0])
                track["clock"] = int(name[1]) if len(name) > 1 and name[1].isdigit() and int(name[1]) else 90000
        elif track and line.startswith("a=fmtp:" + payload):
            for m in re.finditer(r"sprop-(?:parameter-sets|vps|sps|pps)\s*=\s*([^;\s]+)", line, re.I):
                for part in m[1].split(","):
                    try:
                        track["sets"].append(base64.b64decode(part + "=" * (-len(part) % 4)))
                    except ValueError:
                        pass
    if not track:
        raise CameraError("There is no picture in that stream.")
    track["base"] = base
    return track


def control_address(base, control):
    if not control or control == "*":
        return base
    if re.match(r"rtsps?://", control, re.I):
        return control
    return base + ("" if base.endswith("/") else "/") + control


# ── Pictures out of packets ──

def plain(nal):
    return nal.replace(b"\0\0\3", b"\0\0")


def codec_name(kind, sps):
    if kind == "H264":
        return "avc1.%02X%02X%02X" % tuple(sps[1:4])
    d = plain(sps[:40])
    space, tier, profile = ("", "A", "B", "C")[d[3] >> 6], "H" if d[3] & 32 else "L", d[3] & 31
    fits = int("{:032b}".format(int.from_bytes(d[4:8], "big"))[::-1], 2)
    rules = ["%X" % b for b in d[8:14].rstrip(b"\0")]
    return ".".join(["hev1", "%s%d" % (space, profile), "%X" % fits, "%s%d" % (tier, d[14]), *rules])


class Pictures:
    """Puts the H.264 or H.265 parts of RTP packets together into whole pictures."""

    def __init__(self, kind, sets=()):
        self.kind, self.sets, self.codec = kind, {}, ""
        self.units, self.part, self.when, self.last, self.broken = [], None, None, None, False
        for nal in sets:
            if nal:
                self._keep(nal)

    def _type(self, nal):
        return nal[0] & 31 if self.kind == "H264" else nal[0] >> 1 & 63

    def _keep(self, nal):
        kind = self._type(nal)
        if kind in ((7, 8) if self.kind == "H264" else (32, 33, 34)):
            pps = (8, nal[1:2]) if self.kind == "H264" else (34, nal[2:3])
            self.sets[pps if kind == pps[0] else (kind, b"")] = nal
            if kind in (7, 33):
                self.codec = codec_name(self.kind, nal)
            return True
        return False

    def _finish(self):
        units, self.units, broken, self.broken = self.units, [], self.broken, False
        self.part = None
        if broken or not units:
            return None
        kinds = [self._type(n) for n in units]
        key = any(k == 5 if self.kind == "H264" else 16 <= k <= 21 for k in kinds)
        if not any(k <= 5 if self.kind == "H264" else k < 32 for k in kinds):
            return None  # Only settings: they go with the next picture.
        if key:
            units = [self.sets[k] for k in sorted(self.sets)] + units
        return key, START + START.join(units)

    def _add(self, nal):
        if nal and not self._keep(nal):
            self.units.append(bytes(nal))

    def packet(self, data, number, when, marker):
        """[(key picture, bytes)] that this packet completes."""
        out = []
        lost = self.last is not None and number != (self.last + 1) & 0xFFFF
        self.last = number
        if self.when is not None and when != self.when:
            done = self._finish()
            out += [done] if done else []
        self.when = when
        if lost:
            self.broken, self.part = True, None
        try:
            self._take(data)
        except (IndexError, struct.error):
            self.broken = True
        if marker:
            done = self._finish()
            out += [done] if done else []
        return out

    def _take(self, data):
        size = 1 if self.kind == "H264" else 2
        kind = self._type(data)
        if kind == (24 if size == 1 else 48):  # Several in one packet
            at = size
            while at + 2 < len(data):
                n = struct.unpack_from(">H", data, at)[0]
                self._add(data[at + 2:at + 2 + n])
                at += 2 + n
        elif kind == (28 if size == 1 else 49):  # A piece of one
            head = data[size]
            if head & 0x80:
                first = bytes([data[0] & 0xE0 | head & 31]) if size == 1 else bytes([data[0] & 0x81 | (head & 63) << 1, data[1]])
                self.part = bytearray(first)
            if self.part is None:
                self.broken = True
                return
            self.part += data[size + 1:]
            if len(self.part) > LARGEST:
                raise IndexError
            if head & 0x40:
                self._add(bytes(self.part))
                self.part = None
        elif kind <= (23 if size == 1 else 47):
            self._add(data)
        else:
            raise NotOurs


ZIGZAG = (0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
          35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63)
LUMA = (16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
        18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99)
CHROMA = (17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66) + (99,) * 38


def _huffman():
    """The standard tables of the JPEG standard (annex K.3)."""
    dc = bytes(range(12))
    ac_luma = bytes.fromhex(
        "01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a"
        "535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9ca"
        "d2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa")
    ac_chroma = bytes.fromhex(
        "0001020311040521310612415107617113223281081442 91a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a"
        "535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9ca"
        "d2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa".replace(" ", ""))
    out = b""
    for where, counts, codes in ((0x00, "00010501010101010100000000000000", dc), (0x10, "0002010303020403050504040000017d", ac_luma),
                                 (0x01, "00030101010101010101010000000000", dc), (0x11, "00020102040403040705040400010277", ac_chroma)):
        out += b"\xff\xc4" + struct.pack(">H", 19 + len(codes)) + bytes([where]) + bytes.fromhex(counts) + codes
    return out


HUFFMAN = _huffman()


def jpeg_tables(q):
    scale = 5000 // q if q < 50 else 200 - q * 2
    return b"".join(bytes(max(1, min(255, (table[i] * scale + 50) // 100)) for i in ZIGZAG) for table in (LUMA, CHROMA))


class JpegPictures:
    """JPEG over RTP (RFC 2435): the head of each picture is made again here."""

    def __init__(self):
        self.last, self.data, self.head, self.tables = None, None, b"", {}

    def packet(self, data, number, when, marker):
        lost = self.last is not None and number != (self.last + 1) & 0xFFFF
        self.last = number
        if len(data) < 8:
            return []
        offset, kind, q, width, height = int.from_bytes(data[1:4], "big"), data[4], data[5], data[6] * 8, data[7] * 8
        at, restart = 8, 0
        if kind >= 64:
            restart, at = struct.unpack_from(">H", data, at)[0] if len(data) > 11 else 0, 12
        if offset == 0:
            self.data = None
            if (kind & 63) > 1 or not width or not height:
                raise NotOurs
            if q >= 128:
                if len(data) < at + 4:
                    return []
                wide, size = data[at + 1], struct.unpack_from(">H", data, at + 2)[0]
                if size:
                    if wide or len(data) < at + 4 + size:
                        raise NotOurs
                    self.tables[q] = data[at + 4:at + 4 + size]
                at += 4 + size
                tables = self.tables.get(q)
            else:
                tables = jpeg_tables(max(1, min(99, q)))
            if not tables or len(tables) not in (64, 128):
                return []
            self.head = self._head(kind & 63, width, height, restart, tables)
            self.data = bytearray()
        elif lost or self.data is None or offset != len(self.data):
            self.data = None
            return []
        self.data += data[at:]
        if len(self.data) > LARGEST:
            self.data = None
        if not marker or self.data is None:
            return []
        scan, self.data = bytes(self.data), None
        return [(True, self.head + scan + (b"" if scan.endswith(b"\xff\xd9") else b"\xff\xd9"))]

    @staticmethod
    def _head(kind, width, height, restart, tables):
        out = b"\xff\xd8"
        for i in range(len(tables) // 64):
            out += b"\xff\xdb\0\x43" + bytes([i]) + tables[i * 64:i * 64 + 64]
        chroma = 1 if len(tables) == 128 else 0
        out += b"\xff\xc0\0\x11\x08" + struct.pack(">HH", height, width) + bytes([3, 1, 0x22 if kind else 0x21, 0, 2, 0x11, chroma, 3, 0x11, chroma])
        out += HUFFMAN
        if restart:
            out += b"\xff\xdd\0\4" + struct.pack(">H", restart)
        return out + b"\xff\xda\0\x0c\3\1\0\2\x11\3\x11\0\x3f\0"


# ── The connection ──

class Camera:
    """One address, read until it ends. kill() from any thread ends it."""

    def __init__(self, address, can=("JPEG", "H264", "H265")):
        self.address, self.can = address, can
        parts = urlsplit(address)
        self.secure = parts.scheme.lower() in ("rtsps", "https")
        self.rtsp = parts.scheme.lower().startswith("rtsp")
        self.host = parts.hostname
        self.port = parts.port or {"rtsp": 554, "rtsps": 322, "http": 80, "https": 443}[parts.scheme.lower()]
        place = parts.netloc.rpartition("@")[2]
        self.url = "%s://%s%s%s" % (parts.scheme, place, parts.path or ("/" if not self.rtsp else ""), "?" + parts.query if parts.query else "")
        self.signed = SignIn(unquote(parts.username or ""), unquote(parts.password or "")) if parts.username is not None else None
        self.sock = self.file = None
        self.over = False
        self.number, self.session, self.server_can = 0, "", ""

    def poll(self):
        return 0 if self.over else None

    def kill(self):
        self.over = True
        if self.sock:
            try:
                self.sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def close(self):
        self.over = True
        for thing in (self.file, self.sock):
            if thing:
                try:
                    thing.close()
                except OSError:
                    pass

    def _dial(self):
        try:
            sock = socket.create_connection((self.host, self.port), timeout=WAIT)
        except ConnectionRefusedError as exc:
            raise CameraError("Nothing answers at that address and port.") from exc
        except socket.gaierror as exc:
            raise CameraError("There is no device with that name on the network.") from exc
        except OSError as exc:
            raise CameraError("The camera or stream does not answer.") from exc
        if self.secure:
            # Cameras sign their own certificates, so there is nobody to check them with.
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            context.check_hostname, context.verify_mode = False, ssl.CERT_NONE
            sock = context.wrap_socket(sock, server_hostname=self.host)
        self.sock = sock
        if self.over:
            raise CameraError("")

    def pictures(self):
        """(kind, codec, key picture, bytes) for each picture."""
        try:
            yield from self._rtsp() if self.rtsp else self._http()
        except (OSError, http.client.HTTPException) as exc:
            raise Broken("The camera or stream does not answer." if isinstance(exc, TimeoutError) else "The connection to the camera broke off.") from exc
        finally:
            self.close()

    # RTSP
    def _answer(self):
        """(status, headers, body) of the next answer, passing over pictures that arrive before it."""
        while True:
            first = self.file.read(1)
            if not first:
                raise ConnectionError
            if first == b"$":
                self._packet()
                continue
            line = first + self.file.readline(4096)
            if line.strip():
                break
        return self._rest(line)

    def _rest(self, line):
        headers = []
        while True:
            text = self.file.readline(8192)
            if not text.strip():
                break
            name, _, value = text.decode("utf-8", "replace").partition(":")
            headers.append((name.strip().lower(), value.strip()))
            if len(headers) > 200:
                raise NotOurs
        size = next((int(v) for k, v in headers if k == "content-length" and v.isdigit()), 0)
        if size > 1 << 20:
            raise NotOurs
        body = self.file.read(size) if size else b""
        m = re.match(rb"RTSP/\d\.\d (\d{3})", line)
        return int(m[1]) if m else 0, headers, body.decode("utf-8", "replace")

    def _packet(self):
        head = self.file.read(3)
        if len(head) < 3:
            raise ConnectionError
        size = int.from_bytes(head[1:], "big")
        data = self.file.read(size)
        if len(data) < size:
            raise ConnectionError
        return head[0], data

    def _send(self, method, uri, *headers):
        self.number += 1
        lines = ["%s %s RTSP/1.0" % (method, uri), "CSeq: %d" % self.number, "User-Agent: Eidolarium", *headers]
        if self.session:
            lines.append("Session: " + self.session)
        signed = self.signed and self.signed.header(method, uri)
        if signed:
            lines.append("Authorization: " + signed)
        self.sock.sendall(("\r\n".join(lines) + "\r\n\r\n").encode())

    def _ask(self, method, uri, *headers):
        for turn in range(3):
            self._send(method, uri, *headers)
            status, got, body = self._answer()
            if status == 401 and self.signed and turn < 2 and (turn == 0 or self._stale(got)) and self.signed.learn([v for k, v in got if k == "www-authenticate"]):
                continue
            break
        if status in (301, 302, 303, 305, 307, 308):
            return status, dict(got), body
        if status != 200:
            if status == 401 and self.signed:
                status = 403
            if status in REFUSED:
                raise CameraError(REFUSED[status])
            raise NotOurs
        return status, dict(got), body

    @staticmethod
    def _stale(headers):
        return any("stale" in v.lower() and "true" in v.lower() for k, v in headers if k == "www-authenticate")

    def _open_rtsp(self):
        self._dial()
        self.file = self.sock.makefile("rb", 1 << 18)

    def _rtsp(self):
        self._open_rtsp()
        for _ in range(4):
            self._send("OPTIONS", self.url)
            status, got, _ = self._answer()
            self.server_can = dict(got).get("public", "") if status == 200 else ""
            status, got, body = self._ask("DESCRIBE", self.url, "Accept: application/sdp")
            if status == 200:
                break
            there = urlsplit(urljoin(self.url, got.get("location", "")))
            if there.scheme.lower() not in ("rtsp", "rtsps") or not there.hostname:
                raise NotOurs
            self.url = "%s://%s%s%s" % (there.scheme, there.netloc.rpartition("@")[2], there.path, "?" + there.query if there.query else "")
            self.host, self.port, self.secure = there.hostname, there.port or (322 if there.scheme.lower() == "rtsps" else 554), there.scheme.lower() == "rtsps"
            self.file.close()
            self.sock.close()
            self._open_rtsp()
        else:
            raise NotOurs
        track = video_track(body)
        kind = track["kind"]
        if kind not in self.can:
            raise NotOurs
        base = got.get("content-base") or got.get("content-location") or self.url
        base = urljoin(self.url + "/", base) if not re.match(r"rtsps?://", base, re.I) else base
        whole = control_address(base, track["base"])
        _, got, _ = self._ask("SETUP", control_address(base, track["control"]), "Transport: RTP/AVP/TCP;unicast;interleaved=0-1")
        m = re.search(r"interleaved\s*=\s*(\d+)", got.get("transport", ""))
        channel = int(m[1]) if m else 0
        name, _, more = got.get("session", "").partition(";")
        self.session = name.strip()
        m = re.search(r"timeout\s*=\s*(\d+)", more)
        pause = max(5, int(m[1]) if m else 60) / 2
        self._send("PLAY", whole, "Range: npt=0.000-")
        pictures = JpegPictures() if kind == "JPEG" else Pictures(kind, track["sets"])
        began = beat = time.monotonic()
        keyed = False
        while not self.over:
            now = time.monotonic()
            if now - beat > pause:
                beat = now
                self._send("GET_PARAMETER" if "GET_PARAMETER" in self.server_can.upper() else "OPTIONS", whole)
            if not keyed and now - began > KEY_WAIT:
                raise NotOurs
            first = self.file.read(1)
            if not first:
                raise ConnectionError
            if first != b"$":
                if first.strip():
                    status, _, _ = self._rest(first + self.file.readline(4096))
                    if status >= 400 and not keyed:
                        raise NotOurs
                continue
            where, data = self._packet()
            if where != channel or len(data) < 12 or data[0] >> 6 != 2:
                continue
            at = 12 + 4 * (data[0] & 15)
            if data[0] & 16 and len(data) >= at + 4:
                at += 4 + 4 * struct.unpack_from(">H", data, at + 2)[0]
            end = len(data) - (data[-1] if data[0] & 32 else 0)
            if end <= at:
                continue
            number, when = struct.unpack_from(">HI", data, 2)
            for key, picture in pictures.packet(data[at:end], number, when, data[1] & 128):
                keyed = keyed or key
                if keyed and (kind == "JPEG" or pictures.codec):
                    yield kind, "" if kind == "JPEG" else pictures.codec, key, picture

    # Motion JPEG over HTTP
    def _get(self):
        """The answer to a request for the address, after signing in and following it elsewhere."""
        for _ in range(6):
            parts = urlsplit(self.url)
            self._dial()
            link = http.client.HTTPConnection(self.host, self.port, timeout=WAIT)
            link.sock = self.sock
            path = (parts.path or "/") + ("?" + parts.query if parts.query else "")
            headers = {"User-Agent": "Eidolarium", "Accept": "*/*", "Connection": "close"}
            signed = self.signed and self.signed.header("GET", path)
            if signed:
                headers["Authorization"] = signed
            link.putrequest("GET", path, skip_host=True, skip_accept_encoding=True)
            link.putheader("Host", parts.netloc)
            for name, value in headers.items():
                link.putheader(name, value)
            link.endheaders()
            answer = self.file = link.getresponse()
            if answer.status == 200:
                return answer
            if answer.status == 401 and self.signed and not signed and self.signed.learn(answer.headers.get_all("WWW-Authenticate") or []):
                self._hang_up()
                continue
            if answer.status in (301, 302, 303, 307, 308) and answer.headers.get("Location"):
                there = urlsplit(urljoin(self.url, answer.headers["Location"]))
                if there.scheme.lower() not in ("http", "https") or not there.hostname:
                    raise NotOurs
                if (there.hostname, there.port) != (parts.hostname, parts.port):
                    self.signed = None  # The password is for the first address alone.
                self.url = "%s://%s%s%s" % (there.scheme, there.netloc.rpartition("@")[2], there.path or "/", "?" + there.query if there.query else "")
                self.host, self.secure = there.hostname, there.scheme.lower() == "https"
                self.port = there.port or (443 if self.secure else 80)
                self._hang_up()
                continue
            status = 403 if answer.status == 401 and self.signed else answer.status
            if status in REFUSED:
                raise CameraError(REFUSED[status].replace("rtsp://", "http://"))
            raise NotOurs
        raise NotOurs

    def _hang_up(self):
        self.file.close()
        self.sock.close()

    def _http(self):
        if "JPEG" not in self.can:
            raise NotOurs
        while not self.over:
            answer = self._get()
            kind = answer.headers.get_content_type()
            if kind == "multipart/x-mixed-replace":
                for picture in parts_of(answer, answer.headers.get_param("boundary") or ""):
                    if self.over:
                        return
                    yield "JPEG", "", True, picture
                raise ConnectionError
            if kind not in ("image/jpeg", "image/jpg"):
                raise NotOurs
            picture = answer.read(LARGEST)  # One picture at a time: ask again and again.
            if not picture.startswith(b"\xff\xd8"):
                raise NotOurs
            yield "JPEG", "", True, picture
            self._hang_up()
            time.sleep(SNAPSHOT_PAUSE)


def parts_of(pipe, boundary):
    """The JPEG pictures of a multipart answer, with or without their lengths."""
    mark = b"--" + str(boundary).strip('"').lstrip("-").encode("latin-1", "replace")
    while True:
        line = pipe.readline(8192)
        if not line:
            return
        if not line.strip().lstrip(b"-").startswith(mark.lstrip(b"-")) and boundary:
            continue
        size, head = 0, False
        while True:
            line = pipe.readline(8192)
            if not line:
                return
            if not line.strip():
                if head:
                    break
                continue
            head = True
            m = re.match(rb"content-length\s*:\s*(\d+)", line, re.I)
            size = int(m[1]) if m else size
        if size > LARGEST:
            raise NotOurs
        if size:
            data = pipe.read(size)
            if len(data) < size:
                return
        else:
            data = bytearray()
            while True:
                line = pipe.readline(65536)
                if not line:
                    return
                data += line
                # The picture ends where the mark of the next begins; that line is needed again.
                at = data.find(b"\xff\xd9\r\n" + b"--", max(0, len(data) - len(line) - 8))
                if at < 0:
                    at = data.find(b"\xff\xd9--", max(0, len(data) - len(line) - 8))
                if at >= 0:
                    data = data[:at + 2]
                    if data.startswith(b"\xff\xd8"):
                        yield bytes(data)
                    data = bytearray()
                    while True:
                        line = pipe.readline(8192)
                        if not line:
                            return
                        if not line.strip():
                            break
                elif len(data) > LARGEST:
                    raise NotOurs
        if data.startswith(b"\xff\xd8"):
            yield bytes(data)
