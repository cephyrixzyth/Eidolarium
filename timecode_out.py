"""Art-Net timecode for lighting desks and other gear. The studio says now and then
which frame it is at; this sends every frame in between at a steady pace."""
import struct
import threading
import time

ARTNET_PORT = 6454
# Frame rates by Art-Net's number for them: (frames a second, frames counted, drop frame).
RATES = {"24": (0, 24.0, 24, False), "25": (1, 25.0, 25, False), "29.97": (2, 30000 / 1001, 30, True), "30": (3, 30.0, 30, False)}
SILENCE = 1.5  # Seconds without word from the studio that end the output.


def address(frame, counted, drop):
    """(hours, minutes, seconds, frames) of a frame counted from midnight."""
    if drop:
        # Frames 0 and 1 are skipped each minute, except every tenth.
        tens, rest = divmod(frame, 17982)
        frame += 18 * tens + 2 * max(0, (rest - 2) // 1798)
    seconds, frames = divmod(frame, counted)
    return seconds // 3600 % 24, seconds // 60 % 60, seconds % 60, frames


def packet(frame, rate):
    kind, _, counted, drop = RATES[rate]
    hours, minutes, seconds, frames = address(frame, counted, drop)
    return b"Art-Net\0" + struct.pack("<H", 0x9700) + bytes((0, 14, 0, 0, frames, seconds, minutes, hours, kind))


class TimecodeOut:
    def __init__(self, send):
        self.send = send  # send(packet) returns an error in words, or "".
        self.lock = threading.Condition()
        self.anchor = None
        self.thread = None
        self.closed = False
        self.error = ""

    def tell(self, data):
        """{"frame": 90000.4, "rate": "25"} while running, {"running": false} to stop."""
        frame, rate = (data.get("frame"), data.get("rate")) if isinstance(data, dict) else (None, None)
        with self.lock:
            if isinstance(data, dict) and data.get("running") is False:
                self.anchor = None
            elif rate in RATES and isinstance(frame, (int, float)) and not isinstance(frame, bool) and 0 <= frame < 1e8:
                self.anchor = (frame, time.monotonic(), rate)
                if not self.thread and not self.closed:
                    self.thread = threading.Thread(target=self._loop, daemon=True)
                    self.thread.start()
            else:
                return {"ok": False, "error": "Expected a frame and its rate."}
            self.lock.notify_all()
            return {"ok": not self.error, "error": self.error}

    def _loop(self):
        sent = None
        while True:
            with self.lock:
                while not self.closed and not self.anchor:
                    self.lock.wait()
                if self.closed:
                    return
                frame, at, rate = self.anchor
                now = time.monotonic()
                if now - at > SILENCE:
                    self.anchor = None
                    continue
                fps = RATES[rate][1]
                exact = frame + (now - at) * fps
                due = int(exact)
                if (due, rate) == sent:
                    self.lock.wait(max(0.001, (due + 1 - exact) / fps))
                    continue
            day = round(fps * 86400) if rate != "29.97" else 2589408
            error = self.send(packet(due % day, rate))
            sent = (due, rate)
            with self.lock:
                self.error = error

    def close(self):
        with self.lock:
            self.closed = True
            self.lock.notify_all()
