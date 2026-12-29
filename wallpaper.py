"""The show behind the desktop icons, and the show as a screen saver.

Both open the program in a browser window of their own. Windows and Linux with
X11 let one program put another program's window behind the icons; macOS and
Wayland do not. How long nobody has touched the computer is known on all of
them. Only what comes with the system is used."""
import ctypes
import ctypes.util
import os
import pathlib
import subprocess
import sys
import threading
import time
from urllib.parse import quote

from autostart import kiosk_command
from desktop_overlay import Point, Rect, pick_screen

TITLE = "Eidolarium"  # In the title of every page.
NO_WALLPAPER = {
    "darwin": "macOS does not let one program put another's window behind the icons.",
    "wayland": "This desktop runs on Wayland, which does not let a program put a window behind the icons. Sign in to an X11 session.",
}


def parse_screen(word):
    """"primary", "all" or a number from 1."""
    word = str(word or "").strip().lower()
    if word in ("primary", "all") or word.isdigit() and 1 <= int(word) <= 16:
        return word
    raise ValueError("Use primary, all or the number of a display.")


def query(change, sound, show, look=""):
    """What the page is asked for. With a show it runs from its first cue; without one the looks change by themselves."""
    parts = ["exhibit=window", "play=1"] + (["show=boot", "cue=1"] if show else [])
    if look:
        parts.append("scene=" + quote(look))
    elif not show and change:
        parts.append("change=" + str(change))
    if sound:
        parts.append("sound=" + sound)
    return "?" + "&".join(parts)


def window_command(browser, url, profile):
    """Like the kiosk's, without full screen, and drawing on while other windows cover it."""
    command = [part for part in kiosk_command(browser, url, profile) if part != "--kiosk" and not part.startswith("--disable-features")]
    return command[:1] + ["--app=" + url, "--disable-features=Translate,CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows",
                          "--window-position=0,0"] + command[1:-1]


class WindowsDesk:
    """user32 on Windows."""

    moment = 0.1

    def __init__(self):
        pointer, integer = ctypes.c_void_p, ctypes.c_int
        self.user = ctypes.WinDLL("user32", use_last_error=True)
        self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        self.gdi = ctypes.WinDLL("gdi32")
        self.shell = ctypes.WinDLL("shell32")
        self.each = ctypes.WINFUNCTYPE(integer, pointer, pointer)
        self.each_screen = ctypes.WINFUNCTYPE(integer, pointer, pointer, ctypes.POINTER(Rect), pointer)
        for library, name, result, arguments in (
                (self.user, "FindWindowW", pointer, [ctypes.c_wchar_p, ctypes.c_wchar_p]),
                (self.user, "FindWindowExW", pointer, [pointer, pointer, ctypes.c_wchar_p, ctypes.c_wchar_p]),
                (self.user, "SendMessageTimeoutW", pointer, [pointer, ctypes.c_uint, pointer, pointer, ctypes.c_uint, ctypes.c_uint, pointer]),
                (self.user, "EnumWindows", integer, [self.each, pointer]), (self.user, "EnumDisplayMonitors", integer, [pointer, pointer, self.each_screen, pointer]),
                (self.user, "GetWindowThreadProcessId", ctypes.c_uint, [pointer, pointer]), (self.user, "GetClassNameW", integer, [pointer, ctypes.c_wchar_p, integer]),
                (self.user, "GetWindowTextW", integer, [pointer, ctypes.c_wchar_p, integer]), (self.user, "IsWindow", integer, [pointer]), (self.user, "IsWindowVisible", integer, [pointer]), (self.user, "IsZoomed", integer, [pointer]),
                (self.user, "SetWindowRgn", integer, [pointer, pointer, integer]), (self.gdi, "CreateRectRgn", pointer, [integer] * 4),
                (self.user, "SetParent", pointer, [pointer, pointer]), (self.user, "GetForegroundWindow", pointer, []),
                (self.user, "SetWindowPos", integer, [pointer, pointer, integer, integer, integer, integer, ctypes.c_uint]),
                (self.user, "ScreenToClient", integer, [pointer, pointer]), (self.user, "ShowWindow", integer, [pointer, integer]),
                (self.user, "GetWindowRect", integer, [pointer, pointer]), (self.user, "SystemParametersInfoW", integer, [ctypes.c_uint, ctypes.c_uint, pointer, ctypes.c_uint]),
                (self.user, "GetWindowLongPtrW", ctypes.c_ssize_t, [pointer, integer]), (self.user, "SetWindowLongPtrW", ctypes.c_ssize_t, [pointer, integer, ctypes.c_ssize_t])):
            call = getattr(library, name)
            call.restype, call.argtypes = result, arguments
        try:  # Real pixels on scaled displays.
            self.user.SetThreadDpiAwarenessContext.argtypes = [pointer]
            self.user.SetThreadDpiAwarenessContext.restype = pointer
            self.user.SetThreadDpiAwarenessContext(pointer(-4))
        except AttributeError:
            pass

    def screens(self):
        found = []

        def one(_monitor, _dc, rect, _data):
            r = rect.contents
            found.append((r.left, r.top, r.right - r.left, r.bottom - r.top))
            return 1
        self.user.EnumDisplayMonitors(None, None, self.each_screen(one), None)
        return sorted(found, key=lambda s: (s[0] != 0 or s[1] != 0, s[0], s[1]))

    def window_of(self, pid):
        """The browser's window. The process that was started owns it, as its profile is not in use elsewhere."""
        found = []

        def one(window, _data):
            owner, name, title = ctypes.c_uint(), ctypes.create_unicode_buffer(64), ctypes.create_unicode_buffer(200)
            self.user.GetWindowThreadProcessId(window, ctypes.byref(owner))
            if owner.value == pid and self.user.IsWindowVisible(window):
                self.user.GetClassNameW(window, name, 64)
                self.user.GetWindowTextW(window, title, 200)
                if name.value.startswith("Chrome_WidgetWin") and TITLE in title.value:
                    found.append(window)
            return 1
        self.user.EnumWindows(self.each(one), None)
        return found[0] if found else None

    def _behind(self):
        """(new parent, the window to stay below or None). Explorer makes the layer when it is asked with this message."""
        desk = self.user.FindWindowW("Progman", None)
        if not desk:
            return None, None
        self.user.SendMessageTimeoutW(desk, 0x052C, 0xD, 0, 0, 1000, None)
        self.user.SendMessageTimeoutW(desk, 0x052C, 0xD, 1, 0, 1000, None)
        icons = self.user.FindWindowExW(desk, None, "SHELLDLL_DefView", None)
        if icons:  # Newer Windows 11: icons and wallpaper are both inside Progman.
            return desk, icons
        layer = []

        def one(window, _data):
            if self.user.FindWindowExW(window, None, "SHELLDLL_DefView", None):
                layer.append(self.user.FindWindowExW(None, window, "WorkerW", None))
            return 1
        self.user.EnumWindows(self.each(one), None)
        return (layer[0] if layer and layer[0] else desk), None

    def _bare(self, window, child):
        """No title bar or frame, and not in the task bar."""
        style = self.user.GetWindowLongPtrW(window, -16) & ~0x00CF0000
        style = (style & ~0x80000000 | 0x40000000) if child else (style & ~0x40000000 | 0x80000000)
        self.user.SetWindowLongPtrW(window, -16, ctypes.c_int32(style & 0xFFFFFFFF).value)
        more = self.user.GetWindowLongPtrW(window, -20) & ~0x40000
        self.user.SetWindowLongPtrW(window, -20, more | 0x80 | 0x08000000)

    def _rim(self, window):
        """How far the page starts inside the window, left, top, right and below. The browser
        draws a title bar and border of its own, which no window style takes away."""
        page = self.user.FindWindowExW(window, None, "Chrome_RenderWidgetHostHWND", None)
        outer, inner = Rect(), Rect()
        if not page or not self.user.GetWindowRect(window, ctypes.byref(outer)) or not self.user.GetWindowRect(page, ctypes.byref(inner)):
            return None
        rim = inner.left - outer.left, inner.top - outer.top, outer.right - inner.right, outer.bottom - inner.bottom
        return rim if all(0 <= side <= 200 for side in rim) else None

    def _fill(self, window, after, x, y, place, flags):
        """The page itself fills `place`; the browser's own rim lies outside it and is cut off."""
        width, height = place[2:]
        self.user.SetWindowRgn(window, None, 0)
        self.user.SetWindowPos(window, after, x, y, width, height, flags)
        rim = last = None
        for _ in range(20):  # The page takes its new size a moment later.
            time.sleep(self.moment)
            last, rim = rim, self._rim(window)
            if rim and rim == last:
                break
        if not rim or not any(rim):
            return
        left, top, right, below = rim
        self.user.SetWindowPos(window, after, x - left, y - top, width + left + right, height + top + below, flags)
        # The window owns the region from here on.
        self.user.SetWindowRgn(window, self.gdi.CreateRectRgn(left, top, left + width, top + height), 1)

    def put_behind(self, window, place):
        parent, icons = self._behind()
        if not parent:
            raise OSError("The desktop was not found")
        self._bare(window, True)
        self.user.SetParent(window, parent)
        at = Point(place[0], place[1])
        self.user.ScreenToClient(parent, ctypes.byref(at))
        self._fill(window, icons, at.x, at.y, place, 0x10 | 0x20 | 0x40)

    def put_over(self, window, place):
        self._bare(window, False)
        self._fill(window, ctypes.c_void_p(-1), place[0], place[1], place, 0x20 | 0x40)

    def there(self, window):
        return bool(self.user.IsWindow(window))

    def covered(self, window, place):
        """A maximised or full-screen window hides the whole of `place`."""
        front, rect, name = self.user.GetForegroundWindow(), Rect(), ctypes.create_unicode_buffer(64)
        if not front or front == window:
            return False
        self.user.GetClassNameW(front, name, 64)
        if name.value in ("Progman", "WorkerW", "Shell_TrayWnd") or not self.user.GetWindowRect(front, ctypes.byref(rect)):
            return False
        room = 80 if self.user.IsZoomed(front) else 0  # The task bar.
        return rect.left <= place[0] + room and rect.top <= place[1] + room and rect.right >= place[0] + place[2] - room and rect.bottom >= place[1] + place[3] - room

    def rest(self, window, on):
        """A hidden window draws nothing, so a game or a film has the graphics card to itself."""
        self.user.ShowWindow(window, 0 if on else 8)

    def idle(self):
        info = (ctypes.c_uint * 2)(8, 0)
        self.user.GetLastInputInfo.argtypes = [ctypes.c_void_p]
        if not self.user.GetLastInputInfo(ctypes.byref(info)):
            return None
        return ((self.kernel.GetTickCount() & 0xFFFFFFFF) - info[1] & 0xFFFFFFFF) / 1000

    def busy(self):
        """A full-screen film, game or presentation."""
        state = ctypes.c_int(0)
        return self.shell.SHQueryUserNotificationState(ctypes.byref(state)) == 0 and state.value in (2, 3, 4)

    def close(self):
        # Without this the last picture stays where the window was.
        self.user.SystemParametersInfoW(0x14, 0, None, 1)


class X11Desk:
    """libX11 and its small companions on Linux."""

    def __init__(self):
        c = ctypes
        self.x = self._library("X11")
        self.x.XOpenDisplay.restype, self.x.XOpenDisplay.argtypes = c.c_void_p, [c.c_char_p]
        self.display = self.x.XOpenDisplay(None)
        if not self.display:
            raise OSError("There is no X11 display")
        self.display = c.c_void_p(self.display)
        long, integer, pointer = c.c_ulong, c.c_int, c.c_void_p
        self.x.XDefaultRootWindow.restype = self.x.XInternAtom.restype = long
        self.x.XInternAtom.argtypes = [pointer, c.c_char_p, integer]
        self.x.XQueryTree.argtypes = [pointer, long, pointer, pointer, pointer, pointer]
        self.x.XGetWindowProperty.argtypes = [pointer, long, long, c.c_long, c.c_long, integer, long, pointer, pointer, pointer, pointer, pointer]
        self.x.XChangeProperty.argtypes = [pointer, long, long, long, integer, integer, pointer, integer]
        self.x.XMoveResizeWindow.argtypes = [pointer, long, integer, integer, c.c_uint, c.c_uint]
        self.x.XSync.argtypes = [pointer, integer]
        for name in ("XMapWindow", "XUnmapWindow", "XLowerWindow", "XRaiseWindow", "XFree"):
            getattr(self.x, name).argtypes = [pointer] if name == "XFree" else [pointer, long]
        # A window that has just closed must not end the launcher.
        kind = c.CFUNCTYPE(integer, pointer, pointer)
        self.quiet = kind(lambda *_: 0)
        self.x.XSetErrorHandler.argtypes = [kind]
        self.x.XSetErrorHandler(self.quiet)
        self.root = self.x.XDefaultRootWindow(self.display)

    @staticmethod
    def _library(name):
        path = ctypes.util.find_library(name)
        if not path:
            raise OSError("lib%s is not installed" % name)
        return ctypes.CDLL(path)

    def atom(self, name):
        return self.x.XInternAtom(self.display, name.encode(), 0)

    def _property(self, window, name):
        kind, width, count, left, data = ctypes.c_ulong(), ctypes.c_int(), ctypes.c_ulong(), ctypes.c_ulong(), ctypes.c_void_p()
        self.x.XGetWindowProperty(self.display, window, self.atom(name), 0, 1024, 0, 0, *map(ctypes.byref, (kind, width, count, left, data)))
        if not data.value:
            return []
        got = list(ctypes.cast(data, ctypes.POINTER(ctypes.c_ulong))[:count.value]) if width.value == 32 else ctypes.string_at(data, count.value)
        self.x.XFree(data)
        return got

    def _set(self, window, name, values, kind):
        self.x.XChangeProperty(self.display, window, self.atom(name), self.atom(kind), 32, 0, (ctypes.c_ulong * len(values))(*values), len(values))

    def _children(self, window):
        root, parent, list_, count = ctypes.c_ulong(), ctypes.c_ulong(), ctypes.c_void_p(), ctypes.c_uint()
        self.x.XQueryTree(self.display, window, *map(ctypes.byref, (root, parent, list_, count)))
        if not list_.value:
            return []
        got = list(ctypes.cast(list_, ctypes.POINTER(ctypes.c_ulong))[:count.value])
        self.x.XFree(list_)
        return got

    def screens(self):
        class Info(ctypes.Structure):
            _fields_ = [("n", ctypes.c_int), ("x", ctypes.c_short), ("y", ctypes.c_short), ("w", ctypes.c_short), ("h", ctypes.c_short)]
        lib, count = self._library("Xinerama"), ctypes.c_int()
        lib.XineramaQueryScreens.restype, lib.XineramaQueryScreens.argtypes = ctypes.POINTER(Info), [ctypes.c_void_p, ctypes.c_void_p]
        got = lib.XineramaQueryScreens(self.display, ctypes.byref(count))
        found = [(s.x, s.y, s.w, s.h) for s in got[:count.value]] if got else []
        if got:
            self.x.XFree(got)
        if not found:
            self.x.XDisplayWidth.argtypes = self.x.XDisplayHeight.argtypes = [ctypes.c_void_p, ctypes.c_int]
            found = [(0, 0, self.x.XDisplayWidth(self.display, 0), self.x.XDisplayHeight(self.display, 0))]
        return found

    def window_of(self, pid):
        # The browser has other windows too, without a title. Ours has the page's.
        look, seen = [self.root], 0
        while look and seen < 5000:
            window = look.pop(0)
            seen += 1
            if window != self.root and self._property(window, "_NET_WM_PID") == [pid] and TITLE.encode() in bytes(self._property(window, "_NET_WM_NAME")):
                return window
            look += self._children(window)
        return None

    def _again(self, window, kind, states, place):
        """Window managers read these when a window appears, so it goes and comes back."""
        self.x.XUnmapWindow(self.display, window)
        self.x.XSync(self.display, 0)
        time.sleep(0.2)
        self._set(window, "_NET_WM_WINDOW_TYPE", [self.atom("_NET_WM_WINDOW_TYPE_" + kind)], "ATOM")
        self._set(window, "_NET_WM_STATE", [self.atom("_NET_WM_STATE_" + s) for s in states], "ATOM")
        self._set(window, "_MOTIF_WM_HINTS", [2, 0, 0, 0, 0], "_MOTIF_WM_HINTS")
        self.x.XMoveResizeWindow(self.display, window, *place)
        self.x.XMapWindow(self.display, window)
        self.x.XMoveResizeWindow(self.display, window, *place)
        self.x.XSync(self.display, 0)

    def put_behind(self, window, place):
        self._again(window, "DESKTOP", ("BELOW", "STICKY", "SKIP_TASKBAR", "SKIP_PAGER"), place)
        self.x.XLowerWindow(self.display, window)
        try:  # Clicks go through to the desktop.
            shape = self._library("Xext")
            shape.XShapeCombineRectangles.argtypes = [ctypes.c_void_p, ctypes.c_ulong] + [ctypes.c_int] * 3 + [ctypes.c_void_p] + [ctypes.c_int] * 3
            shape.XShapeCombineRectangles(self.display, window, 2, 0, 0, None, 0, 0, 0)
        except OSError:
            pass
        self.x.XSync(self.display, 0)

    def put_over(self, window, place):
        self._again(window, "NORMAL", ("ABOVE", "SKIP_TASKBAR", "FULLSCREEN") if place in self.screens() else ("ABOVE", "SKIP_TASKBAR"), place)
        self.x.XRaiseWindow(self.display, window)
        self.x.XSync(self.display, 0)

    def there(self, window):
        return bool(self._property(window, "WM_PROTOCOLS"))

    def covered(self, window, place):
        front = self._property(self.root, "_NET_ACTIVE_WINDOW")
        if not front or not front[0] or front[0] == window:
            return False
        states = self._property(front[0], "_NET_WM_STATE")
        full, wide, high = (self.atom("_NET_WM_STATE_" + s) in states for s in ("FULLSCREEN", "MAXIMIZED_HORZ", "MAXIMIZED_VERT"))
        if not (full or wide and high):
            return False
        x, y, w, h = self._place(front[0])
        return x < place[0] + place[2] and y < place[1] + place[3] and x + w > place[0] and y + h > place[1] and w * h > 0.8 * place[2] * place[3]

    def _place(self, window):
        i, u = ctypes.c_int, ctypes.c_uint
        root, child, x, y, w, h, rim, depth = ctypes.c_ulong(), ctypes.c_ulong(), i(), i(), u(), u(), u(), u()
        self.x.XGetGeometry.argtypes = [ctypes.c_void_p, ctypes.c_ulong] + [ctypes.c_void_p] * 7
        self.x.XGetGeometry(self.display, window, *map(ctypes.byref, (root, x, y, w, h, rim, depth)))
        self.x.XTranslateCoordinates.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_ulong, i, i] + [ctypes.c_void_p] * 3
        self.x.XTranslateCoordinates(self.display, window, self.root, 0, 0, *map(ctypes.byref, (x, y, child)))
        return x.value, y.value, w.value, h.value

    def rest(self, window, on):
        (self.x.XUnmapWindow if on else self.x.XMapWindow)(self.display, window)
        if not on:
            self.x.XLowerWindow(self.display, window)
        self.x.XSync(self.display, 0)

    def idle(self):
        class Info(ctypes.Structure):
            _fields_ = [("window", ctypes.c_ulong), ("state", ctypes.c_int), ("kind", ctypes.c_int), ("til", ctypes.c_ulong), ("idle", ctypes.c_ulong), ("mask", ctypes.c_ulong)]
        lib, info = self._library("Xss"), Info()
        lib.XScreenSaverQueryInfo.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_void_p]
        return info.idle / 1000 if lib.XScreenSaverQueryInfo(self.display, self.root, ctypes.byref(info)) else None

    def busy(self):
        front = self._property(self.root, "_NET_ACTIVE_WINDOW")
        return bool(front and front[0]) and self.atom("_NET_WM_STATE_FULLSCREEN") in self._property(front[0], "_NET_WM_STATE")

    def close(self):
        self.x.XCloseDisplay.argtypes = [ctypes.c_void_p]
        self.x.XCloseDisplay(self.display)


class OtherDesk:
    """macOS and Wayland: the browser goes full screen by itself, and only the idle time is asked for."""

    def __init__(self, platform=sys.platform):
        self.mac = None
        if platform == "darwin":
            self.mac = ctypes.CDLL("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices")
            call = self.mac.CGEventSourceSecondsSinceLastEventType
            call.restype, call.argtypes = ctypes.c_double, [ctypes.c_int32, ctypes.c_uint32]

    def idle(self):
        if self.mac:
            return self.mac.CGEventSourceSecondsSinceLastEventType(0, 0xFFFFFFFF)
        for name, path, method, scale in (("org.gnome.Mutter.IdleMonitor", "/org/gnome/Mutter/IdleMonitor/Core", "org.gnome.Mutter.IdleMonitor.GetIdletime", 1000),
                                          ("org.freedesktop.ScreenSaver", "/org/freedesktop/ScreenSaver", "org.freedesktop.ScreenSaver.GetSessionIdleTime", 1)):
            try:
                said = subprocess.run(["gdbus", "call", "--session", "--dest", name, "--object-path", path, "--method", method],
                                      capture_output=True, text=True, timeout=5)
            except (OSError, subprocess.SubprocessError):
                return None
            digits = "".join(c for c in said.stdout.replace("uint64", "").replace("uint32", "") if c.isdigit())
            if said.returncode == 0 and digits:
                return int(digits) / scale
        return None

    def busy(self):
        return False

    def close(self):
        pass


def kind_of(platform=sys.platform, env=os.environ):
    if platform == "win32" or platform == "darwin":
        return platform
    return "wayland" if env.get("WAYLAND_DISPLAY") else "x11"


def make_desk():
    kind = kind_of()
    return WindowsDesk() if kind == "win32" else X11Desk() if kind == "x11" else OtherDesk()


class Scene:
    """One browser window, from start to end."""

    def __init__(self, command, desk, run=subprocess.Popen, wait=30.0, step=0.1):
        self.command, self.desk, self.run, self.wait, self.step = command, desk, run, wait, step
        self.process = self.window = self.place = None

    def open(self, how, screen, over):
        """Starts the browser and puts its window in place with `how`, a method of the desk's."""
        self.process = self.run(self.command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if not how:
            return True
        until = time.monotonic() + self.wait
        while time.monotonic() < until and not over.is_set() and self.process.poll() is None:
            self.window = self.desk.window_of(self.process.pid)
            if self.window:
                over.wait(self.step * 5)  # The window is still finding its size.
                self.place = pick_screen(self.desk.screens(), screen)
                getattr(self.desk, how)(self.window, self.place)
                return True
            over.wait(self.step)
        return False

    def close(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(5)
            except subprocess.TimeoutExpired:
                self.process.kill()
        self.process = self.window = None


class Worker:
    """A thread that looks after windows until stop()."""

    def __init__(self, command, screen, log=print, desk=make_desk, scene=Scene, step=1.0):
        self.command, self.screen, self.log, self.desk, self.scene, self.step = command, screen, log, desk, scene, step
        self.over = threading.Event()
        self.thread = threading.Thread(target=self._run, daemon=True)

    def start(self):
        self.thread.start()

    def stop(self):
        self.over.set()
        if self.thread.is_alive():
            self.thread.join(8)

    def _run(self):
        try:
            desk = self.desk()
        except OSError as e:
            return self.log("%s cannot start: %s." % (self.label, e))
        try:
            self._loop(desk)
        except OSError as e:
            self.log("%s stopped: %s." % (self.label, e))
        finally:
            desk.close()


class Wallpaper(Worker):
    label = "The wallpaper"

    def _loop(self, desk):
        pause = 2.0
        while not self.over.is_set():
            scene, began = self.scene(self.command, desk), time.monotonic()
            try:
                if not scene.open("put_behind", self.screen, self.over):
                    if not self.over.is_set():
                        self.log("The wallpaper's window did not open.")
                else:
                    self._watch(desk, scene)
            finally:
                scene.close()
            if self.over.is_set():
                return
            # Explorer started again, or someone closed the browser.
            pause = 2.0 if time.monotonic() - began > 30 else min(60.0, pause * 2)
            self.over.wait(pause * self.step)

    def _watch(self, desk, scene):
        resting = False
        while not self.over.wait(self.step) and scene.process.poll() is None and desk.there(scene.window):
            place = pick_screen(desk.screens(), self.screen)
            if place and place != scene.place:  # A display came, went or changed size.
                scene.place = place
                desk.put_behind(scene.window, place)
            covered = desk.covered(scene.window, scene.place)
            if covered != resting:
                resting = covered
                desk.rest(scene.window, resting)


class ScreenSaver(Worker):
    label = "The screen saver"

    def __init__(self, command, screen, minutes, **more):
        super().__init__(command, screen, **more)
        self.after = minutes * 60

    def _loop(self, desk):
        placed = "put_over" if hasattr(desk, "put_over") else None
        while not self.over.wait(self.step):
            idle = desk.idle()
            if idle is None:
                return self.log("This desktop does not say how long nobody has used it, so the screen saver cannot start.")
            if idle < self.after or desk.busy():
                continue
            scene, last = self.scene(self.command, desk), idle
            try:
                scene.open(placed, self.screen, self.over)
                # Any key, click or movement sets the idle time back to zero.
                while not self.over.is_set() and scene.process.poll() is None:
                    now = desk.idle()
                    if now is None or now < last:
                        break
                    last = now
                    self.over.wait(self.step / 5)
            finally:
                scene.close()


def profile_folder(base, name):
    return pathlib.Path(base) / (name + "-browser")
