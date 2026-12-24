"""NDI input through the launcher (video_in.py), with the NDI runtime faked.

Run with  python3 -m unittest tests/test_video_in.py
"""
import ctypes
import pathlib
import struct
import sys
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import video_in  # noqa: E402


class FakeNdiReceive:
    """Two sources; each capture returns a 3x2 frame whose rows are padded to 16 bytes."""

    def __init__(self, names=(b"STUDIO (Cam 1)", b"LAPTOP (Resolume)")):
        self.names = names
        self.created = []
        self.destroyed = 0
        self.freed = 0
        self.buffers = []
        self.shade = 0

    def NDIlib_initialize(self):
        return True

    def NDIlib_find_create_v2(self, create):
        return 1

    def NDIlib_find_destroy(self, finder):
        pass

    def NDIlib_find_get_current_sources(self, finder, count):
        self.sources = (video_in.NdiSource * len(self.names))(*[video_in.NdiSource(n, None) for n in self.names])
        count._obj.value = len(self.names)
        return self.sources

    def NDIlib_recv_create_v3(self, create):
        c = create._obj
        self.created.append((c.source_to_connect_to.p_ndi_name, c.color_format, c.bandwidth))
        return 7

    def NDIlib_recv_destroy(self, recv):
        self.destroyed += 1

    def NDIlib_recv_capture_v2(self, recv, video, audio, meta, timeout):
        time.sleep(0.01)
        self.shade = (self.shade + 1) % 250
        width, height, stride = 3, 2, 16
        data = bytearray(stride * height)
        for y in range(height):
            for x in range(width):
                data[y * stride + x * 4:y * stride + x * 4 + 4] = bytes((self.shade, x, y, 255))
        buf = (ctypes.c_uint8 * len(data)).from_buffer(data)
        self.buffers.append((data, buf))
        v = video._obj
        v.xres, v.yres, v.line_stride_in_bytes = width, height, stride
        v.p_data = ctypes.cast(buf, ctypes.POINTER(ctypes.c_uint8))
        return video_in.NDI_FRAME_VIDEO

    def NDIlib_recv_free_video_v2(self, recv, video):
        self.freed += 1


class VideoInTests(unittest.TestCase):
    def test_audio_backlog_is_joined_by_channel_without_mixing_formats(self):
        ndi = video_in.NdiInput(audio=True)
        ndi.frames.extend([
            (1, 48000, 2, struct.pack("<2f", 0.25, -0.25)),
            (2, 48000, 2, struct.pack("<2f", 0.5, -0.5)),
            (3, 44100, 1, struct.pack("<f", 0.75)),
        ])
        seq, rate, channels, data = ndi._audio_since(0)
        self.assertEqual((seq, rate, channels), (2, 48000, 2))
        self.assertEqual(struct.unpack("<4f", data), (0.25, 0.5, -0.25, -0.5))

    def test_audio_only_copies_padded_planes_and_frees_native_frames(self):
        class FakeAudio(FakeNdiReceive):
            def NDIlib_recv_capture_v2(self, recv, video, audio, meta, timeout):
                self.assert_audio_only = video is None and audio is not None
                time.sleep(0.01)
                data = (ctypes.c_float * 6)(0.25, 0.5, 99, -0.25, -0.5, 99)
                self.buffers.append(data)
                frame = audio._obj
                frame.sample_rate, frame.no_channels, frame.no_samples = 48000, 2, 2
                frame.channel_stride_in_bytes = 12
                frame.p_data = ctypes.cast(data, ctypes.POINTER(ctypes.c_float))
                return video_in.NDI_FRAME_AUDIO

            def NDIlib_recv_free_audio_v2(self, recv, audio):
                self.freed += 1

        fake = FakeAudio()
        ndi = video_in.NdiInput(loader=lambda: (fake, ""), idle=0.1, audio=True)
        self.addCleanup(ndi.close)
        seq, rate, channels, data = ndi.latest("STUDIO (Cam 1)", wait=2)
        self.assertEqual((rate, channels), (48000, 2))
        self.assertEqual(struct.unpack("<4f", data), (0.25, 0.5, -0.25, -0.5))
        self.assertEqual(fake.created[0][2], 10)
        self.assertTrue(fake.assert_audio_only)
        self.assertGreater(ndi.latest("STUDIO (Cam 1)", after=seq, wait=2)[0], seq)
        ndi.close()
        self.assertEqual(fake.freed, len(fake.buffers))

    def test_struct_layouts(self):
        ptr = ctypes.sizeof(ctypes.c_void_p)
        self.assertEqual(ctypes.sizeof(video_in.NdiSource), 2 * ptr)
        if ptr == 8:
            self.assertEqual(ctypes.sizeof(video_in.NdiRecvCreate), 40)

    def test_copy_rows_drops_padding(self):
        data = bytearray(b"ABCDEFGH" + b"xxxx" + b"IJKLMNOP" + b"yyyy")
        buf = (ctypes.c_uint8 * len(data)).from_buffer(data)
        out = video_in.copy_rows(ctypes.cast(buf, ctypes.POINTER(ctypes.c_uint8)), 2, 2, 12)
        self.assertEqual(bytes(out), b"ABCDEFGHIJKLMNOP")

    def test_yuv_planes_drop_padding(self):
        data = bytearray(b"UYVYuyvy" + b"xx" + b"1234abcd" + b"zz")
        buf = (ctypes.c_uint8 * len(data)).from_buffer(data)
        out = video_in.copy_planes(ctypes.cast(buf, ctypes.POINTER(ctypes.c_uint8)), 4, 2, 10)
        self.assertEqual(bytes(out), b"YYyy" + b"24bd" + b"Uu" + b"1a" + b"Vv" + b"3c")

    def test_yuv_only_while_every_page_can_show_it(self):
        class Yuv(FakeNdiReceive):
            def NDIlib_recv_capture_v2(self, recv, video, audio, meta, timeout):
                if self.created[-1][1] != video_in.NDI_COLOR_UYVY_RGBA:
                    return super().NDIlib_recv_capture_v2(recv, video, audio, meta, timeout)
                time.sleep(0.01)
                data = bytearray(b"UYVY" * 2)
                buf = (ctypes.c_uint8 * len(data)).from_buffer(data)
                self.buffers.append((data, buf))
                v = video._obj
                v.xres, v.yres, v.line_stride_in_bytes, v.FourCC = 2, 2, 4, video_in.NDI_FOURCC_UYVY
                v.p_data = ctypes.cast(buf, ctypes.POINTER(ctypes.c_uint8))
                return video_in.NDI_FRAME_VIDEO

        fake = Yuv()
        ndi = video_in.NdiInput(loader=lambda: (fake, ""), idle=0.5)
        seq, width, height, frame = ndi.latest("STUDIO (Cam 1)", wait=2, yuv=True)
        self.assertEqual((width, height, bytes(frame)), (2, 2, b"YYYYUUVV"))
        # A page that needs RGBA gets RGBA, and so does everyone while it watches.
        seq, width, height, frame = ndi.latest("STUDIO (Cam 1)", after=seq, wait=2)
        self.assertEqual(len(frame), width * height * 4)
        seq, width, height, frame = ndi.latest("STUDIO (Cam 1)", after=seq, wait=2, yuv=True)
        self.assertEqual(len(frame), width * height * 4)
        deadline = time.monotonic() + 3
        while len(frame) != width * height * 2 and time.monotonic() < deadline:
            seq, width, height, frame = ndi.latest("STUDIO (Cam 1)", after=seq, wait=2, yuv=True)
        self.assertEqual(len(frame), width * height * 2)
        self.assertEqual(len(fake.created), 3)
        ndi.close()
        self.assertEqual(fake.freed, len(fake.buffers))

    def test_lists_sources_sorted(self):
        ndi = video_in.NdiInput(loader=lambda: (FakeNdiReceive(), ""))
        self.assertEqual(ndi.sources(), ["LAPTOP (Resolume)", "STUDIO (Cam 1)"])
        info = ndi.info()
        self.assertTrue(info["available"])
        self.assertEqual(info["watching"], "")
        ndi.close()

    def test_missing_runtime(self):
        ndi = video_in.NdiInput(loader=lambda: (None, "NDI runtime not found."))
        self.assertEqual(ndi.sources(), [])
        self.assertIsNone(ndi.latest("STUDIO (Cam 1)"))
        self.assertEqual(ndi.info(), {"available": False, "error": "NDI runtime not found.", "sources": [], "watching": ""})

    def test_receives_newest_frame_and_stops_when_idle(self):
        fake = FakeNdiReceive()
        ndi = video_in.NdiInput(loader=lambda: (fake, ""), idle=0.3)
        got = ndi.latest("STUDIO (Cam 1)", wait=2)
        self.assertIsNotNone(got)
        seq, width, height, frame = got
        self.assertEqual((width, height, len(frame)), (3, 2, 24))
        self.assertEqual(bytes(frame[4:8])[1:], bytes((1, 0, 255)))
        self.assertEqual(bytes(frame[12:16])[1:], bytes((0, 1, 255)))
        self.assertEqual(fake.created[0], (b"STUDIO (Cam 1)", video_in.NDI_COLOR_RGBX_RGBA, video_in.NDI_BANDWIDTH_HIGHEST))
        newer = ndi.latest("STUDIO (Cam 1)", after=seq, wait=2)
        self.assertGreater(newer[0], seq)
        self.assertIsNone(ndi.latest("STUDIO (Cam 1)", after=10 ** 9))
        # Switching to a preview of another source reconnects the receiver.
        ndi.latest("LAPTOP (Resolume)", preview=True, wait=2)
        self.assertEqual(fake.created[-1][::2], (b"LAPTOP (Resolume)", video_in.NDI_BANDWIDTH_LOWEST))
        self.assertEqual(ndi.info()["watching"], "LAPTOP (Resolume)")
        deadline = time.monotonic() + 3
        while ndi.thread and time.monotonic() < deadline:
            time.sleep(0.05)
        self.assertIsNone(ndi.thread)
        self.assertEqual(fake.destroyed, 2)
        self.assertEqual(fake.freed, len(fake.buffers))
        ndi.close()


if __name__ == "__main__":
    unittest.main()
