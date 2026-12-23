"""The show as a picture over the whole desktop: always on top, see-through, and
clicks go to whatever is below. Windows only. Everything comes with Windows:
user32 and gdi32 hold the window, GDI+ scales the picture and mixes its alpha."""
import ctypes
import sys
import time

WS_POPUP = 0x80000000
# Layered, transparent to clicks, on top, not in the task bar, never focused.
STYLE = 0x80000 | 0x20 | 0x8 | 0x80 | 0x08000000
ARGB, PREMULTIPLIED = 0x26200A, 0xE200B
SCREEN_WORDS = ("primary", "all")


class Point(ctypes.Structure):
    _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


class Rect(ctypes.Structure):
    _fields_ = [("left", ctypes.c_long), ("top", ctypes.c_long), ("right", ctypes.c_long), ("bottom", ctypes.c_long)]


class Blend(ctypes.Structure):
    _fields_ = [("op", ctypes.c_ubyte), ("flags", ctypes.c_ubyte), ("alpha", ctypes.c_ubyte), ("format", ctypes.c_ubyte)]


class BitmapHeader(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("width", ctypes.c_int32), ("height", ctypes.c_int32), ("planes", ctypes.c_uint16),
                ("bits", ctypes.c_uint16), ("compression", ctypes.c_uint32), ("bytes", ctypes.c_uint32), ("xres", ctypes.c_int32),
                ("yres", ctypes.c_int32), ("used", ctypes.c_uint32), ("important", ctypes.c_uint32)]


class GdiplusStart(ctypes.Structure):
    _fields_ = [("version", ctypes.c_uint32), ("callback", ctypes.c_void_p), ("no_thread", ctypes.c_int), ("no_codecs", ctypes.c_int)]


def bgra(frame):
    """RGBA bytes with red and blue changed over, as Windows wants them."""
    out = bytearray(frame)
    out[0::4], out[2::4] = frame[2::4], frame[0::4]
    return out


def pick_screen(screens, choice):
    """(left, top, width, height) for "primary", "all" or a number from 1. `screens` starts with the main one."""
    if not screens:
        return None
    if choice == "all":
        left, top = min(s[0] for s in screens), min(s[1] for s in screens)
        return left, top, max(s[0] + s[2] for s in screens) - left, max(s[1] + s[3] for s in screens) - top
    number = int(choice) if str(choice).isdigit() else 1
    return screens[number - 1] if 1 <= number <= len(screens) else screens[0]


class WindowsScreen:
    """The Windows calls, on the thread that sends the frames."""

    def __init__(self):
        pointer, integer = ctypes.c_void_p, ctypes.c_int
        self.user = ctypes.WinDLL("user32", use_last_error=True)
        self.gdi = ctypes.WinDLL("gdi32", use_last_error=True)
        self.plus = ctypes.WinDLL("gdiplus")
        try:  # Real pixels on scaled displays, for this thread only.
            self.user.SetThreadDpiAwarenessContext.argtypes = [pointer]
            self.user.SetThreadDpiAwarenessContext.restype = pointer
            self.user.SetThreadDpiAwarenessContext(pointer(-4))
        except AttributeError:
            pass
        for library, name, result, arguments in (
                (self.user, "CreateWindowExW", pointer, [ctypes.c_uint32, ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_uint32, integer, integer, integer, integer, pointer, pointer, pointer, pointer]),
                (self.user, "GetDC", pointer, [pointer]), (self.user, "ReleaseDC", integer, [pointer, pointer]),
                (self.user, "ShowWindow", integer, [pointer, integer]), (self.user, "DestroyWindow", integer, [pointer]),
                (self.user, "SetWindowPos", integer, [pointer, pointer, integer, integer, integer, integer, ctypes.c_uint32]),
                (self.user, "PeekMessageW", integer, [pointer, pointer, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_uint32]),
                (self.user, "DispatchMessageW", pointer, [pointer]),
                (self.user, "UpdateLayeredWindow", integer, [pointer, pointer, pointer, pointer, pointer, pointer, ctypes.c_uint32, pointer, ctypes.c_uint32]),
                (self.gdi, "CreateCompatibleDC", pointer, [pointer]), (self.gdi, "DeleteDC", integer, [pointer]),
                (self.gdi, "CreateDIBSection", pointer, [pointer, pointer, ctypes.c_uint32, pointer, pointer, ctypes.c_uint32]),
                (self.gdi, "SelectObject", pointer, [pointer, pointer]), (self.gdi, "DeleteObject", integer, [pointer]),
                (self.plus, "GdiplusStartup", integer, [pointer, pointer, pointer]), (self.plus, "GdiplusShutdown", None, [ctypes.c_size_t]),
                (self.plus, "GdipCreateBitmapFromScan0", integer, [integer, integer, integer, integer, pointer, pointer]),
                (self.plus, "GdipGetImageGraphicsContext", integer, [pointer, pointer]),
                (self.plus, "GdipSetCompositingMode", integer, [pointer, integer]), (self.plus, "GdipSetInterpolationMode", integer, [pointer, integer]),
                (self.plus, "GdipSetPixelOffsetMode", integer, [pointer, integer]),
                (self.plus, "GdipDrawImageRectI", integer, [pointer, pointer, integer, integer, integer, integer]),
                (self.plus, "GdipDeleteGraphics", integer, [pointer]), (self.plus, "GdipDisposeImage", integer, [pointer])):
            call = getattr(library, name)
            call.restype, call.argtypes = result, arguments
        self.token = ctypes.c_size_t()
        if self.plus.GdiplusStartup(ctypes.byref(self.token), ctypes.byref(GdiplusStart(1, None, 0, 0)), None):
            raise OSError("GDI+ did not start")
        self.window = self.memory = self.bitmap = self.before = self.target = self.graphics = None
        self.place = None

    def screens(self):
        found = []
        kind = ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(Rect), ctypes.c_void_p)

        def one(_monitor, _dc, rect, _data):
            r = rect.contents
            found.append((r.left, r.top, r.right - r.left, r.bottom - r.top))
            return 1
        self.user.EnumDisplayMonitors.argtypes = [ctypes.c_void_p, ctypes.c_void_p, kind, ctypes.c_void_p]
        self.user.EnumDisplayMonitors(None, None, kind(one), None)
        # The main display is the one at zero.
        return sorted(found, key=lambda s: (s[0] != 0 or s[1] != 0, s[0], s[1]))

    def check(self, answer, what):
        if answer:
            raise OSError("%s failed (%s)" % (what, answer))

    def put_at(self, place):
        if place == self.place:
            return
        self.drop_picture()
        left, top, width, height = place
        if not self.window:
            # "Static" is a window class every program has; layered windows draw nothing themselves.
            self.window = self.user.CreateWindowExW(STYLE, "Static", "Eidolarium overlay", WS_POPUP, left, top, width, height, None, None, None, None)
            if not self.window:
                raise ctypes.WinError(ctypes.get_last_error())
        screen = self.user.GetDC(None)
        self.memory = self.gdi.CreateCompatibleDC(screen)
        self.user.ReleaseDC(None, screen)
        head, bits = BitmapHeader(ctypes.sizeof(BitmapHeader), width, -height, 1, 32), ctypes.c_void_p()
        self.bitmap = self.gdi.CreateDIBSection(self.memory, ctypes.byref(head), 0, ctypes.byref(bits), None, 0)
        if not self.bitmap:
            raise OSError("There is not enough memory for the overlay")
        self.before = self.gdi.SelectObject(self.memory, self.bitmap)
        self.target, self.graphics = ctypes.c_void_p(), ctypes.c_void_p()
        self.check(self.plus.GdipCreateBitmapFromScan0(width, height, width * 4, PREMULTIPLIED, bits, ctypes.byref(self.target)), "The overlay picture")
        self.check(self.plus.GdipGetImageGraphicsContext(self.target, ctypes.byref(self.graphics)), "Drawing on the overlay")
        self.plus.GdipSetCompositingMode(self.graphics, 1)  # Replace what was there.
        self.plus.GdipSetInterpolationMode(self.graphics, 3)  # Bilinear.
        self.plus.GdipSetPixelOffsetMode(self.graphics, 4)  # No half-pixel rim.
        self.place = place

    def show(self, frame, width, height, place, opacity):
        self.put_at(place)
        pixels, source = bgra(frame), ctypes.c_void_p()
        held = (ctypes.c_ubyte * len(pixels)).from_buffer(pixels)
        self.check(self.plus.GdipCreateBitmapFromScan0(width, height, width * 4, ARGB, ctypes.byref(held), ctypes.byref(source)), "The frame")
        try:
            self.check(self.plus.GdipDrawImageRectI(self.graphics, source, 0, 0, place[2], place[3]), "Drawing")
        finally:
            self.plus.GdipDisposeImage(source)
        where, size, zero = Point(place[0], place[1]), Point(place[2], place[3]), Point(0, 0)
        mix = Blend(0, 0, max(0, min(255, round(opacity * 255))), 1)
        if not self.user.UpdateLayeredWindow(self.window, None, ctypes.byref(where), ctypes.byref(size), self.memory, ctypes.byref(zero), 0, ctypes.byref(mix), 2):
            raise ctypes.WinError(ctypes.get_last_error())
        self.user.ShowWindow(self.window, 8)  # Without taking the focus.
        self.user.SetWindowPos(self.window, ctypes.c_void_p(-1), 0, 0, 0, 0, 0x13)  # Above windows that came later.
        self.pump()

    def pump(self):
        message = ctypes.create_string_buffer(64)
        while self.user.PeekMessageW(message, None, 0, 0, 1):
            self.user.DispatchMessageW(message)

    def hide(self):
        if self.window:
            self.user.ShowWindow(self.window, 0)
            self.pump()

    def drop_picture(self):
        if self.graphics:
            self.plus.GdipDeleteGraphics(self.graphics)
        if self.target:
            self.plus.GdipDisposeImage(self.target)
        if self.memory:
            self.gdi.SelectObject(self.memory, self.before)
            self.gdi.DeleteObject(self.bitmap)
            self.gdi.DeleteDC(self.memory)
        self.graphics = self.target = self.memory = self.bitmap = self.place = None

    def close(self):
        self.drop_picture()
        if self.window:
            self.user.DestroyWindow(self.window)
            self.pump()
        self.window = None
        self.plus.GdiplusShutdown(self.token)


class OverlayOutput:
    """One of the outputs of video_out.VideoOut."""

    label = "Desktop overlay"

    def __init__(self, make=None):
        self.make = make
        self.sender = None
        self.error = ""
        self.receivers = 0
        self.screen, self.opacity = "primary", 1.0
        self.last, self.looked, self.place = 0.0, -60.0, None

    def options(self, cfg):
        screen, opacity = str(cfg.get("overlayScreen", "primary")), cfg.get("overlayOpacity", 1)
        self.screen = screen if screen in SCREEN_WORDS or screen.isdigit() and 1 <= int(screen) <= 16 else "primary"
        if isinstance(opacity, (int, float)) and 0 <= opacity <= 1:
            self.opacity = float(opacity)
        self.looked = -60.0

    def available(self):
        if self.make is None and not sys.platform.startswith("win"):
            self.error = "The desktop overlay works on Windows only."
            return False
        return True

    def open(self, name):
        if not self.available():
            return False
        if self.sender is None:
            self.sender = (self.make or WindowsScreen)()
            self.error = ""
        return True

    def send(self, frame, width, height, fps):
        if self.sender is None:
            return
        now = time.monotonic()
        if now - self.looked > 3:  # Displays come and go.
            self.looked, self.place = now, pick_screen(self.sender.screens(), self.screen)
        if self.place:
            self.sender.show(frame, width, height, self.place, self.opacity)
            self.last, self.error = now, ""

    def idle(self):
        """No new frame: after two seconds the studio is gone, and so is the picture."""
        if self.sender is not None and self.last and time.monotonic() - self.last > 2:
            self.last = 0.0
            self.sender.hide()

    def close(self):
        if self.sender is not None:
            self.sender.close()
        self.sender, self.last = None, 0.0
