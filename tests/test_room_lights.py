"""LIFX, Govee and Nanoleaf lamps, against stand-ins on this computer."""
import base64
import json
import socket
import struct
import sys
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import room_lights as rl  # noqa: E402

RED, GREEN, BLACK = b"\xff\0\0", b"\0\xff\0", b"\0\0\0"


def until(test, seconds=4):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if test():
            return True
        time.sleep(0.01)
    return False


class Fake:
    """A UDP lamp: keeps what it gets and answers with what `reply` returns."""

    def __init__(self, reply=lambda data: [], host="127.0.0.1", port=0):
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.bind((host, port))
        self.port = self.sock.getsockname()[1]
        self.got, self.reply = [], reply
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        while True:
            try:
                data, sender = self.sock.recvfrom(4096)
            except OSError:
                return
            self.got.append(data)
            for answer in self.reply(data):
                self.sock.sendto(answer, sender)

    def close(self):
        self.sock.close()


class Lifx(unittest.TestCase):
    def test_packets_and_colours(self):
        packet = rl.lifx_packet(2, answer=True)
        self.assertEqual((len(packet), packet[2:4], packet[22], packet[32]), (36, b"\x00\x34", 1, 2), "a question to everyone is tagged")
        self.assertEqual(rl.lifx_packet(102, b"x", b"\xd0\x73\xd5\0\0\1\0\0")[2:4], b"\x00\x14")
        self.assertIsNone(rl.lifx_read(b"short"))
        self.assertIsNone(rl.lifx_read(packet + b"more"))
        self.assertEqual(struct.unpack("<4H", rl.lifx_colour(GREEN)), (21845, 65535, 65535, 3500))
        self.assertEqual(struct.unpack("<4H", rl.lifx_colour(b"\x80\x80\x80")), (0, 0, 32896, 3500))
        self.assertEqual(struct.unpack("<4H", rl.lifx_colour(BLACK))[:3], (0, 0, 0))

    def lamp(self, extra):
        target = b"\xd0\x73\xd5\x01\x02\x03\0\0"

        def reply(data):
            _, kind, _ = rl.lifx_read(data)
            answers = {2: (3, b"\x01" + struct.pack("<I", fake.port)), 23: (25, b"Shelf".ljust(32, b"\0")), **extra}
            return [rl.lifx_packet(answers[kind][0], answers[kind][1], target)] if kind in answers else []

        fake = Fake(reply)
        self.addCleanup(fake.close)
        return fake

    def shown(self, extra, colours):
        fake = self.lamp(extra)
        lights = rl.RoomLights()
        self.addCleanup(lights.close)
        with mock.patch.object(rl, "LIFX_PORT", fake.port):
            told = lights.find("lifx", "127.0.0.1", "", 1, [])
            self.assertTrue(told["ok"], told)
            fake.got.clear()
            lights.send("lifx", "127.0.0.1", "", 1, [], "", [(0, b"".join(colours))])
            self.assertTrue(until(lambda: any(rl.lifx_read(d)[1] in (102, 501, 510, 715) for d in fake.got)))
            time.sleep(0.1)
        packets = [rl.lifx_read(d) for d in fake.got]
        self.assertIn(21, [p[1] for p in packets], "the lamp is switched on first")
        return told["lamps"][0], [(kind, body) for _, kind, body in packets if kind in (102, 501, 510, 715)]

    def test_a_bulb(self):
        lamp, sent = self.shown({}, [RED, GREEN])
        self.assertEqual((lamp["name"], lamp["pixels"], lamp["places"]), ("Shelf", 1, None))
        self.assertEqual(sent, [(102, b"\0" + rl.lifx_colour(RED) + struct.pack("<I", 50))], "a colour that stays is not sent over and over")

    def test_a_strip(self):
        lamp, sent = self.shown({511: (512, struct.pack("<HHB", 100, 0, 82) + bytes(656)), 502: (506, bytes((100, 0)) + bytes(64))}, [RED] * 100)
        self.assertEqual(lamp["pixels"], 100)
        self.assertEqual([(k, len(b), struct.unpack_from("<IBHB", b)) for k, b in sent], [(510, 664, (50, 0, 0, 82)), (510, 664, (50, 1, 82, 18))])

    def test_an_older_strip_gets_runs_of_one_colour(self):
        lamp, sent = self.shown({502: (506, bytes((4, 0)) + bytes(64))}, [RED, RED, GREEN, GREEN])
        self.assertEqual(lamp["pixels"], 4)
        self.assertEqual([(k, b[0], b[1], b[14]) for k, b in sent], [(501, 0, 1, 0), (501, 2, 3, 1)])

    def test_tiles_hang_where_the_app_says(self):
        def tile(x, y, w, h):
            return (bytes(8) + struct.pack("<ffBB", x, y, w, h)).ljust(55, b"\0")

        chain = b"\0" + (tile(0, 0, 8, 8) + tile(1, 0, 16, 8)).ljust(880, b"\0") + b"\x02"
        lamp, sent = self.shown({701: (702, chain)}, [RED] * 170)
        self.assertEqual(lamp["pixels"], 64 + 128)
        self.assertEqual(len(lamp["places"]), 192)
        self.assertLess(lamp["places"][0][0], lamp["places"][64][0])
        self.assertLess(lamp["places"][0][1], lamp["places"][63][1], "the first row is the top one")
        self.assertEqual([(b[0], b[4], b[5], len(b)) for _, b in sent], [(0, 0, 8, 522), (1, 0, 16, 522), (1, 4, 16, 522)])


class Govee(unittest.TestCase):
    def test_stream_packet(self):
        sent = json.loads(rl.govee_stream(0xB1, b"\x01"))
        self.assertEqual(sent, {"msg": {"cmd": "razer", "data": {"pt": "uwABsQEK"}}})

    def lights(self, parts, colours, then=None):
        control = Fake()
        self.addCleanup(control.close)

        def answer(data):
            self.assertEqual(json.loads(data)["msg"]["cmd"], "scan")
            return [json.dumps({"msg": {"cmd": "scan", "data": {"ip": "9.9.9.9", "device": "AA:BB", "sku": "H6078"}}}).encode(), b"[]", b"nonsense"]

        scan = Fake(answer)
        self.addCleanup(scan.close)
        spare = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        spare.bind(("", 0))
        listen = spare.getsockname()[1]
        spare.close()
        lights = rl.RoomLights()
        lights.IDLE = 0.3
        self.addCleanup(lights.close)
        with mock.patch.multiple(rl, GOVEE_SCAN=scan.port, GOVEE_ANSWER=listen, GOVEE_CONTROL=control.port):
            told = lights.find("govee", "127.0.0.1", "", parts, [])
            self.assertEqual([(v["name"], v["address"], v["pixels"]) for v in told["lamps"]], [("H6078", "127.0.0.1", parts)], "the sender's address counts, not the one in the message")
            end = time.monotonic() + (then or 0.1)
            send = lambda: lights.send("govee", "127.0.0.1", "", parts, [], "", [(0, b"".join(colours))])
            self.assertTrue(until(lambda: [send(), len(control.got) > 1][1]))
            while time.monotonic() < end:
                send()
                time.sleep(0.05)
            before = len(control.got)
            until(lambda: len(control.got) > before, 1)
        return [json.loads(d)["msg"] for d in control.got]

    def test_one_colour(self):
        got = self.lights(1, [RED])
        self.assertEqual(got[0], {"cmd": "turn", "data": {"value": 1}})
        self.assertEqual(got[1], {"cmd": "colorwc", "data": {"color": {"r": 255, "g": 0, "b": 0}, "colorTemInKelvin": 0}})

    def test_staying_dark_switches_off(self):
        got = self.lights(1, [BLACK], 4)
        self.assertEqual(got[-1], {"cmd": "turn", "data": {"value": 0}})

    def test_segments_open_and_close_the_stream(self):
        got = self.lights(3, [RED, GREEN, RED])
        packets = [base64.b64decode(m["data"]["pt"]) for m in got if m["cmd"] == "razer"]
        self.assertEqual(packets[0], bytes.fromhex("bb0001b1010a"))
        self.assertEqual(packets[1][:-1], bytes.fromhex("bb000bb00003") + RED + GREEN + RED)
        self.assertEqual(packets[-1][:-1], bytes.fromhex("bb0001b100"), "the lamp gets its own effect back")


class Nanoleaf(unittest.TestCase):
    INFO = {"name": "Wall", "model": "NL42", "serialNo": "S1", "panelLayout": {"globalOrientation": {"value": 0}, "layout": {"positionData": [
        {"panelId": 300, "x": 100, "y": 0, "shapeType": 7}, {"panelId": 5, "x": 0, "y": 50, "shapeType": 7}, {"panelId": 0, "x": 0, "y": 0, "shapeType": 12}]}}}

    def request(self, info):
        calls = []

        def request(host, method, path, body=None):
            calls.append((method, path.replace("/api/v1/", ""), body))
            if path.endswith("/new"):
                return (200, {"auth_token": "Key12345"}) if len(calls) > 1 else (403, None)
            if path.endswith("/effects/select"):
                return 200, "Forest"
            if method == "GET":
                return 200, info
            return 200, {"streamControlPort": self.fake.port} if info["model"] == "NL22" else None

        return request, calls

    def setUp(self):
        self.fake = Fake()
        self.addCleanup(self.fake.close)

    def test_pairing_keeps_the_other_panels(self):
        request, _ = self.request(self.INFO)
        self.assertIn("5 to 7 seconds", rl.pair_nanoleaf("10.0.0.2", "", request)["error"])
        self.assertEqual(rl.pair_nanoleaf("10.0.0.2", "10.0.0.1=Other123 bad", request)["keys"], "10.0.0.1=Other123 10.0.0.2=Key12345")

    def test_panels_follow_and_get_their_effect_back(self):
        request, calls = self.request(self.INFO)
        lights = rl.RoomLights(request)
        lights.IDLE = 0.2
        self.addCleanup(lights.close)
        self.assertIn("Pair", lights.find("nanoleaf", "", "", 1, [])["error"])
        keys = "127.0.0.1=Key12345"
        lamp = lights.find("nanoleaf", "", keys, 1, [])["lamps"][0]
        self.assertEqual((lamp["name"], lamp["pixels"], lamp["places"]), ("Wall", 2, [[0.1, 0.3], [0.9, 0.7]]))
        with mock.patch.object(rl, "NANOLEAF_STREAM", self.fake.port):
            lights.send("nanoleaf", "", keys, 1, [], "", [(0, RED + GREEN)])
            self.assertTrue(until(lambda: self.fake.got))
        self.assertEqual(self.fake.got[0], b"\0\2" + b"\0\5" + RED + b"\0\0\1" + b"\1\x2c" + GREEN + b"\0\0\1")
        self.assertTrue(until(lambda: calls[-1] == ("PUT", "Key12345/effects", {"select": "Forest"})))

    def test_light_panels_use_the_first_version(self):
        info = json.loads(json.dumps(self.INFO))
        info["model"] = "NL22"
        info["panelLayout"]["layout"]["positionData"][0]["panelId"] = 30
        request, _ = self.request(info)
        lights = rl.RoomLights(request)
        self.addCleanup(lights.close)
        lights.send("nanoleaf", "127.0.0.1", "127.0.0.1=Key12345", 1, [], "", [(0, RED + GREEN)])
        self.assertTrue(until(lambda: self.fake.got))
        self.assertEqual(self.fake.got[0], b"\2" + b"\5\1" + RED + b"\0\1" + b"\x1e\1" + GREEN + b"\0\1")

    def test_a_lamp_that_fails_says_so(self):
        def request(*_):
            raise ConnectionRefusedError(111, "Connection refused")

        lights = rl.RoomLights(request)
        self.addCleanup(lights.close)
        send = lambda: lights.send("nanoleaf", "", "127.0.0.1=Key12345", 1, [], "", [(0, RED)])
        self.assertEqual(send(), "")
        self.assertTrue(until(lambda: "refused" in send()))


if __name__ == "__main__":
    unittest.main()
