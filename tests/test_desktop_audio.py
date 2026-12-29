import struct
import sys
import time
import unittest

from desktop_audio import DesktopAudio, Loopback, as_floats, planar_pcm, read_format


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

    def test_formats(self):
        plain = struct.pack("<HHIIHHH", 3, 2, 48000, 384000, 8, 32, 0)
        self.assertEqual(read_format(plain), (2, 48000, "f"))
        extended = struct.pack("<HHIIHHHHI", 0xFFFE, 8, 44100, 0, 16, 16, 22, 16, 0) + struct.pack("<I", 1) + bytes(12)
        self.assertEqual(read_format(extended), (8, 44100, "h"))
        with self.assertRaisesRegex(OSError, "unsupported"):
            read_format(struct.pack("<HHIIHHH", 1, 2, 48000, 0, 6, 24, 0))
        self.assertEqual(struct.unpack("<2f", as_floats(struct.pack("<2h", 16384, -32768), "h")), (0.5, -1))

    def test_silence_a_new_default_device_and_a_lost_one(self):
        made = []

        class Stream:
            channels = 2

            def __init__(self):
                made.append(self)
                self.rate = 48000 if len(made) == 1 else 44100
                self.closed = False
                self.reads = 0

            def read(self):
                self.reads += 1
                if len(made) == 1 and self.reads == 1:
                    return struct.pack("<4f", 1, 2, 3, 4)
                if len(made) == 2 and self.reads == 2:
                    raise OSError("gone")
                return b""

            def moved(self):
                return len(made) == 1

            def close(self):
                self.closed = True

        audio = DesktopAudio(Stream)
        self.addCleanup(audio.close)
        first = audio.latest("default", 0, False, 2)
        self.assertEqual(first[1:3], (48000, 2))
        self.assertEqual(struct.unpack("<4f", first[3]), (1, 3, 2, 4))
        silent = audio.latest("default", first[0], False, 2)
        self.assertEqual(silent[3], bytes(48000 // 25 * 8))
        end, seq = time.monotonic() + 4, silent[0]
        while len(made) < 3 and time.monotonic() < end:
            seq = (audio.latest("default", seq, False, 0.5) or (seq,))[0]
        self.assertEqual((len(made), made[0].closed, made[1].closed, audio.error), (3, True, True, ""))

    def test_a_device_that_does_not_come_back(self):
        def opener():
            raise OSError("no device")
        audio = DesktopAudio(opener)
        self.assertIsNone(audio.latest("default", 0, False, 1))
        self.assertEqual(audio.error, "Computer audio: no device")

    @unittest.skipIf(sys.platform == "win32", "Windows can")
    def test_other_systems_say_so(self):
        with self.assertRaisesRegex(OSError, "Windows launcher"):
            Loopback()
