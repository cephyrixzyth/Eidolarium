"""The show behind the desktop icons and as a screen saver, with pretend desktops.
Run with  python3 -m unittest tests/test_wallpaper.py"""
import pathlib
import sys
import threading
import time
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import wallpaper  # noqa: E402


class Process:
    pid = 7

    def __init__(self, *_a, **_k):
        self.ended = None

    def poll(self):
        return self.ended

    def terminate(self):
        self.ended = 0

    def wait(self, _seconds=None):
        return self.ended


class Desk:
    def __init__(self, idle=0.0):
        self.calls, self.seconds, self.cover, self.film, self.places, self.closed = [], idle, False, False, [(0, 0, 100, 50)], False
        self.alive = True

    screens = lambda self: self.places
    window_of = lambda self, pid: 42 if pid == 7 else None
    put_behind = lambda self, window, place: self.calls.append(("behind", window, place))
    put_over = lambda self, window, place: self.calls.append(("over", window, place))
    rest = lambda self, _window, on: self.calls.append(("rest", on))
    covered = lambda self, _window, _place: self.cover
    there = lambda self, _window: self.alive
    idle = lambda self: self.seconds
    busy = lambda self: self.film

    def close(self):
        self.closed = True


def soon(test, seconds=5):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        if test():
            return True
        time.sleep(0.01)
    return False


class Wallpaper(unittest.TestCase):
    def start(self, kind, desk, *more, **options):
        opened, said = [], []

        class Scene(wallpaper.Scene):
            def __init__(self, command, on):
                super().__init__(command, on, run=lambda *a, **k: opened.append(Process()) or opened[-1], step=0.001)
        worker = kind(["browser"], "all", *more, log=said.append, desk=lambda: desk, scene=Scene, step=0.01, **options)
        worker.start()
        self.addCleanup(worker.stop)
        return worker, opened, said

    def test_words(self):
        self.assertEqual([wallpaper.parse_screen(w) for w in ("primary", "ALL", "2")], ["primary", "all", "2"])
        for bad in ("", "0", "17", "left"):
            self.assertRaises(ValueError, wallpaper.parse_screen, bad)
        self.assertEqual(wallpaper.query(60, "desktop", None), "?exhibit=window&play=1&change=60&sound=desktop")
        self.assertEqual(wallpaper.query(60, "mic", "a.zip"), "?exhibit=window&play=1&show=boot&cue=1&sound=mic")
        self.assertEqual(wallpaper.query(60, "", None, "Night & Day"), "?exhibit=window&play=1&scene=Night%20%26%20Day")
        command = wallpaper.window_command("chrome", "http://a/?b=1", "/p")
        self.assertIn("--app=http://a/?b=1", command)
        self.assertNotIn("--kiosk", command)
        self.assertEqual(sum(part.startswith("--disable-features") for part in command), 1)
        self.assertEqual(wallpaper.kind_of("linux", {"WAYLAND_DISPLAY": "wayland-0"}), "wayland")
        self.assertEqual(wallpaper.kind_of("linux", {}), "x11")

    def test_the_browsers_own_title_bar_lies_outside_the_display(self):
        class User:
            """A browser window whose page starts 7 in and 30 down, and takes its size late."""
            window, page, region, late = (0, 0, 800, 600), (7, 30, 793, 593), "none", 2

            def FindWindowExW(self, *_a):
                return 5

            def GetWindowRect(self, which, into):
                r = into._obj
                r.left, r.top, r.right, r.bottom = self.page if which == 5 else self.window
                if which == 5:
                    self.late -= 1
                    if self.late <= 0:
                        a = self.window
                        self.page = (a[0] + 7, a[1] + 30, a[2] - 7, a[3] - 7)
                return 1

            def SetWindowPos(self, _window, _after, x, y, w, h, _flags):
                self.window, self.late = (x, y, x + w, y + h), 2

            def SetWindowRgn(self, _window, region, _draw):
                self.region = region

        class Gdi:
            def CreateRectRgn(self, *edges):
                return edges

        desk = wallpaper.WindowsDesk.__new__(wallpaper.WindowsDesk)
        desk.user, desk.gdi, desk.moment = User(), Gdi(), 0
        for _ in range(2):  # Also when it is put in place again.
            desk._fill(1, None, -3440, 0, (-3440, 0, 3440, 1440), 0)
            self.assertEqual(desk.user.window, (-3447, -30, 7, 1447))
            self.assertEqual(desk.user.region, (7, 30, 3447, 1470))
        desk.user.FindWindowExW = lambda *_a: None
        desk._fill(1, None, 0, 0, (0, 0, 1920, 1080), 0)
        self.assertEqual((desk.user.window, desk.user.region), ((0, 0, 1920, 1080), None))

    def test_the_wallpaper_rests_moves_and_comes_back(self):
        desk = Desk()
        desk.places = [(0, 0, 100, 50), (100, 0, 60, 50)]
        worker, opened, _ = self.start(wallpaper.Wallpaper, desk)
        self.assertTrue(soon(lambda: desk.calls == [("behind", 42, (0, 0, 160, 50))]))
        desk.cover = True
        self.assertTrue(soon(lambda: desk.calls[-1] == ("rest", True)))
        desk.cover = False
        self.assertTrue(soon(lambda: desk.calls[-1] == ("rest", False)))
        desk.places = desk.places[:1]
        self.assertTrue(soon(lambda: desk.calls[-1] == ("behind", 42, (0, 0, 100, 50))))
        opened[0].ended = 1
        self.assertTrue(soon(lambda: len(opened) == 2 and desk.calls[-1][0] == "behind"))
        worker.stop()
        self.assertEqual(opened[1].ended, 0)
        self.assertTrue(desk.closed)

    def test_the_screen_saver_comes_and_goes(self):
        desk = Desk(idle=10)
        _, opened, _ = self.start(wallpaper.ScreenSaver, desk, 1)
        desk.film, desk.seconds = True, 100
        time.sleep(0.1)
        self.assertEqual(opened, [], "not over a film")
        desk.film = False
        self.assertTrue(soon(lambda: desk.calls == [("over", 42, (0, 0, 100, 50))]))
        desk.seconds = 0.1
        self.assertTrue(soon(lambda: opened[0].ended == 0))
        time.sleep(0.05)
        self.assertEqual(len(opened), 1)

    def test_says_why_it_cannot_start(self):
        _, opened, said = self.start(wallpaper.ScreenSaver, Desk(idle=None), 1)
        self.assertTrue(soon(lambda: said))
        self.assertIn("does not say", said[0])
        self.assertEqual(opened, [])
        said, done = [], threading.Event()

        def none():
            raise OSError("There is no X11 display")
        worker = wallpaper.Wallpaper(["b"], "all", log=lambda m: said.append(m) or done.set(), desk=none)
        worker.start()
        self.assertTrue(done.wait(5))
        self.assertEqual(said, ["The wallpaper cannot start: There is no X11 display."])


if __name__ == "__main__":
    unittest.main()
