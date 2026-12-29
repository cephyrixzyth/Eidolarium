"""Open Media Transport in and out (omt_link.py), with its library faked.

Run with  python3 -m unittest tests/test_omt_link.py
"""
import ctypes
import pathlib
import struct
import sys
import tempfile
import time
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

import omt_link  # noqa: E402


class FakeOmt:
    def __init__(self, codec=omt_link.CODEC_BGRA, height=2, flags=0, space=0):
        self.codec, self.height, self.flags, self.space = codec, height, flags, space
        self.created, self.destroyed, self.tallies, self.sent = [], 0, [], []
        self.watchers = 1
        for name in omt_link.PROTOTYPES:
            if not hasattr(self, name):
                setattr(self, name, mock.Mock(return_value=0))

    def omt_discovery_getaddresses(self, count):
        self.names = (ctypes.c_char_p * 2)(b"STUDIO (Cam)", b"LAPTOP (vMix)")
        count._obj.value = 2
        return self.names

    def omt_receive_create(self, source, types, wanted, flags):
        self.created.append((source, types, wanted, flags))
        return 5

    def omt_receive_destroy(self, recv):
        self.destroyed += 1

    def omt_receive_settally(self, recv, tally):
        self.tallies.append((tally._obj.preview, tally._obj.program))

    def omt_receive(self, recv, types, timeout):
        time.sleep(0.01)
        if types == omt_link.FRAME_AUDIO:
            self.data = (ctypes.c_float * 4)(0.25, 0.5, -0.25, -0.5)
            self.frame = omt_link.OmtFrame(type=types, sample_rate=48000, channels=2, samples=2, data=ctypes.addressof(self.data))
            return ctypes.pointer(self.frame)
        uyvy = self.codec == omt_link.CODEC_UYVY and self.created[-1][2] != omt_link.WANT_BGRA
        # Two pixels a row and four bytes of padding.
        row = bytes((100, 16, 200, 17)) if uyvy else bytes((1, 2, 3, 9)) * 2
        self.data = ctypes.create_string_buffer((row + b"\0" * 4) * self.height)
        self.frame = omt_link.OmtFrame(
            type=types, codec=omt_link.CODEC_UYVY if uyvy else omt_link.CODEC_BGRA, width=2, height=self.height,
            stride=len(row) + 4, flags=self.flags, color_space=self.space, data=ctypes.addressof(self.data))
        return ctypes.pointer(self.frame)

    def omt_send_create(self, name, quality):
        return None if name == b"Taken" else 8

    def omt_send_connections(self, sender):
        return self.watchers

    def omt_send_gettally(self, sender, timeout, tally):
        tally._obj.program = 1
        return 1

    def omt_send(self, sender, frame):
        f = frame._obj
        self.sent.append((f.codec, f.width, f.height, f.stride, f.flags, f.frame_rate_n, f.timestamp, ctypes.string_at(f.data, f.length)))
        return f.length


class OmtTests(unittest.TestCase):
    def receiver(self, fake, **options):
        omt = omt_link.OmtInput(loader=lambda: (fake, ""), idle=0.3, **options)
        self.addCleanup(omt.close)
        return omt

    def test_the_frame_is_laid_out_as_in_the_library(self):
        self.assertEqual(ctypes.sizeof(omt_link.OmtFrame), 112)
        self.assertEqual((omt_link.OmtFrame.timestamp.offset, omt_link.OmtFrame.codec.offset, omt_link.OmtFrame.data.offset), (8, 16, 64))
        self.assertEqual((omt_link.CODEC_BGRA, omt_link.CODEC_UYVY), (0x41524742, 0x59565955))

    def test_pictures_arrive_as_rgba_without_padding(self):
        fake = FakeOmt()
        omt = self.receiver(fake)
        omt.on_air = True
        self.assertEqual(omt.sources(), ["LAPTOP (vMix)", "STUDIO (Cam)"])
        seq, width, height, data = omt.latest("STUDIO (Cam)", wait=2)
        self.assertEqual((width, height, bytes(data)), (2, 2, bytes((3, 2, 1, 255)) * 4))
        self.assertGreater(omt.latest("STUDIO (Cam)", after=seq, wait=2)[0], seq)
        self.assertEqual(fake.created, [(b"STUDIO (Cam)", omt_link.FRAME_VIDEO, omt_link.WANT_BGRA, 0)])
        self.assertEqual(fake.tallies, [(0, 1)])
        omt.close()
        self.assertEqual(fake.destroyed, 1)

    def test_transparency_is_kept_where_the_source_has_it(self):
        self.assertEqual(bytes(self.receiver(FakeOmt(flags=omt_link.FLAG_ALPHA)).latest("A", wait=2)[3][:4]), bytes((3, 2, 1, 9)))

    def test_pages_that_can_show_yuv_get_it_for_hd_colours_only(self):
        fake = FakeOmt(omt_link.CODEC_UYVY, height=720)
        width, height, data = self.receiver(fake).latest("A", wait=2, yuv=True)[1:]
        self.assertEqual((width, height, data[:2], data[1440:1441], data[-1:]), (2, 720, bytes((16, 17)), bytes((100,)), bytes((200,))))
        self.assertEqual(len(data), 2 * 720 * 2)
        small = FakeOmt(omt_link.CODEC_UYVY, height=480)
        width, height, data = self.receiver(small).latest("A", wait=2, yuv=True)[1:]
        self.assertEqual(len(data), 2 * 480 * 4)
        self.assertEqual([c[2] for c in small.created], [omt_link.WANT_UYVY_OR_BGRA, omt_link.WANT_BGRA])

    def test_sound(self):
        fake = FakeOmt()
        seq, rate, channels, data = self.receiver(fake, audio=True).latest("A", wait=2)
        self.assertEqual((rate, channels, struct.unpack("<4f", data)), (48000, 2, (0.25, 0.5, -0.25, -0.5)))
        self.assertEqual(fake.created[0][1], omt_link.FRAME_AUDIO)

    def test_sending(self):
        fake = FakeOmt()
        out = omt_link.OmtOutput(loader=lambda: (fake, ""))
        self.assertTrue(out.open("Eidolarium"))
        frame = bytearray((1, 2, 3, 4) * 6)
        out.send(frame, 3, 2, 29.97)
        out.options({"alpha": True})
        out.send(frame, 3, 2, 30)
        first, second = fake.sent
        self.assertEqual(first[:6], (omt_link.CODEC_BGRA, 3, 2, 12, 0, 29970))
        self.assertEqual(first[7], bytes((3, 2, 1, 4)) * 6)
        self.assertEqual(bytes(frame[:4]), bytes((1, 2, 3, 4)), "the other outputs still get the frame as it was")
        self.assertEqual(second[4], omt_link.FLAG_ALPHA)
        self.assertGreaterEqual(second[6], first[6])
        self.assertEqual((out.receivers, out.tally), (1, "program"))
        out.close()
        fake.omt_send_destroy.assert_called_once_with(8)
        self.assertFalse(out.open("Taken"))
        self.assertIn("Taken", out.error)

    def test_nothing_is_encoded_while_nobody_watches(self):
        fake = FakeOmt()
        fake.watchers = 0
        out = omt_link.OmtOutput(loader=lambda: (fake, ""))
        out.open("Eidolarium")
        out.send(bytearray(16), 2, 2, 30)
        self.assertEqual(fake.sent, [])

    def test_finding_the_library(self):
        loaded = []

        def load(path):
            loaded.append(pathlib.Path(path).name)
            if "missing" in path:
                raise OSError(path)
            return mock.Mock()

        with tempfile.TemporaryDirectory() as folder:
            (pathlib.Path(folder) / "libvmx.so").write_bytes(b"")
            here = str(pathlib.Path(folder) / "libomt.so")
            library = omt_link.Library(lambda: [("missing/libomt.so", False), (here, True)], load, "linux")
            lib, error = library()
            self.assertEqual((error, loaded), ("", ["libomt.so", "libvmx.so", "libomt.so"]))
            self.assertIs(library()[0], lib)
            lib.omt_setloggingfilename.assert_called_once_with(None)
            with mock.patch.object(omt_link, "AVAHI_SOCKETS", ()):
                # Without Avahi the library as published would take the launcher down with it.
                self.assertEqual(omt_link.Library(lambda: [(here, False)], load, "linux")(), (None, omt_link.NO_AVAHI))
                served = omt_link.Library(lambda: [(here, False)], load, "linux")
                served.use_discovery_server("10.0.0.5:6399")
                self.assertEqual(served()[1], "")
                served()[0].omt_settings_set_string.assert_called_once_with(b"DiscoveryServer", b"omt://10.0.0.5:6399")
                self.assertEqual(omt_link.Library(lambda: [(here, False)], load, "win32")()[1], "")
        self.assertIn("cyomtlib", omt_link.Library(lambda: [("missing/x", False)], load)()[1])
        for wrong in ("", "10.0.0.5", "a b:1", "host:0", "x@host:1"):
            with self.assertRaises(ValueError):
                omt_link.Library().use_discovery_server(wrong)


if __name__ == "__main__":
    unittest.main()
