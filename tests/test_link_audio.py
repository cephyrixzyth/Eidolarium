"""Audio channels from an Ableton Link session (link_audio.py).

The packets follow the layout that Ableton's own Link library sends.
"""
import array
import pathlib
import socket
import struct
import sys
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import link_audio  # noqa: E402
from fixtures.link_peer import LinkPeer, audio  # noqa: E402


def free_udp_port():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def until(test, seconds=5):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        got = test()
        if got:
            return got
        time.sleep(0.02)
    return test()


class PacketTests(unittest.TestCase):
    def test_audio_is_read_in_network_order(self):
        key, count, rate, channels, samples = link_audio.parse_audio(audio(b"CHANNEL1", 7, [1, -2, 300, -32768]))
        self.assertEqual((key, count, rate, channels), (b"CHANNEL1", 7, 44100, 2))
        self.assertEqual(list(samples), [1, -2, 300, -32768])
        self.assertEqual(struct.unpack("<4f", link_audio.planar(samples, 2)), (1 / 32768, 300 / 32768, -2 / 32768, -1.0))

    def test_broken_audio_is_refused(self):
        good = audio(b"CHANNEL1", 1, [1, 2, 3, 4])
        for bad in (good[:-1], good + b"\0", good[:30], b"", audio(b"CHANNEL1", 1, [1, 2], codec=9), audio(b"CHANNEL1", 1, [1, 2], rate=5),
                    good[:16] + b"\xff\xff\xff\xff" + good[20:]):
            with self.assertRaises((ValueError, struct.error)):
                link_audio.parse_audio(bad)

    def test_names_are_cleaned_and_other_messages_ignored(self):
        name = "Dr\nums ü".encode()
        payload = link_audio.entry(b"auca", struct.pack(">II", 1, len(name)) + name + b"CHANNEL1")
        self.assertEqual(link_audio.parse_announcement(payload)["channels"], [(b"CHANNEL1", "Dr ums ü")])
        with self.assertRaises(ValueError):
            link_audio.parse_announcement(link_audio.entry(b"auca", struct.pack(">II", 1, 900) + name))
        self.assertIsNone(link_audio.parse_message(b"_asdp_v\x01" + bytes(20)))
        self.assertIsNone(link_audio.parse_message(link_audio.AUDIO_MAGIC + b"\x01\x05\x00\x09" + bytes(8)))

    def test_channels_with_one_name_are_told_apart(self):
        hub = link_audio.LinkAudio()
        hub.channels = {k: {"peer": "Live", "name": "Drums"} for k in (b"2", b"1")}
        self.assertEqual(hub.labels(), {"Live: Drums": b"1", "Live: Drums (2)": b"2"})


class SessionTests(unittest.TestCase):
    def setUp(self):
        port = free_udp_port()
        self.hub = link_audio.LinkAudio(port=port, addresses=[], idle=1)
        self.addCleanup(self.hub.close)
        self.peer = LinkPeer(port)
        self.addCleanup(self.peer.close)

    def hear(self, source, seconds):
        seq, out, end = 0, array.array("f"), time.monotonic() + seconds
        while time.monotonic() < end:
            got = self.hub.latest(source, seq, False, 0.1)
            if got:
                seq, self.rate, channels, pcm = got
                part = array.array("f", pcm)
                out.extend(part[:len(part) // channels])
        return out

    def test_a_channel_is_found_played_and_let_go(self):
        self.assertEqual(self.hub.info()["sources"], [])
        self.assertEqual(until(lambda: self.hub.info()["sources"]), ["Test set: Bass", "Test set: Drums"])
        # It joins under its own name, in the same session.
        self.assertEqual((self.peer.heard["name"], self.peer.heard["session"], self.peer.heard["channels"]), ("Eidolarium", b"SESSION1", []))
        heard = self.hear("Test set: Drums", 1.5)
        self.assertEqual((self.peer.asked, self.rate), (b"CHANNEL1", 44100))
        self.assertGreater(len(heard), 44100)
        self.assertAlmostEqual(max(heard), 12000 / 32768, places=2)
        # No samples are missing: a tone without a gap never jumps.
        self.assertLess(max(abs(a - b) for a, b in zip(heard, heard[1:])), 0.01)
        self.assertGreater(self.peer.pongs, 0)
        # Another channel, then a set that has stopped: silence, not the end of the input.
        self.hear("Test set: Bass", 0.5)
        self.assertEqual((self.peer.asked, self.peer.stops), (b"CHANNEL2", 1))
        self.peer.playing = False
        self.hear("Test set: Bass", 0.3)
        quiet = self.hear("Test set: Bass", 0.5)
        self.assertGreater(len(quiet), 8000)
        self.assertEqual(max(map(abs, quiet[-4000:])), 0)
        # A channel that is taken away goes from the list.
        self.peer.bye(b"CHANNEL2")
        self.assertEqual(until(lambda: self.hub.info()["sources"] == ["Test set: Drums"]), True)
        # When nobody asks any more, it leaves the session.
        self.assertTrue(until(lambda: self.hub.thread is None, 4))
        self.assertEqual(self.peer.stops, 2)


if __name__ == "__main__":
    unittest.main()
