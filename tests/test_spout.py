"""Spout (spout.py): what stands in the shared memory everywhere, and real sending on Windows."""
import struct
import sys
import time
import unittest

import spout
import video_out


class SpoutTest(unittest.TestCase):
    def test_the_list_of_senders(self):
        raw = spout.names_out({"b", "Resolume Arena"}, 4)
        self.assertEqual((len(raw), spout.names_in(raw)), (1024, ["Resolume Arena", "b"]))
        self.assertEqual(spout.names_in(b"a\0junk".ljust(256, b"\0") + bytes(256) + b"late".ljust(256, b"\0")), ["a"])
        self.assertEqual(spout.names_in(b""), [])
        self.assertEqual(len(spout.name_bytes("x" * 400)), 255)

    def test_what_a_sender_says_about_itself(self):
        raw = spout.write_info(0xC0001234, 1920, 1080, 28)
        self.assertEqual(len(raw), 280)
        self.assertEqual(struct.unpack_from("<4I", raw), (0xC0001234, 1920, 1080, 28))
        self.assertEqual(spout.read_info(raw), (0xC0001234 - (1 << 32), 1920, 1080, 28))

    def test_the_output_starts_again_after_an_error(self):
        made = []

        class Sender:
            def __init__(self, name):
                made.append(name)

            def send(self, *_):
                if len(made) == 1:
                    raise OSError("device removed")

            def close(self):
                pass

        out = video_out.SpoutOutput(Sender)
        self.assertTrue(out.open("Show"))
        out.send(b"", 1, 1, 30)
        self.assertIn("device removed", out.error)
        out.send(b"", 1, 1, 30)
        self.assertEqual(made, ["Show"], "not at once")
        out.tried = 0
        out.send(b"", 1, 1, 30)
        self.assertEqual((made, out.error), (["Show", "Show"], ""))

    @unittest.skipUnless(sys.platform == "win32", "Windows only")
    def test_real_pictures_come_back_the_same(self):
        try:
            sender = spout.Sender("Eidolarium test")
        except OSError as exc:
            self.skipTest("no graphics: %s" % exc)
        self.addCleanup(sender.close)
        kernel, receiver, second = spout.Kernel(), None, None
        try:
            for width, height in ((64, 32), (250, 141)):
                picture = bytes((x * 7 + y * 3 + c * 50) % 256 for y in range(height) for x in range(width) for c in range(4))
                sender.send(picture, width, height)
                self.assertIn(sender.name, spout.sender_names(kernel))
                receiver = receiver or spout.Receiver(sender.name)
                end, got = time.monotonic() + 3, None
                while time.monotonic() < end and (got is None or got[:3] != (width, height, picture)):
                    got = receiver.receive()
                self.assertEqual(got[:3], (width, height, picture))
            sender.send(picture, width, height)
            self.assertTrue(receiver.receive()[3], "it counts")
            self.assertIsNone(receiver.receive(), "nothing new")
            second = spout.Sender("Eidolarium test")
            second.send(picture, width, height)
            self.assertNotEqual(second.name, sender.name)
        finally:
            if receiver:
                receiver.close()
            if second:
                second.close()
        sender.close()
        self.assertNotIn(sender.name, spout.sender_names(kernel))

    @unittest.skipUnless(sys.platform == "win32", "Windows only")
    def test_a_sender_with_blue_first(self):
        """As most other programs send: the picture is drawn over into red first."""
        try:
            sender = spout.Sender("Eidolarium blue")
        except OSError as exc:
            self.skipTest("no graphics: %s" % exc)
        self.addCleanup(sender.close)
        sender.form = 87
        sender.send(bytes((10, 90, 200, 255)) * (64 * 32), 64, 32)
        receiver = spout.Receiver(sender.name)
        self.addCleanup(receiver.close)
        end, got = time.monotonic() + 3, None
        while time.monotonic() < end and got is None:
            got = receiver.receive()
        self.assertEqual(got[:3], (64, 32, bytes((200, 90, 10, 255)) * (64 * 32)))


if __name__ == "__main__":
    unittest.main()
