"""The show over the desktop. The Windows calls themselves were tried with
Windows Python under Wine; here a stand-in takes their place."""
import pathlib
import sys
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import desktop_overlay  # noqa: E402
import video_out  # noqa: E402


class Screen:
    def __init__(self):
        self.log = []

    def screens(self):
        return [(0, 0, 1920, 1080), (-1280, 100, 1280, 1024)]

    def show(self, frame, width, height, place, opacity):
        self.log.append(("show", bytes(frame), width, height, place, opacity))

    def hide(self):
        self.log.append(("hide",))

    def close(self):
        self.log.append(("close",))


class OverlayTests(unittest.TestCase):
    def test_colours_and_screens(self):
        self.assertEqual(bytes(desktop_overlay.bgra(bytes([1, 2, 3, 4, 5, 6, 7, 8]))), bytes([3, 2, 1, 4, 7, 6, 5, 8]))
        screens = Screen().screens()
        self.assertEqual(desktop_overlay.pick_screen(screens, "primary"), screens[0])
        self.assertEqual(desktop_overlay.pick_screen(screens, "2"), screens[1])
        self.assertEqual(desktop_overlay.pick_screen(screens, "4"), screens[0], "a screen that is gone")
        self.assertEqual(desktop_overlay.pick_screen(screens, "all"), (-1280, 0, 3200, 1124))
        self.assertIsNone(desktop_overlay.pick_screen([], "all"))

    def test_shows_frames_and_goes_when_the_studio_goes(self):
        screen = Screen()
        out = desktop_overlay.OverlayOutput(lambda: screen)
        out.options({"overlayScreen": "2", "overlayOpacity": 0.5})
        self.assertTrue(out.open("x"))
        out.send(b"abcd", 1, 1, 30)
        self.assertEqual(screen.log, [("show", b"abcd", 1, 1, (-1280, 100, 1280, 1024), 0.5)])
        out.idle()
        self.assertEqual(len(screen.log), 1)
        out.last = time.monotonic() - 3
        out.idle()
        out.idle()
        self.assertEqual(screen.log[1:], [("hide",)])
        out.options({"overlayScreen": "../x", "overlayOpacity": 9})
        self.assertEqual((out.screen, out.opacity), ("primary", 0.5))
        out.close()
        self.assertEqual(screen.log[-1], ("close",))

    @unittest.skipIf(sys.platform.startswith("win"), "it works there")
    def test_says_where_it_works(self):
        out = desktop_overlay.OverlayOutput()
        self.assertFalse(out.open("x"))
        self.assertIn("Windows only", out.error)

    def test_a_failure_does_not_stop_the_other_outputs(self):
        def broken():
            raise OSError("no window")
        got = []

        class Other(Screen):
            error, receivers, label, sender = "", 0, "Other", True
            open = available = lambda self, *_: True

            def send(self, *frame):
                got.append(frame)
        video = video_out.VideoOut({"overlay": desktop_overlay.OverlayOutput(broken), "other": Other()})
        try:
            video.configure({"overlay": True, "other": True, "overlayScreen": "all"})
            for _ in range(50):
                video.submit(b"abcd", 1, 1)
                time.sleep(0.02)
                if got:
                    break
            self.assertTrue(got)
            self.assertIn("no window", video.info()["overlay"]["error"])
        finally:
            video.close()


if __name__ == "__main__":
    unittest.main()
