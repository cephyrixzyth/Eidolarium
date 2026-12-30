"""Our own camera reader against small cameras made here: RTSP with a password, H.264, H.265
and JPEG packets, and motion JPEG over HTTP."""
import base64
import hashlib
import http.server
import re
import socket
import struct
import threading
import time
import unittest

import camera_in
from camera_in import START, Camera, CameraError, JpegPictures, NotOurs, Pictures, video_track
from stream_in import StreamInput

SPS = bytes.fromhex("6764001facd9405005bb011000000300100000030320f1831960")
PPS = bytes.fromhex("68ebecb22c")
SPS5 = bytes.fromhex("42010101600000030090000003000003005da00280802d1659")
SDP = """v=0
o=- 0 0 IN IP4 127.0.0.1
s=Camera
a=control:*
m=audio 0 RTP/AVP 8
a=control:track9
m=video 0 RTP/AVP 96
a=rtpmap:96 H264/90000
a=fmtp:96 packetization-mode=1;sprop-parameter-sets=%s,%s
a=control:track1
m=video 0 RTP/AVP 97
a=rtpmap:97 H265/90000
a=control:track2
""" % (base64.b64encode(SPS).decode(), base64.b64encode(PPS).decode().rstrip("="))


def md5(text):
    return hashlib.md5(text.encode()).hexdigest()


def rtp(number, when, data, marker=False, extra=False):
    """With a contributing source, an extension and padding when `extra`."""
    head = struct.pack(">BBHII", 0x80 | (0x31 if extra else 0), 96 | (0x80 if marker else 0), number & 0xFFFF, when, 7)
    if extra:
        return head + b"srcs" + struct.pack(">HH", 1, 1) + b"more" + data + b"\0\0\3"
    return head + data


class Rtsp:
    """A camera with a password that sends the packets it is given."""

    def __init__(self, test, packets, path="/stream1", sdp=SDP):
        self.packets, self.path, self.sdp = packets, path, sdp
        self.asked, self.wrong = [], 0
        self.socket = socket.create_server(("127.0.0.1", 0))
        self.port = self.socket.getsockname()[1]
        test.addCleanup(self.socket.close)
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        while True:
            try:
                link, _ = self.socket.accept()
            except OSError:
                return
            with link:
                try:
                    self.serve(link)
                except OSError:
                    pass

    def serve(self, link):
        pipe = link.makefile("rb")
        while True:
            lines = []
            while True:
                line = pipe.readline()
                if not line:
                    return
                if not line.strip():
                    break
                lines.append(line.decode().strip())
            method, uri, _ = lines[0].split()
            headers = {k.lower(): v for k, v in (x.split(": ", 1) for x in lines[1:])}
            self.asked.append((method, uri, headers))
            status, more, body = "200 OK", [], ""
            if method == "DESCRIBE":
                given = dict(re.findall(r'(\w+)="([^"]*)"', headers.get("authorization", "")))
                good = md5("%s:abc:%s" % (md5("me:cam:p@ss"), md5("DESCRIBE:" + uri)))
                if given.get("response") != good:
                    self.wrong += 1
                    status, more = "401 Unauthorized", ['WWW-Authenticate: Digest realm="cam", nonce="abc"', 'WWW-Authenticate: Basic realm="cam"']
                elif not uri.endswith(self.path):
                    status = "404 Not Found"
                else:
                    more, body = ["Content-Base: %s/" % uri], self.sdp.replace("\n", "\r\n")
            elif method == "SETUP":
                more = ["Transport: RTP/AVP/TCP;unicast;interleaved=2-3", "Session: 12345;timeout=10"]
            elif method == "OPTIONS":
                more = ["Public: OPTIONS, DESCRIBE, SETUP, PLAY, GET_PARAMETER"]
            out = "\r\n".join(["RTSP/1.0 " + status, "CSeq: " + headers["cseq"], "Content-Length: %d" % len(body), *more]) + "\r\n\r\n" + body
            link.sendall(out.encode())
            if method == "PLAY":
                for packet in self.packets:
                    link.sendall(b"$\3\0\2??" + b"$\2" + struct.pack(">H", len(packet)) + packet)

    def address(self, who="me:p%40ss@", path=None):
        return "rtsp://%s127.0.0.1:%d%s" % (who, self.port, path or self.path)


def pieces(nal, size=1, step=700):
    """A picture part cut up (FU-A, or FU for H.265)."""
    kind = nal[0] & 31 if size == 1 else nal[0] >> 1 & 63
    head = bytes([nal[0] & 0xE0 | 28]) if size == 1 else bytes([nal[0] & 0x81 | 49 << 1, nal[1]])
    data = nal[size:]
    return [head + bytes([(0x80 if at == 0 else 0) | (0x40 if at + step >= len(data) else 0) | kind]) + data[at:at + step] for at in range(0, len(data), step)]


KEY = b"\x65" + bytes(range(256)) * 9
NEXT = b"\x41" + b"n" * 300
H264 = [*[rtp(65534 + i, 1000, p, i == 3, extra=i == 1) for i, p in enumerate(pieces(KEY))], rtp(65538, 4000, NEXT, True)]


class Rtsp264(unittest.TestCase):
    def read(self, address, most=2, **options):
        camera, out = Camera(address, **options), []
        for picture in camera.pictures():
            out.append(picture)
            if len(out) == most:
                camera.kill()
                break
        return out

    def test_pictures_with_a_password(self):
        self.assertEqual(len(pieces(KEY)), 4)
        camera = Rtsp(self, H264)
        got = self.read(camera.address())
        self.assertEqual(got[0], ("H264", "avc1.64001F", True, START + SPS + START + PPS + START + KEY))
        self.assertEqual(got[1], ("H264", "avc1.64001F", False, START + NEXT))
        asked = {method: (uri, headers) for method, uri, headers in camera.asked}
        base = "rtsp://127.0.0.1:%d/stream1" % camera.port
        self.assertEqual(asked["SETUP"][0], base + "/track1")
        self.assertEqual(asked["PLAY"][1]["session"], "12345")
        self.assertFalse([uri for _, uri, _ in camera.asked if "ss@" in uri])
        self.assertEqual(camera.wrong, 1)

    def test_what_goes_wrong(self):
        camera = Rtsp(self, H264)
        for address, why in ((camera.address(""), "wants a user name"), (camera.address("me:no@"), "refused"), (camera.address(path="/other"), "no stream at that")):
            with self.assertRaises(CameraError) as caught:
                self.read(address)
            self.assertIn(why, str(caught.exception))
        self.assertRaises(NotOurs, self.read, camera.address(), can=("JPEG",))
        with socket.create_server(("127.0.0.1", 0)) as s:
            port = s.getsockname()[1]
        with self.assertRaises(CameraError) as caught:
            self.read("rtsp://127.0.0.1:%d/a" % port)
        self.assertIn("Nothing answers", str(caught.exception))

    def test_a_page_gets_everything_since_the_key_picture(self):
        s = StreamInput(Rtsp(self, H264).address(), finder=lambda: None, idle=1.0)
        self.addCleanup(s.close)
        end, got = time.monotonic() + 5, None
        while time.monotonic() < end and (got is None or got[0] < 2):
            got = s.latest(after=0, wait=0.25, coded=("JPEG", "H264"))
        number, kind, codec, data = got
        self.assertEqual((number, kind, codec), (2, "H264", "avc1.64001F"))
        size = struct.unpack_from(">IBI", data)
        self.assertEqual(size[:2], (1, 1))
        self.assertEqual(struct.unpack_from(">IBI", data, 9 + size[2])[:2], (2, 0))
        self.assertEqual(len(s.latest(after=1, coded=("H264", "JPEG"))[3]), 9 + 4 + len(NEXT))
        self.assertIsNone(s.latest(after=2, coded=("H264", "JPEG")))
        self.assertIsNotNone(s.latest(after=900, coded=("H264", "JPEG")), "a page from before a restart")
        # A page that cannot decode H.264 needs ffmpeg, which is not here.
        end = time.monotonic() + 5
        while time.monotonic() < end and not s.error:
            self.assertIsNone(s.latest(after=0, wait=0.1, coded=("JPEG",)))
        self.assertIn("needs ffmpeg", s.error)


class Packets(unittest.TestCase):
    def test_lost_packets_spoil_one_picture_only(self):
        p = Pictures("H264", [SPS, PPS])
        cut = pieces(KEY)
        got = [x for i, part in enumerate(cut) if i != 1 for x in p.packet(part, i, 1, i == 3)]
        self.assertEqual(got, [])
        got = [x for i, part in enumerate(cut) for x in p.packet(part, 4 + i, 2, i == 3)]
        self.assertEqual([k for k, _ in got], [True])

    def test_settings_inside_the_stream_and_no_marker(self):
        p = Pictures("H264")
        both = b"\x18" + b"".join(struct.pack(">H", len(n)) + n for n in (SPS, PPS, KEY[:50]))
        self.assertEqual(p.packet(both, 1, 10, False), [])
        self.assertEqual(p.packet(NEXT, 2, 20, False), [(True, START + SPS + START + PPS + START + KEY[:50])])
        self.assertEqual(p.packet(NEXT, 3, 30, False), [(False, START + NEXT)])

    def test_h265(self):
        p = Pictures("H265", [b"\x40\1vps", SPS5, b"\x44\1\xc1pps"])
        self.assertEqual(p.codec, "hev1.1.6.L93.90")
        key = b"\x26\1" + bytes(range(256)) * 8
        got = [x for i, part in enumerate(pieces(key, 2)) for x in p.packet(part, i, 1, i == len(pieces(key, 2)) - 1)]
        self.assertEqual(got, [(True, START + b"\x40\1vps" + START + SPS5 + START + b"\x44\1\xc1pps" + START + key)])

    def test_jpeg(self):
        p = JpegPictures()
        scan = bytes(range(200)) * 10
        head = lambda at, q=60: b"\0" + at.to_bytes(3, "big") + bytes([1, q, 320 // 8, 176 // 8])  # noqa: E731
        self.assertEqual(p.packet(head(0) + scan[:1200], 1, 1, False), [])
        (key, picture), = p.packet(head(1200) + scan[1200:], 2, 1, True)
        self.assertTrue(key and picture.startswith(b"\xff\xd8\xff\xdb") and picture.endswith(scan + b"\xff\xd9"))
        self.assertIn(b"\xff\xc0\0\x11\x08" + struct.pack(">HH", 176, 320), picture)
        # Quality 60 of the usual tables: the first number is 16 * 80 / 100, rounded.
        self.assertEqual(picture[7], 13)
        # Its own tables, sent with the picture, and used again when they are left out.
        tables = bytes([9]) * 128
        got = p.packet(head(0, 200) + b"\0\0\0\x80" + tables + scan, 3, 2, True)
        self.assertIn(b"\xff\xdb\0\x43\1" + tables[:64], got[0][1])
        self.assertEqual(p.packet(head(0, 200) + b"\0\0\0\0" + scan, 4, 3, True), got)
        # A lost middle.
        p.packet(head(0) + scan[:500], 5, 4, False)
        self.assertEqual(p.packet(head(900) + scan[900:], 7, 4, True), [])

    def test_descriptions(self):
        track = video_track(SDP)
        self.assertEqual((track["kind"], track["control"], track["sets"]), ("H264", "track1", [SPS, PPS]))
        self.assertEqual(video_track("m=video 0 RTP/AVP 26\n")["kind"], "JPEG")
        self.assertRaises(CameraError, video_track, "m=audio 0 RTP/AVP 0\n")

    def test_signing_in(self):
        s = camera_in.SignIn("Mufasa", "Circle of Life")
        # The examples of RFC 7616.
        base = 'realm="http-auth@example.org", qop="auth, auth-int", nonce="7ypf/xlj9XXwfDPEoM4URrv/xwf94BcCAzFZH4GiTo0v", opaque="FQhe/qaU925kfnzjCev0ciny7QMkPqMAFRtzCUYo5tdS"'
        self.assertTrue(s.learn(["Digest " + base + ", algorithm=MD5, Digest " + base + ", algorithm=SHA-256", 'Basic realm="x"']))
        real, camera_in.os.urandom = camera_in.os.urandom, lambda n: b"\1" * n
        try:
            text = s.header("GET", "/dir/index.html")
        finally:
            camera_in.os.urandom = real
        sha = lambda t: hashlib.sha256(t.encode()).hexdigest()  # noqa: E731
        want = sha(":".join((sha("Mufasa:http-auth@example.org:Circle of Life"), "7ypf/xlj9XXwfDPEoM4URrv/xwf94BcCAzFZH4GiTo0v", "00000001", "01" * 8, "auth", sha("GET:/dir/index.html"))))
        self.assertIn('response="%s"' % want, text)


JPEG = b"\xff\xd8\xff\xe0" + b"\r\n--b not a mark\r\n" + bytes(range(256)) * 20 + b"\xff\xd9"


class MotionJpeg(unittest.TestCase):
    def serve(self, answer):
        class Page(http.server.BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                try:
                    answer(self)
                except OSError:
                    pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Page)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return server.server_port

    def read(self, address, most=3):
        camera, out = Camera(address), []
        for picture in camera.pictures():
            out.append(picture)
            if len(out) == most:
                camera.kill()
                break
        return out

    def test_with_and_without_lengths(self):
        def answer(page):
            page.send_response(200)
            page.send_header("Content-Type", 'multipart/x-mixed-replace; boundary="--b"')
            page.end_headers()
            for _ in range(4):
                size = b"Content-Length: %d\r\n" % len(JPEG) if page.path == "/sizes" else b""
                page.wfile.write(b"--b\r\nContent-Type: image/jpeg\r\n" + size + b"\r\n" + JPEG + b"\r\n")
        port = self.serve(answer)
        for path in ("sizes", "none"):
            with self.subTest(path):
                self.assertEqual(self.read("http://127.0.0.1:%d/%s" % (port, path)), [("JPEG", "", True, JPEG)] * 3)

    def test_single_pictures_a_password_and_another_address(self):
        seen = []

        def answer(page):
            seen.append((page.path, page.headers.get("Authorization")))
            if page.path == "/old":
                page.send_response(302)
                page.send_header("Location", "http://localhost:%d/new" % port)
            elif page.path == "/snap" and not page.headers.get("Authorization"):
                page.send_response(401)
                page.send_header("WWW-Authenticate", 'Basic realm="cam"')
            elif page.path == "/list":
                page.send_response(200)
                page.send_header("Content-Type", "application/vnd.apple.mpegurl")
            else:
                page.send_response(200)
                page.send_header("Content-Type", "image/jpeg")
                page.send_header("Content-Length", str(len(JPEG)))
                page.end_headers()
                return page.wfile.write(JPEG)
            page.end_headers()
        port = self.serve(answer)
        self.assertEqual(self.read("http://me:p%%40ss@127.0.0.1:%d/snap" % port), [("JPEG", "", True, JPEG)] * 3)
        self.assertEqual(seen[1], ("/snap", "Basic " + base64.b64encode(b"me:p@ss").decode()))
        seen.clear()
        self.assertEqual(len(self.read("http://me:x@127.0.0.1:%d/old" % port, 1)), 1)
        self.assertEqual(seen, [("/old", None), ("/new", None)])
        self.assertRaises(NotOurs, self.read, "http://127.0.0.1:%d/list" % port)


if __name__ == "__main__":
    unittest.main()
