"""Capture the default Windows playback device while the studio requests it."""

from array import array
import sys
import threading
import time


def planar_pcm(raw, channels):
    if channels == 1:
        return raw
    samples = array("f")
    samples.frombytes(raw)
    return samples[::channels].tobytes() + samples[1::channels].tobytes()


class DesktopAudio:
    audio = True

    def __init__(self):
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
        try:
            if sys.platform != "win32":
                raise OSError("Computer output capture requires the Windows launcher. Select a loopback input device if available.")
            try:
                import pyaudiowpatch as portaudio
            except ImportError as exc:
                raise OSError("Install PyAudioWPatch with the launcher's Python, then try Computer audio again.") from exc
            with portaudio.PyAudio() as audio:
                device = audio.get_default_wasapi_loopback()
                rate = int(device["defaultSampleRate"])
                channels = int(device["maxInputChannels"])
                if channels < 1 or not 8000 <= rate <= 192000:
                    raise OSError("The default Windows output has an unsupported audio format.")
                frames = rate // 25
                pending = []
                channel_count = min(2, channels)

                def receive(raw, _frames, _timestamps, _flags):
                    with self.condition:
                        if self.closed:
                            return None, portaudio.paComplete
                        pending.append(planar_pcm(raw, channels))
                        # Keep up to 240 ms when the browser briefly falls behind.
                        if len(pending) > 6:
                            pending.pop(0)
                        self.condition.notify_all()
                    return None, portaudio.paContinue

                with audio.open(format=portaudio.paFloat32, channels=channels, rate=rate, input=True,
                                input_device_index=device["index"], frames_per_buffer=frames,
                                stream_callback=receive) as stream:
                    with self.condition:
                        while not self.closed and time.monotonic() - self.wanted < 2 and stream.is_active():
                            self.condition.wait_for(lambda: pending or self.closed, 0.04)
                            if self.closed:
                                continue
                            if not pending:
                                pending.append(bytes(frames * channel_count * 4))
                            # Publish a tight planar block, including bursts delivered by WASAPI.
                            payload = b"".join(
                                part[len(part) * ch // channel_count:len(part) * (ch + 1) // channel_count]
                                for ch in range(channel_count) for part in pending
                            )
                            pending.clear()
                            self.seq += 1
                            self.frame = self.seq, rate, channel_count, payload
                            self.condition.notify_all()
                            self.condition.wait(timeout=0.025)
        except (OSError, LookupError, ValueError) as exc:
            with self.condition:
                self.error = "Computer audio: " + str(exc)
        finally:
            with self.condition:
                self.thread = None
                self.condition.notify_all()

    def close(self):
        with self.condition:
            self.closed = True
            self.condition.notify_all()
