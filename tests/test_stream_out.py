import io
import os
import pathlib
import stat
import sys
import tempfile
import threading
import time
import unittest
import urllib.error

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import bridge  # noqa: E402
import stream_out  # noqa: E402
import video_out  # noqa: E402

FAKE = """#!%s
import sys
out = open(%r, "ab")
while True:
    data = sys.stdin.buffer.read1(65536)
    if not data:
        break
    out.write(data)
    out.flush()
    if b"BREAK" in data:
        sys.stderr.write("rtmp://live.example/app/secret-key: Broken pipe\\n")
        sys.exit(1)
"""


def until(check, seconds=5):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if check():
            return True
        time.sleep(0.02)
    return False


class TwoStreams(unittest.TestCase):
    def test_the_second_picture_has_a_stream_of_its_own(self):
        hub = bridge.Hub(0)
        self.addCleanup(hub.close)
        program, second = hub.stream_outs
        for slot in (0, "0", None, "2", [], "x"):
            self.assertIs(hub.stream_slot(slot), program)
        for slot in (1, "1"):
            self.assertIs(hub.stream_slot(slot), second)


class Addresses(unittest.TestCase):
    def test_key_goes_where_the_protocol_wants_it(self):
        self.assertEqual(stream_out.stream_address("rtmp://live.example/app/", "ab-cd"), ("rtmp://live.example/app/ab-cd", ""))
        self.assertEqual(stream_out.stream_address("srt://10.0.0.5:9000?mode=caller", "live/a=b"),
                         ("srt://10.0.0.5:9000?mode=caller&streamid=live%2Fa%3Db", ""))
        self.assertEqual(stream_out.stream_address("srt://10.0.0.5:9000?streamid=x", "y")[0], "srt://10.0.0.5:9000?streamid=x")

    def test_anything_else_is_refused(self):
        for url in ("", None, "file:///etc/passwd", "-i", "http://a/b", "rtmp://a/b -f x", "rtmp:", "pipe:1"):
            self.assertIsNone(stream_out.stream_address(url, "")[0], url)
        self.assertIsNone(stream_out.stream_address("rtmp://a/b", "a b")[0])

    def test_silent_programs_get_a_silent_track(self):
        self.assertIn("anullsrc=channel_layout=stereo:sample_rate=48000", stream_out.ffmpeg_command("ffmpeg", "rtmp://a/b", audio=False))
        with_sound = stream_out.ffmpeg_command("ffmpeg", "srt://a:1", 3000, 25)
        self.assertNotIn("lavfi", with_sound)
        self.assertEqual(with_sound[-2:], ["mpegts", "srt://a:1"])
        self.assertEqual(with_sound[with_sound.index("-g") + 1], "50")


@unittest.skipIf(os.name == "nt", "the stand-in ffmpeg is a script")
class Streaming(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.taken = pathlib.Path(self.folder.name, "taken")
        fake = pathlib.Path(self.folder.name, "ffmpeg")
        fake.write_text(FAKE % (sys.executable, str(self.taken)))
        fake.chmod(fake.stat().st_mode | stat.S_IXUSR)
        self.out = stream_out.StreamOut(finder=lambda: str(fake), silence=5)
        self.addCleanup(self.out.close)
        self.cfg = {"url": "rtmp://live.example/app", "key": "secret-key"}

    def received(self):
        return self.taken.read_bytes() if self.taken.exists() else b""

    def test_pieces_arrive_in_order_and_stop_finishes(self):
        session = self.out.start(self.cfg)["session"]
        for piece in (b"one", b"two", b"three"):
            self.assertTrue(self.out.feed(session, piece)["ok"])
        self.assertTrue(until(lambda: self.received() == b"onetwothree"))
        self.assertTrue(self.out.info()["live"])
        self.out.stop()
        self.assertFalse(self.out.feed(session, b"late")["ok"])
        self.assertEqual(self.out.info()["error"], "")

    def test_the_reason_never_shows_the_key(self):
        session = self.out.start(self.cfg)["session"]
        self.out.feed(session, b"BREAK")
        self.assertTrue(until(lambda: self.out.info()["error"]))
        self.assertIn("Broken pipe", self.out.info()["error"])
        self.assertNotIn("secret-key", self.out.info()["error"])
        self.assertFalse(self.out.feed(session, b"more")["ok"])

    def test_an_old_session_cannot_feed_the_new_stream(self):
        old = self.out.start(self.cfg)["session"]
        new = self.out.start(self.cfg)["session"]
        self.assertFalse(self.out.feed(old, b"old")["ok"])
        self.assertTrue(self.out.feed(new, b"new")["ok"])

    def test_a_silent_studio_ends_the_stream(self):
        self.out.silence = 0.2
        self.out.start(self.cfg)
        self.assertTrue(until(lambda: not self.out.info()["live"]))
        self.assertIn("stopped sending", self.out.info()["error"])

    def test_without_ffmpeg_it_says_so(self):
        self.assertIn("ffmpeg", stream_out.StreamOut(finder=lambda: None).start(self.cfg)["error"])


class Answer(io.BytesIO):
    def __init__(self, body, headers=None):
        super().__init__(body)
        self.headers = headers or {}


class Opener:
    def __init__(self, answer):
        self.answer, self.requests = answer, []

    def open(self, request, timeout):
        self.requests.append(request)
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


class Whip(unittest.TestCase):
    cfg = {"url": "https://live.example/whip/room", "token": "abc", "sdp": "v=0\r\n"}

    def test_offer_and_answer(self):
        opener = Opener(Answer(b"v=0\r\nanswer", {"Location": "/whip/room/1"}))
        got = stream_out.whip(self.cfg, opener)
        self.assertEqual(got, {"ok": True, "sdp": "v=0\r\nanswer", "resource": "https://live.example/whip/room/1"})
        self.assertEqual(opener.requests[0].get_header("Authorization"), "Bearer abc")

    def test_the_key_is_not_sent_to_another_server(self):
        opener = Opener(Answer(b"v=0\r\n", {"Location": "https://other.example/1"}))
        self.assertEqual(stream_out.whip(self.cfg, opener)["resource"], "")

    def test_problems_are_named(self):
        refused = urllib.error.HTTPError("u", 401, "no", {}, io.BytesIO())
        self.assertIn("key", stream_out.whip(self.cfg, Opener(refused))["error"])
        self.assertIn("WHIP", stream_out.whip(self.cfg, Opener(Answer(b"<html>")))["error"])
        self.assertFalse(stream_out.whip({"url": "file:///etc/passwd", "sdp": "v=0"})["ok"])

    def test_the_end(self):
        opener = Opener(Answer(b""))
        self.assertEqual(stream_out.whip({"url": "https://live.example/1", "end": True}, opener), {"ok": True})
        self.assertEqual(opener.requests[0].get_method(), "DELETE")


class Webcam(unittest.TestCase):
    def test_opens_with_the_first_frame_and_drops_alpha(self):
        try:
            import numpy  # noqa: F401
        except ImportError:
            self.skipTest("numpy is not installed")
        made = []

        class Camera:
            def __init__(self, **options):
                self.options, self.frames = options, []
                made.append(self)

            def send(self, frame):
                self.frames.append(frame.tobytes())

            def close(self):
                self.closed = True

        class Module:
            pass
        Module.Camera = Camera
        out = video_out.WebcamOutput(Module)
        self.assertTrue(out.open("x"))
        out.send(bytearray(b"\x01\x02\x03\xff" * 4), 2, 2, 30)
        self.assertEqual(made[0].options, {"width": 2, "height": 2, "fps": 30})
        self.assertEqual(made[0].frames, [b"\x01\x02\x03" * 4])
        out.send(bytearray(16 * 4), 4, 4, 30)
        self.assertTrue(made[0].closed)

    def test_a_missing_camera_is_not_tried_every_frame(self):
        tries = []

        class Module:
            @staticmethod
            def Camera(**options):
                tries.append(options)
                raise RuntimeError("no device")
        out = video_out.WebcamOutput(Module)
        for _ in range(5):
            out.send(bytearray(16), 2, 2, 30)
        self.assertEqual(len(tries), 1)
        self.assertIn("no device", out.error)


class PhoneCamera(unittest.TestCase):
    def test_local_names_become_addresses(self):
        line = "a=candidate:1 1 udp 2113937151 0b1c2d3e-aaaa-4bbb-8ccc-123456789abc.local 50000 typ host\r\n"
        self.assertIn(" 192.168.1.9 50000 typ host", bridge.with_address(line, "192.168.1.9"))
        self.assertEqual(bridge.with_address(line, None), line)
        plain = "a=candidate:1 1 udp 2113937151 10.0.0.2 50000 typ host\r\n"
        self.assertEqual(bridge.with_address(plain, "192.168.1.9"), plain)

    def test_offer_waits_for_the_studio(self):
        hub = bridge.Hub(0)
        self.addCleanup(hub.close)
        self.assertIn("not open", hub.offer_camera("v=0", "Phone")["error"])
        hub.studio_streams = 1
        got = []
        t = threading.Thread(target=lambda: got.append(hub.offer_camera("v=0 offer", "Phone", 5)))
        t.start()
        self.assertTrue(until(lambda: any(c["type"] == "phoneCamera" for _, c in hub.commands)))
        command = [c for _, c in hub.commands if c["type"] == "phoneCamera"][0]
        self.assertFalse(hub.answer_camera({"id": "nope", "sdp": "v=0"}, True))
        self.assertTrue(hub.answer_camera({"id": command["id"], "sdp": "v=0 answer"}, True))
        t.join(5)
        self.assertEqual(got, [{"sdp": "v=0 answer", "local": True}])
        self.assertIn("did not answer", hub.offer_camera("v=0", "Phone", 0.05)["error"])


if __name__ == "__main__":
    unittest.main()
