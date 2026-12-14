import struct
import unittest

from desktop_audio import DesktopAudio, planar_pcm


class DesktopAudioTests(unittest.TestCase):
    def test_multichannel_keeps_first_two_channels_in_planar_order(self):
        raw = struct.pack("<6f", .25, -.25, 9, .5, -.5, 9)
        self.assertEqual(struct.unpack("<4f", planar_pcm(raw, 3)), (.25, .5, -.25, -.5))

    def test_mono_passes_through_and_closed_source_never_starts(self):
        raw = struct.pack("<2f", .25, .5)
        self.assertEqual(planar_pcm(raw, 1), raw)
        audio = DesktopAudio()
        audio.close()
        self.assertIsNone(audio.latest("default", 0, False, 0.01))
        self.assertIsNone(audio.thread)
