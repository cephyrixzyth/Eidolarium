"""Bring NDI video and audio from the network into the studio.

The launcher finds NDI sources and receives one of them through the NDI runtime
library that NDI Tools installs (loaded with ctypes, like video_out.py). The
studio page pulls raw pictures from /api/video-in/frame for camera layers (RGBA,
or YUV 4:2:2 at half the size when the page can show it) or planar PCM from /api/audio-in/frame for the audio analyser.

The receiver starts when the studio asks for a source's frames and stops by
itself a few seconds after the studio stops asking.
"""
import ctypes
import threading
import time
from collections import deque

from video_out import NdiTally, NdiVideoFrame, fourcc, ndi_library_candidates

NDI_FRAME_NONE = 0
NDI_FRAME_VIDEO = 1
NDI_FRAME_AUDIO = 2
NDI_COLOR_RGBX_RGBA = 2
NDI_COLOR_UYVY_RGBA = 3  # UYVY, or RGBA for a source with transparency.
NDI_FOURCC_UYVY = fourcc(b"UYVY")
NDI_BANDWIDTH_LOWEST = 0
NDI_BANDWIDTH_AUDIO_ONLY = 10
NDI_BANDWIDTH_HIGHEST = 100
IDLE_SECONDS = 5.0
MAX_SOURCES = 64


class NdiFindCreate(ctypes.Structure):
    _fields_ = [
        ("show_local_sources", ctypes.c_bool),
        ("p_groups", ctypes.c_char_p),
        ("p_extra_ips", ctypes.c_char_p),
    ]


class NdiSource(ctypes.Structure):
    _fields_ = [
        ("p_ndi_name", ctypes.c_char_p),
        ("p_url_address", ctypes.c_char_p),
    ]


class NdiRecvCreate(ctypes.Structure):
    _fields_ = [
        ("source_to_connect_to", NdiSource),
        ("color_format", ctypes.c_int),
        ("bandwidth", ctypes.c_int),
        ("allow_video_fields", ctypes.c_bool),
        ("p_ndi_recv_name", ctypes.c_char_p),
    ]


class NdiAudioFrame(ctypes.Structure):
    _fields_ = [
        ("sample_rate", ctypes.c_int),
        ("no_channels", ctypes.c_int),
        ("no_samples", ctypes.c_int),
        ("timecode", ctypes.c_int64),
        ("p_data", ctypes.POINTER(ctypes.c_float)),
        ("channel_stride_in_bytes", ctypes.c_int),
        ("p_metadata", ctypes.c_char_p),
        ("timestamp", ctypes.c_int64),
    ]


def load_ndi_receive():
    """Return the NDI library with receive argument types set, or (None, reason)."""
    for name in ndi_library_candidates():
        try:
            lib = ctypes.CDLL(name)
        except OSError:
            continue
        try:
            lib.NDIlib_initialize.restype = ctypes.c_bool
            lib.NDIlib_find_create_v2.argtypes = [ctypes.POINTER(NdiFindCreate)]
            lib.NDIlib_find_create_v2.restype = ctypes.c_void_p
            lib.NDIlib_find_destroy.argtypes = [ctypes.c_void_p]
            lib.NDIlib_find_get_current_sources.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32)]
            lib.NDIlib_find_get_current_sources.restype = ctypes.POINTER(NdiSource)
            lib.NDIlib_recv_create_v3.argtypes = [ctypes.POINTER(NdiRecvCreate)]
            lib.NDIlib_recv_create_v3.restype = ctypes.c_void_p
            lib.NDIlib_recv_destroy.argtypes = [ctypes.c_void_p]
            lib.NDIlib_recv_capture_v2.argtypes = [ctypes.c_void_p, ctypes.POINTER(NdiVideoFrame),
                                                   ctypes.POINTER(NdiAudioFrame), ctypes.c_void_p, ctypes.c_uint32]
            lib.NDIlib_recv_capture_v2.restype = ctypes.c_int
            lib.NDIlib_recv_free_video_v2.argtypes = [ctypes.c_void_p, ctypes.POINTER(NdiVideoFrame)]
        except AttributeError:
            continue
        set_tally = getattr(lib, "NDIlib_recv_set_tally", None)
        if set_tally is not None:
            set_tally.argtypes = [ctypes.c_void_p, ctypes.POINTER(NdiTally)]
            set_tally.restype = ctypes.c_bool
        free_audio = getattr(lib, "NDIlib_recv_free_audio_v2", None)
        if free_audio is not None:
            free_audio.argtypes = [ctypes.c_void_p, ctypes.POINTER(NdiAudioFrame)]
            free_audio.restype = None
        return lib, ""
    return None, "NDI runtime not found. Install NDI Tools (ndi.video/tools) and restart Eidolarium."


def copy_rows(data, width, height, stride, pixel=4):
    """Copy a picture whose rows may be padded into a tight bytearray."""
    row = width * pixel
    if stride == row:
        return bytearray(ctypes.string_at(data, row * height))
    out = bytearray(row * height)
    base = ctypes.cast(data, ctypes.c_void_p).value
    for y in range(height):
        out[y * row:(y + 1) * row] = ctypes.string_at(base + y * stride, row)
    return out


def copy_planes(data, width, height, stride):
    """Copy a UYVY picture of even width as I422: all Y, then all U, then all V."""
    packed = copy_rows(data, width, height, stride, 2)
    return b"".join((packed[1::2], packed[0::4], packed[2::4]))


def copy_audio(audio):
    """Return tightly packed float32 planes for the first stereo pair, or mono."""
    return copy_sound(audio.p_data, audio.sample_rate, audio.no_channels, audio.no_samples, audio.channel_stride_in_bytes)


def copy_sound(data, rate, channels, samples, stride=0):
    size = samples * ctypes.sizeof(ctypes.c_float)
    stride = stride or size
    channels = min(channels, 2)
    if (not data or channels < 1 or not 8000 <= rate <= 192000 or not 0 < samples <= rate // 2
            or not size <= stride <= 1024 * 1024):
        return None
    base = ctypes.cast(data, ctypes.c_void_p).value
    return rate, channels, b"".join(ctypes.string_at(base + channel * stride, size) for channel in range(channels))


class NdiInput:
    """Discover sources and receive either video or audio in a separate session."""

    def __init__(self, loader=load_ndi_receive, idle=IDLE_SECONDS, *, audio=False):
        self.loader = loader
        self.idle = idle
        self.lib = None
        self.error = ""
        self.finder = None
        self.lock = threading.Condition()
        self.source = ""
        self.preview = False
        self.audio = audio
        self.frames = deque(maxlen=16 if audio else 1)
        self.seq = 0
        self.wanted = 0.0
        self.plain_wanted = -idle  # When a page that needs RGBA last asked.
        self.thread = None
        self.closed = False
        # Whether the audience can see this source now, for the red light on the camera.
        self.on_air = False

    def available(self):
        with self.lock:
            if self.closed:
                return False
            if self.lib is None and not self.error:
                self.lib, self.error = self.loader()
                if self.lib is not None:
                    self.error = self._refused(self.lib)
                    if self.error:
                        self.lib = None
            return self.lib is not None

    # What differs between NDI and other senders (omt_link.py): starting the library,
    # listing sources, and one receiver's life.

    label = "NDI"

    def _refused(self, lib):
        if not lib.NDIlib_initialize():
            return "This processor cannot run NDI."
        if self.audio and not hasattr(lib, "NDIlib_recv_free_audio_v2"):
            return "This NDI runtime does not support audio input."
        return ""

    def _connect(self, lib, source, preview, compact):
        bandwidth = NDI_BANDWIDTH_AUDIO_ONLY if self.audio else NDI_BANDWIDTH_LOWEST if preview else NDI_BANDWIDTH_HIGHEST
        return lib.NDIlib_recv_create_v3(ctypes.byref(NdiRecvCreate(
            NdiSource(source.encode("utf-8"), None), NDI_COLOR_UYVY_RGBA if compact else NDI_COLOR_RGBX_RGBA,
            bandwidth, False, b"Eidolarium")))

    def _disconnect(self, lib, recv):
        lib.NDIlib_recv_destroy(recv)

    def _tell(self, lib, recv, on_air):
        set_tally = getattr(lib, "NDIlib_recv_set_tally", None)
        if set_tally:
            set_tally(recv, ctypes.byref(NdiTally(on_air, False)))

    def sources(self):
        if not self.available():
            return []
        with self.lock:
            if self.closed:
                return []
            if self.finder is None:
                self.finder = self.lib.NDIlib_find_create_v2(ctypes.byref(NdiFindCreate(True, None, None)))
            if not self.finder:
                self.finder = None
                return []
            count = ctypes.c_uint32(0)
            found = self.lib.NDIlib_find_get_current_sources(self.finder, ctypes.byref(count))
            names = []
            for i in range(min(count.value, MAX_SOURCES)):
                name = found[i].p_ndi_name
                if name:
                    names.append(name.decode("utf-8", "replace"))
        return sorted(set(names))

    def info(self):
        return {"available": self.available(), "error": self.error, "sources": self.sources(),
                "watching": self.source if self.thread else ""}

    def compact(self):
        """Whether every page watching can show YUV 4:2:2."""
        return not self.audio and time.monotonic() - self.plain_wanted > self.idle

    def latest(self, source, after=0, preview=False, wait=0.0, yuv=False):
        """Return (seq, width, height, picture) or (seq, sample rate, channels, PCM).

        The picture is RGBA. With yuv, it may also be I422, which is half the size."""
        if not source or not self.available():
            return None
        with self.lock:
            if self.closed:
                return None
            requested = (source, preview)
            self.wanted = time.monotonic()
            if not yuv:
                self.plain_wanted = self.wanted
            if source != self.source or preview != self.preview or not self.thread:
                self.source, self.preview = source, preview
                self.frames.clear()
                self.lock.notify_all()
                if not self.thread:
                    self.thread = threading.Thread(target=self._loop, daemon=True)
                    self.thread.start()
            def usable():
                if not self.frames or self.seq <= after:
                    return False
                _, width, height, data = self.frames[-1]
                return self.audio or yuv or len(data) == width * height * 4

            def ready():
                return self.closed or requested != (self.source, self.preview) or usable()

            if wait > 0:
                self.lock.wait_for(ready, wait)
            if self.closed or requested != (self.source, self.preview) or not usable():
                return None
            if self.audio and after > 0:
                return self._audio_since(after)
            return self.frames[-1]

    def _audio_since(self, after):
        pending = [frame for frame in self.frames if frame[0] > after]
        _, rate, channels, _ = pending[0]
        planes = [[] for _ in range(channels)]
        size = 0
        for seq, frame_rate, frame_channels, pcm in pending:
            if (frame_rate, frame_channels) != (rate, channels):
                break
            stride = len(pcm) // channels
            if size and size + stride > rate:  # Up to 250 ms of float32 samples.
                break
            for channel, parts in enumerate(planes):
                parts.append(pcm[channel * stride:(channel + 1) * stride])
            size += stride
            last = seq
        return last, rate, channels, b"".join(part for parts in planes for part in parts)

    def _capture(self, lib, recv):
        if self.audio:
            audio = NdiAudioFrame()
            if lib.NDIlib_recv_capture_v2(recv, None, ctypes.byref(audio), None, 200) != NDI_FRAME_AUDIO:
                return None
            try:
                return copy_audio(audio)
            finally:
                lib.NDIlib_recv_free_audio_v2(recv, ctypes.byref(audio))
        video = NdiVideoFrame()
        if lib.NDIlib_recv_capture_v2(recv, ctypes.byref(video), None, None, 200) != NDI_FRAME_VIDEO:
            return None
        try:
            width, height = video.xres, video.yres
            if width > 1 and height > 0 and video.p_data and video.FourCC == NDI_FOURCC_UYVY:
                stride = video.line_stride_in_bytes or width * 2
                width -= width % 2
                return width, height, copy_planes(video.p_data, width, height, stride)
            if width > 0 and height > 0 and video.p_data:
                stride = video.line_stride_in_bytes or width * 4
                return width, height, copy_rows(video.p_data, width, height, stride)
        finally:
            lib.NDIlib_recv_free_video_v2(recv, ctypes.byref(video))

    def _loop(self):
        lib, recv, watching = self.lib, None, None
        told = None
        try:
            while not self.closed:
                with self.lock:
                    if time.monotonic() - self.wanted > self.idle:
                        break
                    want = (self.source, self.preview, self.compact())
                if want != watching:
                    if recv:
                        self._disconnect(lib, recv)
                    recv = self._connect(lib, *want)
                    watching, told = want, None
                    if not recv:
                        self.error = self.label + " could not receive " + want[0] + "."
                        with self.lock:
                            self.lock.wait_for(lambda: self.closed or want[:2] != (self.source, self.preview), 1)
                        watching = None
                        continue
                    self.error = ""
                on_air = self.on_air and not want[1]
                if not self.audio and on_air != told:
                    told = on_air
                    self._tell(lib, recv, on_air)
                frame = self._capture(lib, recv)
                if frame is None:
                    continue
                with self.lock:
                    if not self.closed and (self.source, self.preview) == watching[:2]:
                        self.seq += 1
                        self.frames.append((self.seq, *frame))
                        self.lock.notify_all()
        finally:
            if recv:
                self._disconnect(lib, recv)
            with self.lock:
                self.thread = None
                self.frames.clear()
                self.lock.notify_all()

    def close(self):
        with self.lock:
            self.closed = True
            worker = self.thread
            self.lock.notify_all()
            if self.finder and self.lib:
                self.lib.NDIlib_find_destroy(self.finder)
            self.finder = None
        if worker:
            worker.join(timeout=1)
