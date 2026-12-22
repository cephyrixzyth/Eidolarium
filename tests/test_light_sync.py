"""Frame sync and priority for lights. Run with  python3 -m unittest tests/test_light_sync.py"""
import pathlib
import struct
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import bridge  # noqa: E402


class LightSyncTest(unittest.TestCase):
    def send(self, **dmx):
        hub = bridge.Hub(4863)
        self.addCleanup(hub.close)
        hub.configure({"dmx": {"host": "127.0.0.1", "release": False, **dmx}})
        sock = mock.Mock()
        with mock.patch.object(hub, "dmx_socket", return_value=(sock, "")):
            self.assertTrue(hub.send_dmx([(1, b"\x01"), (2, b"\x02")])["ok"])
        return [call.args for call in sock.sendto.call_args_list]

    def test_sacn_frames_name_the_sync_universe_and_the_priority(self):
        packets = self.send(protocol="sacn", sync=True, priority=150)
        self.assertEqual(len(packets), 3)
        self.assertEqual(packets[0][0][108], 150)
        self.assertEqual(struct.unpack(">H", packets[0][0][109:111])[0], bridge.SACN_SYNC_UNIVERSE)
        sync = packets[2][0]
        self.assertEqual(len(sync), 49)
        self.assertEqual(struct.unpack(">H", sync[16:18])[0], 0x7000 | 33)
        self.assertEqual(struct.unpack(">I", sync[18:22])[0], 8)
        self.assertEqual(struct.unpack(">H", sync[38:40])[0], 0x7000 | 11)
        self.assertEqual(struct.unpack(">IBH", sync[40:47])[2], bridge.SACN_SYNC_UNIVERSE)

    def test_artnet_ends_a_frame_with_artsync(self):
        packets = self.send(protocol="artnet", sync=True)
        self.assertEqual(packets[-1][0], b"Art-Net\0\x00\x52\x00\x0e\x00\x00")
        self.assertEqual(len(self.send(protocol="artnet")), 2)
        self.assertEqual(len(self.send(protocol="ddp", sync=True)), 2)

    def test_a_wrong_priority_falls_back(self):
        self.assertEqual(self.send(protocol="sacn", priority=900)[0][0][108], 100)


if __name__ == "__main__":
    unittest.main()
