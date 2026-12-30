"""The RTMP sender against a small server that reads what it is sent byte by byte."""
import pathlib
import socket
import struct
import sys
import threading
import time
import unittest

sys.path[:0] = [str(pathlib.Path(__file__).resolve().parents[1]), str(pathlib.Path(__file__).resolve().parent)]
import rtmp  # noqa: E402
import stream_out  # noqa: E402
from test_stream_out import until  # noqa: E402


def tag(kind, when, body):
    return (bytes([kind]) + len(body).to_bytes(3, "big") + (when & 0xFFFFFF).to_bytes(3, "big") + bytes([when >> 24]) + b"\0\0\0"
            + body + struct.pack(">I", len(body) + 11))


class Server:
    def __init__(self, test, refuse=None, hang_up=0, silent=False):
        self.test = test
        self.refuse, self.hang_up, self.silent = refuse, hang_up, silent
        self.calls, self.media, self.controls, self.meta = [], [], [], None
        self.socket = socket.create_server(("127.0.0.1", 0))
        self.port = self.socket.getsockname()[1]
        test.addCleanup(self.socket.close)
        threading.Thread(target=self.run, daemon=True).start()

    def exactly(self, n):
        out = b""
        while len(out) < n:
            got = self.link.recv(n - len(out))
            if not got:
                raise EOFError
            out += got
        return out

    def message(self, kind, body, channel=3, stream=0, late=False):
        """In chunks of 128 bytes, the size in force until it is changed."""
        when = 0x1000000 if late else 0
        extra = struct.pack(">I", when) if late else b""
        out = bytes([channel]) + (b"\xff\xff\xff" if late else b"\0\0\0") + len(body).to_bytes(3, "big") + bytes([kind]) + struct.pack("<I", stream) + extra + body[:128]
        for at in range(128, len(body), 128):
            out += bytes([0xC0 | channel]) + extra + body[at:at + 128]
        self.link.sendall(out)

    def answer(self, name, args):
        number = args[0]
        if self.silent:
            return
        if name == "connect":
            self.message(5, struct.pack(">I", 1000), 2)
            self.message(6, struct.pack(">IB", 5000, 2), 2)
            self.message(4, struct.pack(">HI", 6, 77), 2)
            if self.refuse == "connect":
                self.message(20, rtmp.pack("_error", number, None, {"level": "error", "code": "NetConnection.Connect.Rejected", "description": "No such app"}))
            else:
                self.message(20, rtmp.pack("_result", number, {"fmsVer": "x" * 300}, {"level": "status", "code": "NetConnection.Connect.Success"}), late=True)
        elif name in ("releaseStream", "FCPublish"):
            self.message(20, rtmp.pack("_error", number, None, None))
        elif name == "createStream":
            self.message(20, rtmp.pack("_result", number, None, 5))
        elif name == "publish":
            bad = self.refuse == "publish"
            self.message(20, rtmp.pack("onStatus", 0, None, {"level": "error" if bad else "status", "code": "NetStream.Publish." + ("BadName" if bad else "Start"),
                                                             "description": "Key %s is wrong" % args[2] if bad else "Go"}), 5, 5)

    def run(self):
        try:
            self.link, _ = self.socket.accept()
            self.test.addCleanup(self.link.close)
            hello = self.exactly(1537)
            self.link.sendall(b"\3" + bytes(1536) + hello[1:])
            self.exactly(1536)
            chunk, last = 128, {}
            while True:
                first = self.exactly(1)[0]
                form, channel = first >> 6, first & 63
                if form == 0:
                    head = self.exactly(11)
                    when, size, kind = (int.from_bytes(head[a:b], "big") for a, b in ((0, 3), (3, 6), (6, 7)))
                    last[channel] = [when, size, kind, b"", when == 0xFFFFFF]
                now = last[channel]
                if now[4]:
                    now[0] = int.from_bytes(self.exactly(4), "big")
                now[3] += self.exactly(min(chunk, now[1] - len(now[3])))
                if len(now[3]) < now[1]:
                    continue
                when, _, kind, body, _ = now
                if kind == 1:
                    chunk = int.from_bytes(body, "big")
                elif kind == 20:
                    name, *args = rtmp.values(body)
                    self.calls.append((name, args))
                    self.answer(name, args)
                elif kind == 18:
                    self.meta = rtmp.values(body)
                elif kind in (8, 9):
                    self.media.append((kind, when, body))
                    if self.hang_up and len(self.media) >= self.hang_up:
                        return self.link.close()
                else:
                    self.controls.append((kind, body))
        except (EOFError, OSError):
            pass


class Values(unittest.TestCase):
    def test_round_trip(self):
        some = ["connect", 1.0, None, True, {"app": "live", "deep": {"é": 2.5}}, "x" * 70000]
        self.assertEqual(rtmp.values(rtmp.pack(*some)), some)

    def test_an_array_with_names(self):
        self.assertEqual(rtmp.values(b"\x08\0\0\0\1\0\1a\5\0\0\x09"), [{"a": None}])

    def test_addresses(self):
        self.assertEqual(rtmp.place("rtmp://a.example/live2/", " k?x=1 "), (False, "a.example", 1935, "live2", "k?x=1"))
        self.assertEqual(rtmp.place("rtmps://a.example/rtmp/key", ""), (True, "a.example", 443, "rtmp", "key"))
        self.assertEqual(rtmp.place("rtmp://a:19/live/room/key", "")[2:], (19, "live/room", "key"))
        for url in ("rtmp://a.example", "rtmp://a.example/live"):
            self.assertRaises(ValueError, rtmp.place, url, "")

    def test_tags_that_are_cut_short(self):
        good = tag(9, 0x1234567, b"abc")
        self.assertEqual(rtmp.tags(good), [(9, 0x1234567, b"abc")])
        for bad in (good[:-1], good[:12], b"\x1a\x45\xdf\xa3" + bytes(20)):
            self.assertRaises(ValueError, rtmp.tags, bad)


class Sending(unittest.TestCase):
    def out(self, server, **more):
        out = stream_out.StreamOut(finder=lambda: None, **more)
        self.addCleanup(out.close)
        answer = out.start({"flv": True, "url": "rtmp://127.0.0.1:%d/live" % server.port, "key": "secret-key", "kbps": 3000, "width": 640, "height": 360})
        self.assertTrue(answer["ok"], answer)
        return out, answer["session"]

    def test_everything_arrives(self):
        server = Server(self)
        out, session = self.out(server)
        sent = [(9, 0, b"\x17" + bytes(range(256)) * 60), (8, 5, b"\xaf\1ab"), (9, 0x1000001, b"\x27" + b"v" * 9000), (8, 0xFFFFFF, b"\xaf\1c")]
        self.assertTrue(out.feed(session, b"".join(tag(*t) for t in sent[:2]))["ok"])
        self.assertTrue(out.feed(session, b"".join(tag(*t) for t in sent[2:]))["ok"])
        self.assertTrue(until(lambda: len(server.media) == 4))
        self.assertEqual(server.media, sent)
        self.assertTrue(until(lambda: out.info()["sent"] > 0))
        self.assertEqual(server.meta[:2], ["@setDataFrame", "onMetaData"])
        self.assertEqual((server.meta[2]["width"], server.meta[2]["videodatarate"]), (640.0, 3000.0))
        self.assertIn((4, struct.pack(">HI", 7, 77)), server.controls)
        self.assertIn((5, struct.pack(">I", 5000)), server.controls)
        self.assertEqual(server.calls[0][1][1]["tcUrl"], "rtmp://127.0.0.1:%d/live" % server.port)
        out.stop()
        self.assertTrue(until(lambda: server.calls[-1][0] == "deleteStream"))
        self.assertEqual(out.info()["error"], "")

    def test_a_refusal_is_told_without_the_key(self):
        for refuse, why in (("connect", "No such app"), ("publish", "is wrong")):
            out, session = self.out(Server(self, refuse=refuse))
            self.assertTrue(until(lambda: out.info()["error"]))
            self.assertIn(why, out.info()["error"])
            self.assertNotIn("secret-key", out.info()["error"])
            self.assertFalse(out.feed(session, tag(8, 0, b"x"))["ok"])

    def test_a_server_that_hangs_up(self):
        out, session = self.out(Server(self, hang_up=1))
        out.feed(session, tag(8, 0, b"x"))
        self.assertTrue(until(lambda: out.info()["error"]))
        self.assertFalse(out.info()["live"])

    def test_stop_while_it_connects(self):
        server = Server(self, silent=True)
        out, _ = self.out(server)
        push = out.process
        self.assertTrue(until(lambda: server.calls))
        before = time.monotonic()
        out.stop()
        self.assertLess(time.monotonic() - before, 1)
        self.assertFalse(out.info()["live"])
        self.assertTrue(push.stopped)
        time.sleep(0.4)
        self.assertEqual([name for name, _ in server.calls], ["connect"])

    def test_a_quiet_studio_ends_the_stream(self):
        out, _ = self.out(Server(self), silence=0.3)
        self.assertTrue(until(lambda: "stopped sending" in out.info()["error"]))

    def test_an_address_without_a_key(self):
        out = stream_out.StreamOut(finder=lambda: None)
        self.assertIn("stream key", out.start({"flv": True, "url": "rtmp://a.example/live"})["error"])
        self.assertIn("ffmpeg", out.start({"flv": True, "url": "srt://a.example:9000"})["error"])


if __name__ == "__main__":
    unittest.main()
