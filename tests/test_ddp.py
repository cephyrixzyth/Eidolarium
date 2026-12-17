"""DDP output for WLED and other pixel controllers. Run with  python3 -m unittest tests/test_ddp.py"""
import pathlib
import struct
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import bridge  # noqa: E402


class DdpTest(unittest.TestCase):
    def test_packet_header(self):
        packet = bridge.ddp_packet(2, bytes(range(256)) * 3, sequence=17, push=True)
        self.assertEqual(packet[0], 0x41, "version 1 with push")
        self.assertEqual(packet[1], 1, "sequence is 4 bits")
        self.assertEqual(packet[2], 0x0B, "RGB, 8 bits a channel")
        self.assertEqual(packet[3], 1, "the default display")
        self.assertEqual(struct.unpack(">I", packet[4:8])[0], 1020, "universe 2 starts at LED 340")
        self.assertEqual(struct.unpack(">H", packet[8:10])[0], 510)
        self.assertEqual(len(packet), 10 + 510)
        self.assertEqual(bridge.ddp_packet(0, b"\x01", push=False)[0], 0x40)

    def test_hub_sends_ddp_with_push_on_the_last_universe(self):
        class Output:
            def __init__(self):
                self.sent = []

            def sendto(self, packet, target):
                self.sent.append((packet[0], struct.unpack(">I", packet[4:8])[0], target))

        hub = bridge.Hub(4863)
        self.addCleanup(hub.close)
        hub.configure({"dmx": {"protocol": "ddp", "host": "192.168.1.50"}})
        self.assertEqual(hub.dmx["protocol"], "ddp")
        out = Output()
        with patch.object(hub, "dmx_socket", return_value=(out, "")):
            result = hub.send_dmx([(0, b"\xff" * 510), (1, b"\x10" * 30)])
            self.assertTrue(result["ok"])
            self.assertEqual(out.sent, [(0x40, 0, ("192.168.1.50", 4048)), (0x41, 510, ("192.168.1.50", 4048))])
            hub.configure({"dmx": {"protocol": "ddp", "host": ""}})
            result = hub.send_dmx([(0, b"\xff")])
            self.assertFalse(result["ok"])
            self.assertIn("DDP needs", result["error"])


if __name__ == "__main__":
    unittest.main()
