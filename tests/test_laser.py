import socket
import struct
import sys
import threading
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import laser  # noqa: E402


def circle(level=255, n=120):
    import math
    return b"".join(struct.pack(">hhBBB", round(20000 * math.cos(i / n * math.tau)), round(20000 * math.sin(i / n * math.tau)), level, 0, 0) for i in range(n))


class FakeEtherDream:
    """Follows the published protocol: states, a buffer that empties at the point rate, refusals."""

    def __init__(self):
        self.server = socket.create_server(("127.0.0.1", 0))
        self.port = self.server.getsockname()[1]
        self.log, self.points, self.worst = [], [], 0
        self.engine = self.playback = 0
        self.level, self.at, self.rate, self.estop_button = 0.0, time.monotonic(), 0, False
        threading.Thread(target=self.run, daemon=True).start()

    def drain(self):
        now = time.monotonic()
        if self.playback == 2:
            self.level -= (now - self.at) * self.rate
            if self.level <= 0:
                self.level, self.playback = 0, 0
        self.at = now

    def answer(self, sock, command, code=0x61):
        sock.sendall(struct.pack("<BBBBBBHHHHII", code, command, 0, self.engine, self.playback, 0, 0, 0, 0, int(self.level), self.rate, 0))

    def run(self):
        while True:
            try:
                sock, _ = self.server.accept()
            except OSError:
                return
            file = sock.makefile("rb")
            self.answer(sock, ord("?"))
            while command := file.read(1):
                self.drain()
                name, code = command.decode("latin1"), 0x61
                if name == "p":
                    code = 0x61 if self.playback == 0 and self.engine == 0 else 0x49
                    if code == 0x61:
                        self.playback, self.level = 1, 0
                elif name == "b":
                    _, self.rate = struct.unpack("<HI", file.read(6))
                    code = 0x61 if self.playback == 1 else 0x49
                    if code == 0x61:
                        self.playback = 2
                elif name == "d":
                    count, = struct.unpack("<H", file.read(2))
                    body = file.read(count * 18)
                    if self.estop_button:
                        self.engine, self.playback, code = 3, 0, 0x21
                    elif self.playback == 0:
                        code = 0x49
                    elif self.level + count > 1799:
                        code = 0x46
                    else:
                        self.level += count
                        self.worst = max(self.worst, self.level)
                        self.points += [struct.unpack("<HhhHHHHHH", body[i:i + 18])[1:6] for i in range(0, len(body), 18)]
                elif name == "\0":
                    self.engine, self.playback, self.level = 3, 0, 0
                elif name == "c":
                    self.engine = 0
                elif name == "s":
                    self.playback = 0
                if name != "d" or code != 0x61:
                    self.log.append(name if code == 0x61 else name + "!%02x" % code)
                try:
                    self.answer(sock, command[0], code)
                except OSError:
                    break


class FakeIdn:
    def __init__(self):
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.bind(("127.0.0.1", 0))
        self.port = self.sock.getsockname()[1]
        self.commands, self.points, self.configs, self.times = [], [], 0, []
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        while True:
            try:
                data, address = self.sock.recvfrom(4000)
            except OSError:
                return
            command, _, _ = struct.unpack(">BBH", data[:4])
            self.commands.append(command)
            if command == 0x10:
                self.sock.sendto(b"\x11\0\0\1" + bytes(20) + b"Stand-in".ljust(20, b"\0"), address)
            if command == 0x40:
                size, flags, chunk, at = struct.unpack(">HBBI", data[4:12])
                assert size == len(data) - 4 and flags & 0x80 and chunk == 1
                self.times.append(at)
                rest = data[12:]
                if flags & 0x40:
                    self.configs += 1
                    words = rest[0]
                    assert rest[4:4 + 16] == laser.Idn.SHAPE and words == 4
                    rest = rest[4 + words * 4:]
                self.points += [p for p in struct.iter_unpack(">hhBBB", rest[4:])]


def lit(points):
    return [p for p in points if any(p[2:5])]


class LaserTests(unittest.TestCase):
    def setUp(self):
        self.out = laser.LaserOut()
        self.ports = laser.ETHERDREAM_PORT, laser.IDN_PORT
        self.addCleanup(self.restore)

    def restore(self):
        self.out.stop()
        laser.ETHERDREAM_PORT, laser.IDN_PORT = self.ports

    def arm(self, device, /, **more):
        fake = FakeEtherDream() if device == "etherdream" else FakeIdn()
        self.addCleanup(getattr(fake, "server", getattr(fake, "sock", None)).close)
        if device == "etherdream":
            laser.ETHERDREAM_PORT = fake.port
        else:
            laser.IDN_PORT = fake.port
        answer = self.out.arm({"device": device, "host": "127.0.0.1", "pps": 20000, "level": 0.5, **more}, "tab")
        return fake, answer

    def feed(self, token, seconds, data=None):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            self.assertTrue(self.out.frame(token, data or circle())["ok"], self.out.error)
            time.sleep(0.04)

    def test_nothing_happens_before_arming(self):
        self.assertFalse(self.out.info()["armed"])
        self.assertFalse(self.out.frame("", circle())["armed"])
        self.assertFalse(self.out.frame(None, circle())["armed"])
        for bad in ({"pps": 90000}, {"pps": True}, {"level": 2}, {"level": float("nan")}, {"device": "x"}):
            self.assertFalse(self.arm("etherdream", **bad)[1]["ok"])

    def test_ether_dream(self):
        fake, answer = self.arm("etherdream")
        self.assertTrue(answer["ok"], answer)
        time.sleep(0.15)
        self.assertTrue(fake.points)
        self.assertFalse(lit(fake.points), "armed, but no picture yet")
        self.assertFalse(self.out.frame("wrong", circle())["ok"])
        self.assertFalse(self.out.frame(answer["token"], b"123")["ok"])
        self.feed(answer["token"], 0.6)
        shown = lit(fake.points)
        self.assertGreater(len(shown), 2000)
        self.assertEqual(max(p[2] for p in shown), 128 * 257)
        self.assertLess(fake.worst, 1300)
        self.out.stop()
        self.assertEqual(fake.log[-1], "\0")
        self.assertEqual(fake.log[:2], ["p", "b"])
        count = len(fake.points)
        time.sleep(0.1)
        self.assertEqual(len(fake.points), count)
        self.assertFalse(self.out.frame(answer["token"], circle())["armed"])

    def test_silence_is_dark_and_then_disarmed(self):
        fake, answer = self.arm("etherdream")
        self.feed(answer["token"], 0.3)
        time.sleep(0.55)
        count = len(fake.points)
        time.sleep(0.2)
        self.assertGreater(len(fake.points), count)
        self.assertFalse(lit(fake.points[count:]))
        time.sleep(2.6)
        self.assertFalse(self.out.info()["armed"])
        self.assertIn("disarmed", self.out.error)
        self.assertEqual(fake.log[-1], "\0")

    def test_starts_again_after_running_dry(self):
        fake, answer = self.arm("etherdream")
        self.feed(answer["token"], 0.2)
        fake.playback, fake.level = 0, 0
        self.feed(answer["token"], 0.3)
        self.assertEqual(fake.log, ["p", "b", "d!49", "p", "b"])

    def test_the_projectors_own_stop_wins(self):
        fake, answer = self.arm("etherdream")
        fake.estop_button = True
        time.sleep(0.3)
        self.assertFalse(self.out.info()["armed"])
        self.assertIn("emergency stop", self.out.error)

    def test_idn(self):
        fake, answer = self.arm("idn")
        self.assertTrue(answer["ok"], answer)
        self.feed(answer["token"], 0.6)
        self.assertGreater(len(lit(fake.points)), 2000)
        self.assertGreaterEqual(fake.configs, 3)
        self.assertEqual(fake.times, sorted(fake.times))
        self.out.stop()
        time.sleep(0.05)
        self.assertEqual(fake.commands[-2:], [0x44, 0x46])
        self.assertFalse(lit(fake.points[-150:]))

    def test_no_dac(self):
        spare = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        spare.bind(("127.0.0.1", 0))
        self.addCleanup(spare.close)
        laser.IDN_PORT = spare.getsockname()[1]
        answer = self.out.arm({"device": "idn", "host": "127.0.0.1", "pps": 20000, "level": 0.5}, "tab")
        self.assertFalse(answer["ok"])
        self.assertIn("no answer", answer["error"])

    def test_the_tab_that_armed_it_closes(self):
        fake, answer = self.arm("idn")
        self.out.owner_gone("another tab")
        self.assertTrue(self.out.info()["armed"])
        self.out.owner_gone("tab")
        self.assertFalse(self.out.info()["armed"])

    def test_guard_spans_frames(self):
        guard = laser.Guard(20000, 1)
        spot = [(0.5, 0.5, 255, 0, 0)]
        line = [(i / 50, 0.0, 255, 0, 0) for i in range(50)]
        self.assertEqual(len(lit(guard.frame(line))), 50)
        self.assertFalse(lit(guard.frame(spot * 300)), "too small a picture")
        shown = lit(guard.frame(line + spot * 300))
        self.assertEqual(len(shown), 90)

    def test_a_stall_is_not_made_up_for_with_queued_light(self):
        fake, _ = self.arm("idn")
        self.out.stop()
        link = laser.Idn("127.0.0.1", 20000)
        self.addCleanup(link.close)
        link.next -= 0.3
        self.assertLessEqual(link.room(), 20000 * link.AHEAD + 1)

    def test_a_mistyped_address_is_answered(self):
        self.assertIn("The laser DAC at", self.out.arm({"device": "idn", "host": "192.168..5", "pps": 20000, "level": 0.5}, "tab")["error"])


if __name__ == "__main__":
    unittest.main()
