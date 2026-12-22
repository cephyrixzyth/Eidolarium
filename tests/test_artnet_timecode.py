"""Art-Net timecode in the launcher. Run with  python3 -m unittest tests/test_artnet_timecode.py"""
import pathlib
import socket
import sys
import time
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import bridge  # noqa: E402
import desk_input  # noqa: E402


def packet(hours, minutes, seconds, frames, kind):
    return b"Art-Net\0" + b"\x00\x97" + b"\x00\x0e" + b"\x00\x00" + bytes((frames, seconds, minutes, hours, kind))


class ArtnetTimecodeTest(unittest.TestCase):
    def test_reads_timecode_and_nothing_else(self):
        self.assertEqual(bridge.parse_artnet_timecode(packet(1, 2, 3, 4, 1)), (1, 2, 3, 4, 1))
        self.assertIsNone(bridge.parse_artnet_timecode(packet(1, 2, 3, 25, 1)))
        self.assertIsNone(bridge.parse_artnet_timecode(packet(1, 2, 3, 4, 9)))
        self.assertIsNone(bridge.parse_artnet_timecode(packet(1, 2, 3, 4, 1)[:18]))
        self.assertIsNone(bridge.parse_artnet_timecode(bridge.artnet_packet(0, bytes(512))))

    def test_listens_only_while_it_is_on(self):
        hub = bridge.Hub(4863)
        self.addCleanup(hub.close)
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.addCleanup(probe.close)
        probe.bind(("127.0.0.1", 0))
        with mock.patch.object(desk_input, "ARTNET_PORT", 0):
            hub.configure({"timecode": {"artnet": True}})
        port = hub.desk.socks["artnet"][0].getsockname()[1]
        probe.sendto(packet(10, 0, 5, 12, 3), ("127.0.0.1", port))
        for _ in range(100):
            if hub.timecode_version:
                break
            time.sleep(0.02)
        self.assertEqual(hub.timecode_event(), {"kind": "timecode", "hours": 10, "minutes": 0, "seconds": 5, "frames": 12, "type": 3})
        self.assertTrue(hub.info()["timecode"]["last"].startswith("10:00:05:12 from 127.0.0.1"))
        hub.configure({"timecode": {"artnet": False}})
        self.assertEqual(hub.desk.socks, {})


if __name__ == "__main__":
    unittest.main()
