"""Lighting desks, tracking and light devices. Run with  python3 -m unittest tests/test_desk_input.py"""
import json
import pathlib
import socket
import struct
import sys
import threading
import time
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import bridge  # noqa: E402
import desk_input  # noqa: E402
import light_devices  # noqa: E402

DESK = ("10.0.0.9", 40000)


def sacn(universe, data, priority=100, source=b"D" * 16, options=0):
    packet = bytearray(bridge.sacn_packet(universe, data, 1, "Desk", priority))
    packet[22:38] = source
    packet[112] = options
    return bytes(packet)


def chunk(kind, body, more=False):
    return struct.pack("<I", kind | len(body) << 16 | (1 << 31 if more else 0)) + body


class DeskTest(unittest.TestCase):
    def hub(self, **desk):
        hub = bridge.Hub(4863)
        self.addCleanup(hub.close)
        with mock.patch.object(hub.desk, "_listen"):
            hub.configure({"desk": desk})
        return hub

    def test_levels_from_two_sources(self):
        d = self.hub(protocol="sacn", universes=[1]).desk
        d.sacn(sacn(1, b"\x0a\x64"), DESK)
        d.sacn(sacn(1, b"\x14\x14\x05", source=b"B" * 16), DESK)
        d.sacn(sacn(2, b"\xff"), DESK)
        self.assertEqual(d.levels(1), b"\x14\x64\x05")
        d.sacn(sacn(1, b"\x01", 150, b"B" * 16), DESK)
        self.assertEqual(d.levels(1), b"\x01")
        self.assertEqual(d.event()["universes"], {"1": "01"})
        self.assertEqual([(s["name"], s["priority"], s["live"]) for s in d.info()["sources"]], [("Desk", 100, True), ("Desk", 150, True)])
        d.sacn(sacn(1, b"\x01", 150, b"B" * 16, 0x40), DESK)
        self.assertEqual(d.levels(1), b"\x0a\x64")
        with mock.patch.object(desk_input.time, "monotonic", return_value=time.monotonic() + 3):
            self.assertIsNone(d.levels(1))

    def test_ignores_previews_other_start_codes_and_its_own_lights(self):
        self.assertIsNone(desk_input.parse_sacn(sacn(1, b"\x01", options=0x80)))
        other = bytearray(sacn(1, b"\x01"))
        other[125] = 0xDD
        self.assertIsNone(desk_input.parse_sacn(bytes(other)))
        self.assertIsNone(desk_input.parse_sacn(sacn(1, b"\x01")[:100]))
        hub = self.hub(protocol="sacn", universes=[1])
        hub.desk.sacn(bridge.sacn_packet(1, b"\x09"), DESK)
        self.assertIsNone(hub.desk.levels(1))
        hub = self.hub(protocol="artnet", universes=[0])
        hub.out_sock.bind(("127.0.0.1", 0))
        hub.desk.artnet(bridge.artnet_packet(0, b"\x09\x09"), hub.out_sock.getsockname())
        self.assertIsNone(hub.desk.levels(0))
        hub.desk.artnet(bridge.artnet_packet(0, b"\x09\x09"), DESK)
        self.assertEqual(hub.desk.levels(0), b"\x09\x09")

    def test_merges_our_lights_with_the_desk(self):
        hub = self.hub(protocol="artnet", universes=[0])
        hub.desk.artnet(bridge.artnet_packet(0, b"\x50\x00"), DESK)
        sock = mock.Mock()
        for mode, want in (("off", b"\x01\xff\x03\x00"), ("htp", b"\x50\xff\x03\x00"), ("backup", b"\x50\x00")):
            hub.configure({"dmx": {"protocol": "artnet", "host": "127.0.0.1", "release": False, "merge": mode}})
            with mock.patch.object(hub, "dmx_socket", return_value=(sock, "")):
                hub.send_dmx([(0, b"\x01\xff\x03\x00")])
            self.assertEqual(sock.sendto.call_args[0][0][18:], want)
        with mock.patch.object(desk_input.time, "monotonic", return_value=time.monotonic() + 3):
            self.assertEqual(hub.desk.merge(0, b"\x01", "backup"), b"\x01")

    def test_art_trigger_takes_a_cue_once(self):
        hub = self.hub(triggers=True)
        packet = b"Art-Net\0\x00\x99\x00\x0e\x00\x00\xff\xff\x01\x03" + bytes(512)
        hub.desk.artnet(packet, DESK)
        hub.desk.artnet(packet, DESK)
        self.assertEqual([(c["type"], c["index"]) for _, c in hub.commands], [("cue", 2)])
        self.assertIsNone(desk_input.parse_arttrigger(packet.replace(b"\xff\xff", b"\x12\x34", 1)))
        self.assertEqual(desk_input.trigger_command(0, 32), {"type": "action", "id": "nextCue"})

    def test_reads_an_artnet_node(self):
        reply = bytearray(239)
        reply[:10] = b"Art-Net\0\x00\x21"
        reply[10:14] = bytes((2, 0, 0, 7))
        reply[18:20] = b"\x01\x02"
        reply[26:30] = b"Node"
        reply[44:53] = b"Long name"
        reply[173] = 2
        reply[174:176] = b"\x80\x40"
        reply[186:188] = b"\x00\x05"
        reply[190:192] = b"\x03\x00"
        self.assertEqual(desk_input.parse_poll_reply(bytes(reply)), {"ip": "2.0.0.7", "name": "Long name", "about": "", "outputs": [0x123], "inputs": [0x125]})

    def test_tracking(self):
        d = self.hub(tracking="psn").desk
        pos = chunk(0, struct.pack("<3f", 1, 2.5, -3))
        d.psn(chunk(0x6755, chunk(0, bytes(12)) + chunk(1, chunk(7, pos, True), True), True), DESK)
        d.psn(chunk(0x6756, chunk(2, chunk(7, chunk(0, b"Singer"), True), True), True), DESK)
        self.assertEqual(d.event()["trackers"], {"7": [1, 2.5, -3]})
        self.assertEqual(d.info()["trackers"], [{"id": "7", "name": "Singer"}])
        table = desk_input.Tuio()
        self.assertIsNone(table.feed([("/other", [1])]))
        self.assertEqual(table.feed([("/tuio/2Dobj", ["alive", 4]), ("/tuio/2Dobj", ["set", 4, 12, 0.25, 0.5, 0, 0, 0, 0, 0, 0]),
                                     ("/tuio/2Dcur", ["set", 9, 0.1, 0.9, 0, 0, 0])]), {"marker12": (0.25, 0.5), "finger1": (0.1, 0.9)})
        self.assertEqual(table.feed([("/tuio/2Dobj", ["alive"])]), {"finger1": (0.1, 0.9)})


class LightDeviceTest(unittest.TestCase):
    def test_openrgb_fills_device_after_device(self):
        text = lambda t: struct.pack("<H", len(t) + 1) + t.encode() + b"\0"

        def controller(name, leds):
            body = struct.pack("<i", 0) + text(name) + text("d") * 4 + struct.pack("<Hi", 1, 0)
            body += text("Direct") + struct.pack("<i8IH", 0, *([0] * 8), 1) + bytes(4)
            body += struct.pack("<H", 1) + text("Zone") + struct.pack("<iIIIH", 0, 0, 9, leds, 0)
            body += struct.pack("<H", leds) + (text("Key") + bytes(4)) * leds + struct.pack("<H", 0)
            return struct.pack("<I", len(body) + 4) + body

        self.assertEqual(light_devices.openrgb_controller(controller("Keyboard", 5)), ("Keyboard", 5))
        got, done = [], threading.Event()
        server = socket.create_server(("127.0.0.1", 0))
        self.addCleanup(server.close)

        def serve():
            conn, _ = server.accept()
            f = conn.makefile("rb")
            with conn, f:
                while head := f.read(16):
                    device, kind, size = struct.unpack("<4xIII", head)
                    body = f.read(size)
                    if kind == 0:
                        conn.sendall(light_devices.openrgb_packet(0, 0, struct.pack("<I", 2)))
                    elif kind == 1:
                        conn.sendall(light_devices.openrgb_packet(device, 1, controller("D", 2)))
                    elif kind == 1050:
                        got.append((device, body))
                        if len(got) == 2:
                            done.set()

        threading.Thread(target=serve, daemon=True).start()
        rgb = light_devices.OpenRgb()
        self.addCleanup(rgb.close)
        with mock.patch.object(light_devices, "OPENRGB_PORT", server.getsockname()[1]):
            self.assertEqual(rgb.send("127.0.0.1", [(3, bytes(range(1, 10)))]), "")
        self.assertTrue(done.wait(3))
        self.assertEqual(got, [(0, struct.pack("<IH", 14, 2) + b"\1\2\3\0\4\5\6\0"), (1, struct.pack("<IH", 14, 2) + b"\7\x08\x09\0\0\0\0\0")])

    def test_hue_pairs_and_sends_the_furthest_colour_first(self):
        calls = []

        def request(host, method, path, body=None):
            calls.append((method, path, body))
            if path == "/api":
                return [{"success": {"username": "abcdefgh1234"}}] if len(calls) > 1 else [{"error": {"type": 101}}]
            if method == "GET":
                return {"10": {"state": {"xy": [0, 0]}}, "2": {"state": {"xy": [0, 0]}}, "3": {"state": {"bri": 1}}}
            return [{"success": {}}]

        hue = light_devices.Hue(request)
        hue.RATE = 0.01
        self.addCleanup(hue.close)
        self.assertIn("round button", hue.pair("h")["error"])
        self.assertEqual(hue.pair("h")["key"], "abcdefgh1234")
        self.assertIn("Pair", hue.send("h", "", []))
        self.assertEqual(hue.send("h", "key12345", [(0, b"\xff\0\0\0\0\0")]), "")
        for _ in range(200):
            if len(calls) >= 5:
                break
            time.sleep(0.01)
        puts = {path: body for method, path, body in calls if method == "PUT"}
        self.assertEqual(puts["/api/key12345/lights/10/state"]["on"], False)
        red = puts["/api/key12345/lights/2/state"]
        self.assertEqual((red["bri"], red["xy"]), (254, [0.6401, 0.33]))
        time.sleep(0.1)
        self.assertEqual(len(calls), 5, "colours that did not change are not sent again")

    def test_wled_sound(self):
        packet = light_devices.wled_sound_packet(0.5, [1, 0.5], True, 440, 258)
        self.assertEqual(len(packet), 44)
        self.assertEqual(struct.unpack("<6s2xffBB16sHff", packet), (b"00002\0", 127.5, 127.5, 1, 2, b"\xff\x80" + bytes(14), 0, 4080, 440))
        hub = bridge.Hub(4863)
        self.addCleanup(hub.close)
        self.assertFalse(hub.send_wled_sound([]))
        self.assertTrue(json.dumps(hub.info()))
        self.assertNotIn("hueKey", hub.info()["dmx"])


if __name__ == "__main__":
    unittest.main()
