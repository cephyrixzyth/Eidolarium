"""Capture the default Windows playback device while the studio requests it.

Windows itself hands over what a device plays (WASAPI loopback); it is asked with
ctypes, so nothing has to be installed."""

from array import array
import ctypes
import struct
import sys
import threading
import time

from win_com import Com, check, guid

ENUMERATOR, I_ENUMERATOR = "BCDE0395-E52F-467C-8E3D-C4579291692E", "A95664D2-9614-4F35-A746-DE8DB63617E6"
I_CLIENT, I_CAPTURE = "1CB9AD4C-DBFA-4C32-B178-C2F568A703B2", "C8ADBD64-E71E-48A0-A4DE-185C395CD317"
LOOPBACK, SILENT = 0x20000, 2
P, U32, I64 = ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int64


def read_format(raw):
    """(channels, rate, kind) of a WAVEFORMATEX; kind is an array type code."""
    tag, channels, rate, _, _, bits, extra = struct.unpack_from("<HHIIHHH", raw)
    if tag == 0xFFFE and extra >= 22:
        tag = struct.unpack_from("<I", raw, 24)[0]
    kind = {(3, 32): "f", (1, 16): "h", (1, 32): "i"}.get((tag, bits))
    if not kind or not 1 <= channels <= 32 or not 8000 <= rate <= 192000:
        raise OSError("The default Windows output has an unsupported audio format.")
    return channels, rate, kind


def as_floats(raw, kind):
    if kind == "f":
        return raw
    most = 32768 if kind == "h" else 2147483648
    return array("f", [v / most for v in array(kind, raw)]).tobytes()


class Loopback:
    """What the default output plays. Use and close it on one thread."""

    def __init__(self, ole=None):
        self.parts, self.started, self.ole = [], False, None
        if ole is None:
            if sys.platform != "win32":
                raise OSError("Computer output capture requires the Windows launcher. Select a loopback input device if available.")
            ole = ctypes.WinDLL("ole32")
        ole.CoCreateInstance.argtypes = [P, P, U32, P, P]
        ole.CoTaskMemFree.argtypes, ole.CoTaskMemFree.restype = [P], None
        ole.CoInitializeEx.argtypes = [P, U32]
        self.ready = ole.CoInitializeEx(None, 0) >= 0
        self.ole = ole
        try:
            made = P()
            check(ole.CoCreateInstance(ctypes.addressof(guid(ENUMERATOR)), None, 23, ctypes.addressof(guid(I_ENUMERATOR)), ctypes.addressof(made)))
            self.enumerator = self.keep(Com(made))
            device = self.keep(self.enumerator.get(4, (U32, U32), 0, 0))
            self.name = self.name_of(device)
            self.client = self.keep(device.get(3, (P, U32, P), ctypes.addressof(guid(I_CLIENT)), 23, None))
            mix = P()
            self.client.call(8, (P,), ctypes.addressof(mix))
            try:
                size = 18 + struct.unpack("<H", ctypes.string_at(mix.value + 16, 2))[0]
                self.channels, self.rate, self.kind = read_format(ctypes.string_at(mix, size))
                self.client.call(3, (U32, U32, I64, I64, P, P), 0, LOOPBACK, 2000000, 0, mix, None)
            finally:
                ole.CoTaskMemFree(mix)
            self.capture = self.keep(self.client.get(14, (P,), ctypes.addressof(guid(I_CAPTURE))))
            self.client.call(10)
            self.started = True
        except BaseException:
            self.close()
            raise

    def keep(self, part):
        self.parts.append(part)
        return part

    def name_of(self, device):
        text = P()
        device.call(5, (P,), ctypes.addressof(text))
        try:
            return ctypes.wstring_at(text)
        finally:
            self.ole.CoTaskMemFree(text)

    def moved(self):
        """Is another device the default one by now?"""
        device = self.enumerator.get(4, (U32, U32), 0, 0)
        try:
            return self.name_of(device) != self.name
        finally:
            device.release()

    def read(self):
        """All that was played since the last time, as 32-bit floats, channel after channel in each moment."""
        out = []
        data, frames, flags = P(), U32(), U32()
        while True:
            self.capture.call(5, (P,), ctypes.addressof(frames))
            if not frames.value:
                return b"".join(out)
            self.capture.call(3, (P, P, P, P, P), ctypes.addressof(data), ctypes.addressof(frames), ctypes.addressof(flags), None, None)
            size = frames.value * self.channels * (2 if self.kind == "h" else 4)
            try:
                out.append(as_floats(bytes(size) if flags.value & SILENT or not data else ctypes.string_at(data, size), self.kind))
            finally:
                self.capture.call(4, (U32,), frames.value)

    def close(self):
        if self.started:
            self.started = False
            try:
                self.client.call(11)
            except OSError:
                pass
        while self.parts:
            self.parts.pop().release()
        if self.ole and self.ready:
            self.ready = False
            self.ole.CoUninitialize()


def planar_pcm(raw, channels):
    if channels == 1:
        return raw
    samples = array("f")
    samples.frombytes(raw)
    return samples[::channels].tobytes() + samples[1::channels].tobytes()


class DesktopAudio:
    audio = True

    def __init__(self, opener=None):
        self.open = opener or Loopback
        self.condition = threading.Condition()
        self.thread = None
        self.closed = False
        self.wanted = 0
        self.frame = None
        self.seq = 0
        self.error = ""

    def latest(self, _source, after, _preview, wait):
        with self.condition:
            if self.closed:
                return None
            self.wanted = time.monotonic()
            if self.thread is None:
                self.frame = None
                self.error = ""
                self.thread = threading.Thread(target=self.capture, daemon=True)
                self.thread.start()
            self.condition.wait_for(
                lambda: self.closed or self.error or (self.frame and self.frame[0] > after), wait,
            )
            if not self.closed and self.frame and self.frame[0] > after:
                return self.frame
            return None

    def capture(self):
        stream = None
        try:
            stream = self.open()
            pending, last, looked, lost = [], time.monotonic(), time.monotonic(), 0
            while True:
                with self.condition:
                    if self.closed or time.monotonic() - self.wanted >= 2:
                        break
                now = time.monotonic()
                try:
                    part = stream.read()
                    moved = now - looked >= 1 and stream.moved()
                    lost = 0
                except OSError:
                    # The device was unplugged or its settings changed: go on with the default one.
                    part, moved, lost = b"", True, lost + 1
                    if lost > 5:
                        raise
                if now - looked >= 1:
                    looked = now
                if moved:
                    stream.close()
                    for left in range(4, -1, -1):
                        # Windows may need a moment to name the next device.
                        if lost:
                            time.sleep(0.2)
                        try:
                            stream = self.open()
                            break
                        except OSError:
                            lost = lost or 1
                            if not left:
                                raise
                    pending = []
                    continue
                if part:
                    pending.append(planar_pcm(part, stream.channels))
                count = min(2, stream.channels)
                if pending and now - last >= 0.02 or now - last >= 0.04:
                    # Windows sends nothing while nothing plays.
                    pending = pending or [bytes(stream.rate // 25 * count * 4)]
                    payload = b"".join(part[len(part) * ch // count:len(part) * (ch + 1) // count] for ch in range(count) for part in pending)
                    pending, last = [], now
                    with self.condition:
                        self.seq += 1
                        self.frame = self.seq, stream.rate, count, payload
                        self.condition.notify_all()
                time.sleep(0.005)
        except (OSError, LookupError, ValueError) as exc:
            with self.condition:
                self.error = "Computer audio: " + str(exc)
        finally:
            if stream:
                stream.close()
            with self.condition:
                self.thread = None
                self.condition.notify_all()

    def close(self):
        with self.condition:
            self.closed = True
            self.condition.notify_all()
