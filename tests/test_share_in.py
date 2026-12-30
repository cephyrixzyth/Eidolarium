"""Spout and Syphon input through the launcher (share_in.py), with Spout and Syphon faked.

Run with  python3 -m unittest tests/test_share_in.py
"""
import pathlib
import sys
import time
import types
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import share_in  # noqa: E402


class FakeSpout:
    """A 2x1 sender that draws `fps` new pictures a second."""

    fps = 60.0
    counts = True
    released = 0

    def __init__(self, name):
        if name == "Gone":
            raise OSError("the sender is gone")
        self.started, self.shade = time.monotonic(), 0

    def receive(self):
        drawn = int((time.monotonic() - self.started) * self.fps) + 1
        if self.counts and drawn == self.shade:
            return None
        self.shade = drawn
        return 2, 1, bytes([drawn % 256, 0, 0, 255, 0, drawn % 256, 0, 255]), self.counts

    def close(self):
        FakeSpout.released += 1


def fake_spout(kind=FakeSpout):
    return share_in.SpoutReceive(names=lambda: ["TouchDesigner", "Resolume Arena"], receiver=kind)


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
        receiver = share_in.ShareInput(fake_spout())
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
        class SlowSender(FakeSpout):
            fps = 20.0

        receiver = share_in.ShareInput(fake_spout(SlowSender))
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
        class Uncounted(FakeSpout):
            fps = 20.0
            counts = False

        receiver = share_in.ShareInput(fake_spout(Uncounted))
        try:
            got = receiver.latest("Resolume Arena", 0, wait=2)
            self.assertIsNotNone(got)
            first = got[0]
            deadline = time.monotonic() + 0.5
            while time.monotonic() < deadline:
                receiver.latest("Resolume Arena", 0)
                time.sleep(0.05)
            self.assertLessEqual(receiver.seq - first, 13)
        finally:
            receiver.close()

    def test_spout_reports_a_missing_sender(self):
        receiver = share_in.ShareInput(fake_spout())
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
        receiver = share_in.ShareInput(fake_spout(), idle=0.2)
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
