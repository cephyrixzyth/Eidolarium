"""Bring Spout (Windows) and Syphon (macOS) video from other apps into the studio.

The launcher receives the chosen sender with spout.py on Windows and with the
syphon-python module on macOS. The studio page pulls raw RGBA from /api/share-in/frame exactly like NDI
input, so camera layers and person effects treat it as live video.

Each receiver starts when the studio asks for frames and stops by itself a few
seconds after the studio stops asking. Spout and Syphon need a graphics context
on the receiving thread, so every module call that touches textures runs on
that thread.
"""
import sys
import threading
import time
from collections import deque

import spout

IDLE_SECONDS = 5.0
MAX_SOURCES = 64
FRAME_WAIT_SECONDS = 0.05
MAX_SPOUT_FPS = 120


class SpoutReceive:
    """Spout senders on this Windows machine (spout.py)."""

    kind = "spout"
    label = "Spout"

    def __init__(self, names=None, receiver=None):
        self.list, self.receiver = names, receiver or spout.Receiver
        self.kernel = None
        self.error = ""

    def load(self):
        if self.list:
            return True
        try:
            self.kernel = spout.Kernel()
        except OSError as exc:
            self.error = str(exc)
            return False
        self.list = lambda: spout.sender_names(self.kernel)
        return True

    def names(self):
        return self.list()

    def open(self, name):
        return {"receiver": self.receiver(name), "previous": None}

    def grab(self, handle):
        got = handle["receiver"].receive()
        if got is None:
            return None
        width, height, frame, counted = got
        if not counted:
            # Some senders do not count their pictures: the same one again is known by its content.
            if frame == handle["previous"]:
                return None
            handle["previous"] = frame
        # Read no faster than MAX_SPOUT_FPS.
        wait = handle.get("last", 0.0) + 1 / MAX_SPOUT_FPS - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        handle["last"] = time.monotonic()
        return width, height, frame

    def close(self, handle):
        handle["receiver"].close()


class SyphonReceive:
    """Syphon servers on this Mac, copied from Metal textures with syphon-python."""

    kind = "syphon"
    label = "Syphon"

    def __init__(self, module=None, np=None):
        self.module = module
        self.np = np
        self.error = ""

    def load(self):
        if self.module is not None:
            return True
        if sys.platform != "darwin":
            self.error = "Syphon works on macOS only."
            return False
        try:
            import numpy  # type: ignore
            import syphon  # type: ignore
            import syphon.utils.numpy  # type: ignore
        except Exception:
            self.error = "Syphon input needs the syphon-python module: run  python3 -m pip install syphon-python  and restart Eidolarium."
            return False
        self.module, self.np = syphon, numpy
        return True

    @staticmethod
    def describe(server):
        app = getattr(server, "app_name", "") or ""
        name = getattr(server, "name", "") or ""
        return (app + " - " + name) if app and name else (name or app)

    def servers(self):
        return list(self.module.SyphonServerDirectory().servers)

    def names(self):
        return [self.describe(s) for s in self.servers() if self.describe(s)]

    def open(self, name):
        for server in self.servers():
            if self.describe(server) == name:
                return {"client": self.module.SyphonMetalClient(server)}
        raise RuntimeError("The Syphon server " + name + " is not running.")

    def grab(self, handle):
        client = handle["client"]
        if not client.has_new_frame:
            time.sleep(FRAME_WAIT_SECONDS / 5)
            return None
        image = self.module.utils.numpy.copy_mtl_texture_to_image(client.new_frame_image)
        height, width = image.shape[:2]
        if image.ndim != 3 or image.shape[2] != 4:
            return None
        return width, height, self.np.ascontiguousarray(image).tobytes()

    def close(self, handle):
        try:
            handle["client"].stop()
        except Exception:
            pass


class ShareInput:
    """Receives one sender of a backend on a worker thread, like NdiInput for video."""

    audio = False

    def __init__(self, backend, idle=IDLE_SECONDS):
        self.backend = backend
        self.idle = idle
        self.loaded = None
        self.error = ""
        self.lock = threading.Condition()
        self.source = ""
        self.frames = deque(maxlen=1)
        self.seq = 0
        self.wanted = 0.0
        self.thread = None
        self.closed = False

    def available(self):
        with self.lock:
            if self.closed:
                return False
            if self.loaded is None:
                self.loaded = self.backend.load()
                if not self.loaded:
                    self.error = self.backend.error
            return self.loaded

    def sources(self):
        if not self.available():
            return []
        try:
            names = self.backend.names()
        except Exception as exc:
            self.error = "%s could not list senders: %s" % (self.backend.label, exc)
            return []
        return sorted(set(names))[:MAX_SOURCES]

    def info(self):
        return {"available": self.available(), "error": self.error, "sources": self.sources(),
                "watching": self.source if self.thread else ""}

    def latest(self, source, after=0, preview=False, wait=0.0):
        """Return (seq, width, height, RGBA) once a frame newer than after arrives."""
        if not source or not self.available():
            return None
        with self.lock:
            if self.closed:
                return None
            self.wanted = time.monotonic()
            if source != self.source or not self.thread:
                self.source = source
                self.frames.clear()
                self.lock.notify_all()
                if not self.thread:
                    self.thread = threading.Thread(target=self._loop, daemon=True)
                    self.thread.start()

            def ready():
                return self.closed or source != self.source or (self.frames and self.seq > after)

            if wait > 0:
                self.lock.wait_for(ready, wait)
            if self.closed or source != self.source or not self.frames or self.seq <= after:
                return None
            return self.frames[-1]

    def _loop(self):
        backend, handle, watching = self.backend, None, None
        try:
            while not self.closed:
                with self.lock:
                    if time.monotonic() - self.wanted > self.idle:
                        break
                    want = self.source
                if want != watching:
                    if handle is not None:
                        backend.close(handle)
                        handle = None
                    watching = want
                    try:
                        handle = backend.open(want)
                        self.error = ""
                    except Exception as exc:
                        self.error = "%s could not receive %s: %s" % (backend.label, want, exc)
                        with self.lock:
                            self.lock.wait_for(lambda: self.closed or want != self.source, 1)
                        watching = None
                        continue
                try:
                    frame = backend.grab(handle)
                except Exception as exc:
                    self.error = "%s stopped receiving %s: %s" % (backend.label, want, exc)
                    backend.close(handle)
                    handle, watching = None, None
                    time.sleep(0.5)
                    continue
                if frame is None:
                    time.sleep(0.005)
                    continue
                with self.lock:
                    if not self.closed and self.source == watching:
                        self.seq += 1
                        self.frames.append((self.seq, *frame))
                        self.lock.notify_all()
        finally:
            if handle is not None:
                backend.close(handle)
            with self.lock:
                self.thread = None
                self.frames.clear()
                self.lock.notify_all()

    def close(self):
        with self.lock:
            self.closed = True
            worker = self.thread
            self.lock.notify_all()
        if worker:
            worker.join(timeout=1)


def share_inputs():
    return {"spout": ShareInput(SpoutReceive()), "syphon": ShareInput(SyphonReceive())}
