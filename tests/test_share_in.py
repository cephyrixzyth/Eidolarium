"""Spout and Syphon input through the launcher (share_in.py), with both modules faked.

Run with  python3 -m unittest tests/test_share_in.py
"""
import pathlib
import sys
import time
import types
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import share_in  # noqa: E402


class FakeSpoutReceiver:
    """A 2x1 sender whose first receive reports a size change, like SpoutGL 0.1.2.

    Like the real module, receiveImage answers True without touching the
    buffer when the sender has not drawn a new frame (isFrameNew is then
    False), getSenderName is bound to the sender width, and waitFrameSync
    returns at once because frame sync is off. As on a real PC, the first
    receive into a new buffer answers True before the picture is copied in,
    and with frame counting off isFrameNew is always True.
    """

    senders = ["Resolume Arena", "TouchDesigner"]
    released = 0
    sender_fps = 200.0
    frame_count = True

    def __init__(self):
        self.name = ""
        self.updated = True
        self.shade = 0
        self.new = False
        self.started = time.monotonic()
        self.filled = None

    def getSenderList(self):
        return list(self.senders)

    def createOpenGL(self):
        pass

    def setReceiverName(self, name):
        if name not in self.senders:
            raise RuntimeError("no such sender")
        self.name = name

    def receiveImage(self, buffer, gl_format, invert, host_fbo):
        assert gl_format == share_in.GL_RGBA
        if buffer is None:
            return True
        if self.filled is not buffer:
            self.filled = buffer  # Not copied yet: the buffer stays blank.
            self.new = True
            return True
        drawn = int((time.monotonic() - self.started) * self.sender_fps)
        self.new = drawn > self.shade
        if self.new:
            self.shade = drawn
            buffer[:] = bytes([self.shade % 256, 0, 0, 255, 0, self.shade % 256, 0, 255])
        return True

    def isFrameNew(self):
        return self.new or not self.frame_count

    def isUpdated(self):
        updated, self.updated = self.updated, False
        return updated

    def getSenderWidth(self):
        return 2

    def getSenderHeight(self):
        return 1

    def getSenderName(self):
        return self.getSenderWidth()

    def waitFrameSync(self, name, timeout_ms=0):
        if not isinstance(name, str):
            raise TypeError("waitFrameSync(): incompatible function arguments")
        return False

    def releaseReceiver(self):
        FakeSpoutReceiver.released += 1


class FakeImage:
    def __init__(self, data, shape):
        self.data, self.shape, self.ndim = data, shape, len(shape)

    def tobytes(self):
        return self.data


def fake_syphon():
    servers = [types.SimpleNamespace(app_name="Resolume", name="Main"),
               types.SimpleNamespace(app_name="", name="Bare")]

    class Client:
        stopped = 0

        def __init__(self, server):
            self.server = server
            self.frames = 0

        @property
        def has_new_frame(self):
            return True

        @property
        def new_frame_image(self):
            self.frames += 1
            return self.frames

        def stop(self):
            Client.stopped += 1

    def copy(texture):
        return FakeImage(bytes([texture, 1, 2, 255]), (1, 1, 4))

    module = types.SimpleNamespace(
        SyphonServerDirectory=lambda: types.SimpleNamespace(servers=servers),
        SyphonMetalClient=Client,
        utils=types.SimpleNamespace(numpy=types.SimpleNamespace(copy_mtl_texture_to_image=copy)),
    )
    np = types.SimpleNamespace(ascontiguousarray=lambda image: image)
    return module, np, Client


class ShareInputTests(unittest.TestCase):
    def test_spout_lists_and_receives_frames(self):
        module = types.SimpleNamespace(SpoutReceiver=FakeSpoutReceiver)
        receiver = share_in.ShareInput(share_in.SpoutReceive(module=module))
        try:
            info = receiver.info()
            self.assertTrue(info["available"])
            self.assertEqual(info["sources"], ["Resolume Arena", "TouchDesigner"])
            got = receiver.latest("TouchDesigner", 0, wait=2)
            self.assertIsNotNone(got)
            seq, width, height, frame = got
            self.assertEqual((width, height, len(frame)), (2, 1, 8))
            self.assertEqual(frame[3], 255)
            newer = receiver.latest("TouchDesigner", seq, wait=2)
            self.assertGreater(newer[0], seq)
        finally:
            receiver.close()

    def test_spout_passes_on_only_new_frames(self):
        class SlowSender(FakeSpoutReceiver):
            sender_fps = 20.0

        module = types.SimpleNamespace(SpoutReceiver=SlowSender)
        receiver = share_in.ShareInput(share_in.SpoutReceive(module=module))
        try:
            got = receiver.latest("Resolume Arena", 0, wait=2)
            self.assertIsNotNone(got)
            first = got[0]
            deadline = time.monotonic() + 0.5
            while time.monotonic() < deadline:
                receiver.latest("Resolume Arena", 0)
                time.sleep(0.05)
            # A 20 fps sender gives about 10 frames in half a second, not
            # one per receive call.
            self.assertLessEqual(receiver.seq - first, 13)
        finally:
            receiver.close()

    def test_spout_skips_unchanged_frames_when_frame_counting_is_off(self):
        class Uncounted(FakeSpoutReceiver):
            sender_fps = 20.0
            frame_count = False

        module = types.SimpleNamespace(SpoutReceiver=Uncounted)
        receiver = share_in.ShareInput(share_in.SpoutReceive(module=module))
        try:
            got = receiver.latest("Resolume Arena", 0, wait=2)
            self.assertIsNotNone(got)
            self.assertEqual(got[3][3], 255)  # Not the blank first read.
            first = got[0]
            deadline = time.monotonic() + 0.5
            while time.monotonic() < deadline:
                receiver.latest("Resolume Arena", 0)
                time.sleep(0.05)
            self.assertLessEqual(receiver.seq - first, 13)
        finally:
            receiver.close()

    def test_spout_reports_a_missing_sender(self):
        module = types.SimpleNamespace(SpoutReceiver=FakeSpoutReceiver)
        receiver = share_in.ShareInput(share_in.SpoutReceive(module=module))
        try:
            self.assertIsNone(receiver.latest("Gone", 0, wait=0.3))
            deadline = time.monotonic() + 2
            while "Gone" not in receiver.error and time.monotonic() < deadline:
                time.sleep(0.02)
            self.assertIn("could not receive Gone", receiver.error)
        finally:
            receiver.close()

    def test_syphon_names_include_the_app_and_frames_arrive(self):
        module, np, client = fake_syphon()
        receiver = share_in.ShareInput(share_in.SyphonReceive(module=module, np=np))
        try:
            self.assertEqual(receiver.sources(), ["Bare", "Resolume - Main"])
            seq, width, height, frame = receiver.latest("Resolume - Main", 0, wait=2)
            self.assertEqual((width, height, len(frame), frame[3]), (1, 1, 4, 255))
        finally:
            receiver.close()
        self.assertGreaterEqual(client.stopped, 1)

    def test_receiver_stops_when_the_studio_stops_asking(self):
        module = types.SimpleNamespace(SpoutReceiver=FakeSpoutReceiver)
        receiver = share_in.ShareInput(share_in.SpoutReceive(module=module), idle=0.2)
        try:
            self.assertIsNotNone(receiver.latest("Resolume Arena", 0, wait=2))
            deadline = time.monotonic() + 3
            while receiver.thread and time.monotonic() < deadline:
                time.sleep(0.05)
            self.assertIsNone(receiver.thread)
        finally:
            receiver.close()

    def test_missing_modules_explain_the_install(self):
        spout = share_in.ShareInput(share_in.SpoutReceive())
        syphon = share_in.ShareInput(share_in.SyphonReceive())
        if not sys.platform.startswith("win"):
            self.assertEqual(spout.info()["sources"], [])
            self.assertIn("Windows", spout.error)
        if sys.platform != "darwin":
            self.assertFalse(syphon.available())
            self.assertIn("macOS", syphon.error)


if __name__ == "__main__":
    unittest.main()
