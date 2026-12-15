"""Bring Spout (Windows) and Syphon (macOS) video from other apps into the studio.

The launcher receives the chosen sender through the same Python modules the
outputs use (video_out.py): SpoutGL with glfw on Windows, syphon-python on
macOS. The studio page pulls raw RGBA from /api/share-in/frame exactly like NDI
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

from video_out import GL_RGBA

IDLE_SECONDS = 5.0
MAX_SOURCES = 64
FRAME_WAIT_SECONDS = 0.05
SPOUT_POLL_SECONDS = 0.002
MAX_SPOUT_FPS = 120


class SpoutReceive:
    """Spout senders on this Windows machine, read into memory with SpoutGL."""

    kind = "spout"
    label = "Spout"

    def __init__(self, module=None, window=None):
        self.module = module
        self.make_window = window
        self.error = ""

    def load(self):
        if self.module is not None:
            return True
        if not sys.platform.startswith("win"):
            self.error = "Spout works on Windows only."
            return False
        try:
            import SpoutGL  # type: ignore
        except Exception:
            self.error = "Spout input needs the SpoutGL module: run  py -3 -m pip install SpoutGL glfw  and restart Prism Stage."
            return False
        self.module = SpoutGL
        return True

    def names(self):
        receiver = self.module.SpoutReceiver()
        try:
            for attr in ("getSenderList", "GetSenderList"):
                listed = getattr(receiver, attr, None)
                if listed:
                    return [str(n) for n in listed() or [] if n]
            count = receiver.getSenderCount()
            out = []
            for i in range(min(count, MAX_SOURCES)):
                name = receiver.getSender(i)
                if isinstance(name, tuple):
                    name = name[-1] if name and name[0] is not False else ""
                if name:
                    out.append(str(name))
            return out
        finally:
            release = getattr(receiver, "releaseReceiver", None)
            if release:
                release()

    def open(self, name):
        receiver = self.module.SpoutReceiver()
        window = None
        make = getattr(receiver, "createOpenGL", None) or getattr(receiver, "CreateOpenGL", None)
        if make:
            make()
        else:
            window = (self.make_window or _hidden_gl_window)()
        receiver.setReceiverName(name)
        return {"receiver": receiver, "window": window, "buffer": None, "size": (0, 0)}

    def grab(self, handle):
        receiver = handle["receiver"]
        buffer = handle["buffer"]
        ok = receiver.receiveImage(buffer, GL_RGBA, False, 0)
        if receiver.isUpdated() or buffer is None:
            width, height = receiver.getSenderWidth(), receiver.getSenderHeight()
            if width <= 0 or height <= 0:
                return None
            handle["buffer"] = bytearray(width * height * 4)
            handle["size"] = (width, height)
            # SpoutGL can report success on a receive into a new buffer
            # before the picture is copied in, so reads stay dropped until
            # the buffer holds something other than zeros.
            handle["filled"] = False
            handle["previous"] = None
            return None  # The next receive fills the resized buffer.
        if not ok:
            return None
        # Spout answers true without touching the buffer when the sender has
        # not drawn since the last receive, so only a new frame is passed on.
        is_new = getattr(receiver, "isFrameNew", None)
        if is_new is not None and not is_new():
            time.sleep(SPOUT_POLL_SECONDS)
            return None
        if not handle.get("filled"):
            if buffer.count(0) == len(buffer):
                time.sleep(SPOUT_POLL_SECONDS)
                return None
            handle["filled"] = True
        # With frame counting off (as on the Windows PC this was tested on) isFrameNew
        # is always true, so an unchanged picture is recognised by content.
        frame = bytes(buffer)
        if frame == handle.get("previous"):
            time.sleep(SPOUT_POLL_SECONDS)
            return None
        handle["previous"] = frame
        # Read senders without frame counting no faster than MAX_SPOUT_FPS.
        wait = handle.get("last", 0.0) + 1 / MAX_SPOUT_FPS - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        handle["last"] = time.monotonic()
        width, height = handle["size"]
        return width, height, frame

    def close(self, handle):
        try:
            handle["receiver"].releaseReceiver()
        except Exception:
            pass
        if handle.get("window") is not None:
            try:
                import glfw  # type: ignore
                glfw.destroy_window(handle["window"])
            except Exception:
                pass


def _hidden_gl_window():
    import glfw  # type: ignore
    if not glfw.init():
        raise RuntimeError("OpenGL is not available")
    glfw.window_hint(glfw.VISIBLE, False)
    window = glfw.create_window(16, 16, "Prism Stage Spout input", None, None)
    glfw.make_context_current(window)
    return window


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
            self.error = "Syphon input needs the syphon-python module: run  python3 -m pip install syphon-python  and restart Prism Stage."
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
