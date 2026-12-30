"""Network cameras and streams: the address, the pictures ffmpeg writes, and real streams where ffmpeg is here."""

import functools
import http.server
import io
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import unittest

import stream_in
from stream_in import StreamInput, StreamInputs, clean_address, ffmpeg_command, pictures

FFMPEG = stream_in.find_ffmpeg()


class Reading(unittest.TestCase):
    def test_addresses(self):
        for good in ("rtsp://name:pass@192.168.1.20:554/stream1", "srt://:9000?mode=listener", "https://example.org/live.m3u8", "udp://239.0.0.1:1234", "rtmp://host/live/key"):
            with self.subTest(good):
                self.assertEqual(clean_address(" %s " % good), (good, ""))
        for bad in ("", None, "file:///etc/passwd", "/etc/passwd", "rtsp://", "concat:http://a|file:b", "http://a b", "-f lavfi", "http://a/\nx", "http://[bad"):
            with self.subTest(bad):
                self.assertIsNone(clean_address(bad)[0])

    def test_ffmpeg_may_not_open_files(self):
        command = ffmpeg_command("ffmpeg", "https://example.org/a.m3u8", True)
        allowed = command[command.index("-protocol_whitelist") + 1].split(",")
        self.assertNotIn("file", allowed)
        self.assertLess(command.index("-protocol_whitelist"), command.index("-i"))

    def test_pictures_of_both_kinds(self):
        y4m = b"YUV4MPEG2 W4 H2 F25:1 Ip A1:1 C422\n" + b"FRAME\n" + bytes(range(16)) + b"FRAME\n" + bytes(16) + b"FRAME\nshort"
        self.assertEqual(list(pictures(io.BytesIO(y4m))), [(4, 2, bytes(range(16))), (4, 2, bytes(16))])
        pam = b"P7\nWIDTH 2\nHEIGHT 1\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n" + bytes(range(8))
        self.assertEqual(list(pictures(io.BytesIO(pam * 2))), [(2, 1, bytes(range(8)))] * 2)
        self.assertEqual(list(pictures(io.BytesIO(b"rubbish\n"))), [])

    def test_what_went_wrong_never_shows_the_password(self):
        s = StreamInput("rtsp://me:secret@cam/1")
        self.assertIn("user name and password", s._why(["[rtsp] method DESCRIBE failed: 401 Unauthorized", "rtsp://me:secret@cam/1: Server returned 401"]))
        said = s._why(["rtsp://me:secret@cam/1: Something new happened"])
        self.assertIn("Something new happened", said)
        self.assertNotIn("secret", said)

    def test_opening_without_ffmpeg_and_too_many(self):
        self.assertIn("ffmpeg", StreamInputs(finder=lambda: None).open("srt://a:9000")["error"])
        self.assertIn("id", StreamInputs(finder=lambda: None).open("rtsp://a/b"))

        class Busy:
            def __init__(self, address):
                self.address = address

            def busy(self):
                return True

            def close(self):
                pass

        inputs = StreamInputs(make=Busy, finder=lambda: "ffmpeg")
        first = inputs.open("http://a/0")["id"]
        self.assertEqual(inputs.open("http://a/0"), {"id": first})
        self.assertEqual(inputs.get(first).address, "http://a/0")
        self.assertNotIn("http", first)
        for i in range(1, stream_in.MOST):
            inputs.open("http://a/%d" % i)
        self.assertIn("open already", inputs.open("http://a/last")["error"])
        self.assertIsNone(inputs.get("nobody"))


def free_port(kind=socket.SOCK_STREAM):
    with socket.socket(socket.AF_INET, kind) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@unittest.skipUnless(FFMPEG, "needs ffmpeg")
class RealStreams(unittest.TestCase):
    def sender(self, *output):
        process = subprocess.Popen([FFMPEG, "-loglevel", "error", "-re", "-f", "lavfi", "-i", "color=c=red:s=320x180:r=15", *output], stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.addCleanup(lambda: (process.kill(), process.wait()))
        return process

    def watch(self, address, yuv=True, seconds=15):
        s = StreamInput(address, idle=1.0)
        self.addCleanup(s.close)
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            got = s.latest(after=2, wait=0.25, yuv=yuv)
            if got:
                return s, got
        self.fail(s.error or "no picture")

    def assertRed(self, got):
        _, width, height, data = got
        self.assertEqual((width, height), (320, 180))
        if len(data) == width * height * 2:
            y, u, v = data[0], data[width * height], data[width * height * 3 // 2]
            self.assertTrue(abs(y - 63) < 5 and abs(u - 102) < 5 and abs(v - 240) < 5, (y, u, v))
        else:
            self.assertEqual(len(data), width * height * 4)
            self.assertTrue(data[0] > 240 and data[1] < 15 and data[2] < 15 and data[3] == 255, tuple(data[:4]))

    def test_mpeg_ts_over_udp_and_back_to_sleep(self):
        port = free_port(socket.SOCK_DGRAM)
        self.sender("-c:v", "mpeg2video", "-g", "5", "-f", "mpegts", "udp://127.0.0.1:%d?pkt_size=1316" % port)
        s, got = self.watch("udp://127.0.0.1:%d" % port)
        self.assertRed(got)
        # Nobody asks any more: ffmpeg ends.
        end = time.monotonic() + 6
        while s.busy() and time.monotonic() < end:
            time.sleep(0.1)
        self.assertFalse(s.busy())
        self.assertIsNotNone(s.process.poll())

    def test_a_motion_jpeg_camera_for_a_page_without_yuv(self):
        jpeg = subprocess.run([FFMPEG, "-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:s=320x180", "-frames:v", "1", "-q:v", "2", "-f", "mjpeg", "pipe:1"], stdout=subprocess.PIPE, check=True).stdout

        class Camera(http.server.BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                if self.path != "/video":
                    return self.send_error(404)
                self.send_response(200)
                self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=b")
                self.end_headers()
                try:
                    for _ in range(200):
                        self.wfile.write(b"--b\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n%s\r\n" % (len(jpeg), jpeg))
                        time.sleep(0.05)
                except OSError:
                    pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Camera)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        base = "http://127.0.0.1:%d/" % server.server_port
        self.assertRed(self.watch(base + "video", yuv=False)[1])
        wrong = StreamInput(base + "nothing", idle=5)
        self.addCleanup(wrong.close)
        end = time.monotonic() + 8
        while not wrong.error and time.monotonic() < end:
            wrong.latest(wait=0.2, yuv=True)
        self.assertIn("no stream at that address", wrong.error)

    def test_an_hls_playlist_reads_no_files_of_this_computer(self):
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder, True)
        subprocess.run([FFMPEG, "-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:s=320x180:r=15", "-t", "4", "-c:v", "mpeg2video", "-g", "15", "-f", "hls", "-hls_time", "1", "-hls_list_size", "0", folder + "/live.m3u8"], check=True)
        with open(folder + "/live.m3u8", encoding="utf-8") as f:
            text = f.read()
        with open(folder + "/sly.m3u8", "w", encoding="utf-8") as f:
            f.write(text.replace("live0.ts", "file://" + folder + "/live0.ts").replace("live1.ts", "file://" + folder + "/live1.ts").replace("live2.ts", "file://" + folder + "/live2.ts").replace("live3.ts", "file://" + folder + "/live3.ts"))

        class Quiet(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *_):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=folder))
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        base = "http://127.0.0.1:%d/" % server.server_port
        self.assertRed(self.watch(base + "live.m3u8")[1])
        sly = StreamInput(base + "sly.m3u8", idle=5)
        self.addCleanup(sly.close)
        end = time.monotonic() + 3
        while time.monotonic() < end:
            self.assertIsNone(sly.latest(wait=0.2, yuv=True))


if __name__ == "__main__":
    unittest.main()
