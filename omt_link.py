"""Send the program and receive video and audio over Open Media Transport (OMT).

OMT is an open way to send video between programs and computers on a network.
Its library, libomt, is loaded with ctypes like the NDI runtime. It comes with
the Python package cyomtlib, or from a folder: see library_candidates().
"""
import ctypes
import importlib.util
import pathlib
import sys
import threading
import time

import legacy
from video_in import NdiInput, copy_planes, copy_rows, copy_sound
from video_out import fourcc

FRAME_VIDEO, FRAME_AUDIO = 2, 4
CODEC_BGRA, CODEC_UYVY = fourcc(b"BGRA"), fourcc(b"UYVY")
FLAG_ALPHA = 2
WANT_UYVY_OR_BGRA, WANT_BGRA = 1, 2
RECEIVE_PREVIEW = 1
QUALITY_DEFAULT = 0
MAX_SOURCES = 64
AVAHI_SOCKETS = ("/run/avahi-daemon/socket", "/var/run/avahi-daemon/socket")
INSTALL = "OMT needs its library: run  %s -m pip install cyomtlib  and restart Eidolarium." % (
    "py -3" if sys.platform.startswith("win") else "python3")
NO_AVAHI = "OMT needs the Avahi service on Linux: install and start avahi-daemon, or give a discovery server with --omt-discovery."


class OmtFrame(ctypes.Structure):
    _fields_ = [
        ("type", ctypes.c_int),
        ("timestamp", ctypes.c_int64),
        ("codec", ctypes.c_int),
        ("width", ctypes.c_int),
        ("height", ctypes.c_int),
        ("stride", ctypes.c_int),
        ("flags", ctypes.c_int),
        ("frame_rate_n", ctypes.c_int),
        ("frame_rate_d", ctypes.c_int),
        ("aspect", ctypes.c_float),
        ("color_space", ctypes.c_int),
        ("sample_rate", ctypes.c_int),
        ("channels", ctypes.c_int),
        ("samples", ctypes.c_int),
        ("data", ctypes.c_void_p),
        ("length", ctypes.c_int),
        ("packed", ctypes.c_void_p),
        ("packed_length", ctypes.c_int),
        ("metadata", ctypes.c_void_p),
        ("metadata_length", ctypes.c_int),
    ]


class OmtTally(ctypes.Structure):
    _fields_ = [("preview", ctypes.c_int), ("program", ctypes.c_int)]


def library_name(kind, platform=sys.platform):
    return kind + (".dll" if platform.startswith("win") else ".dylib" if platform == "darwin" else ".so")


def library_candidates(folder=None):
    """(path, looks after itself without Avahi) in the order to try: one named on purpose,
    the cyomtlib package, the omt folder in Eidolarium's own data folder, the system's."""
    name = library_name("libomt")
    chosen = legacy.env("OMT_LIBRARY")
    if chosen:
        yield chosen, False
    try:
        package = importlib.util.find_spec("cyomtlib")
    except (ImportError, ValueError):
        package = None
    for place in (package.submodule_search_locations or []) if package else []:
        yield str(pathlib.Path(place) / "_native" / name), True
    yield str(pathlib.Path(folder or legacy.data_folder()) / "omt" / name), False
    yield name, False


PROTOTYPES = {
    "omt_discovery_getaddresses": (ctypes.POINTER(ctypes.c_char_p), [ctypes.POINTER(ctypes.c_int)]),
    "omt_receive_create": (ctypes.c_void_p, [ctypes.c_char_p, ctypes.c_int, ctypes.c_int, ctypes.c_int]),
    "omt_receive_destroy": (None, [ctypes.c_void_p]),
    "omt_receive": (ctypes.POINTER(OmtFrame), [ctypes.c_void_p, ctypes.c_int, ctypes.c_int]),
    "omt_receive_settally": (None, [ctypes.c_void_p, ctypes.POINTER(OmtTally)]),
    "omt_send_create": (ctypes.c_void_p, [ctypes.c_char_p, ctypes.c_int]),
    "omt_send_destroy": (None, [ctypes.c_void_p]),
    "omt_send": (ctypes.c_int, [ctypes.c_void_p, ctypes.POINTER(OmtFrame)]),
    "omt_send_connections": (ctypes.c_int, [ctypes.c_void_p]),
    "omt_send_gettally": (ctypes.c_int, [ctypes.c_void_p, ctypes.c_int, ctypes.POINTER(OmtTally)]),
    "omt_setloggingfilename": (None, [ctypes.c_char_p]),
    "omt_settings_set_string": (None, [ctypes.c_char_p, ctypes.c_char_p]),
}


class Library:
    """The one copy of libomt that the output and both inputs share."""

    def __init__(self, candidates=library_candidates, load=ctypes.CDLL, platform=sys.platform):
        self.candidates, self.load, self.platform = candidates, load, platform
        self.lock = threading.Lock()
        self.found = None
        self.discovery = ""

    def use_discovery_server(self, address):
        """Find sources through a discovery server instead of the network's own way. Before the first use."""
        host, _, port = address.strip().removeprefix("omt://").rpartition(":")
        if not host or not port.isdigit() or not 0 < int(port) < 65536 or any(c.isspace() or c in "/@" for c in host):
            raise ValueError("Enter the OMT discovery server's address, such as 10.0.0.5:6399.")
        self.discovery = "omt://%s:%s" % (host, port)

    def __call__(self):
        """(library, "") or (None, what to do)."""
        with self.lock:
            if self.found is None:
                self.found = self._find()
            return self.found

    def _find(self):
        for path, copes in self.candidates():
            folder = pathlib.Path(path).parent
            try:
                # Its video codec sits beside it; loaded first, it is found anywhere.
                codec = folder / library_name("libvmx", self.platform)
                if codec.is_file():
                    self.load(str(codec))
                lib = self.load(path)
                for name, (result, arguments) in PROTOTYPES.items():
                    function = getattr(lib, name)
                    function.restype, function.argtypes = result, arguments
            except (OSError, AttributeError):
                continue
            # The library as published ends the whole launcher when Avahi is not there.
            if (self.platform.startswith("linux") and not copes and not self.discovery
                    and not any(pathlib.Path(s).exists() for s in AVAHI_SOCKETS)):
                return None, NO_AVAHI
            lib.omt_setloggingfilename(None)
            if self.discovery:
                lib.omt_settings_set_string(b"DiscoveryServer", self.discovery.encode())
            return lib, ""
        return None, INSTALL


LIBRARY = Library()


def swap_red_blue(picture):
    """RGBA to BGRA and back, as a new bytearray."""
    out = bytearray(picture)
    out[0::4], out[2::4] = picture[2::4], picture[0::4]
    return out


class OmtOutput:
    label = "OMT"

    def __init__(self, loader=None):
        self.loader = loader or LIBRARY
        self.lib = None
        self.sender = None
        self.name = ""
        self.error = ""
        self.receivers = 0
        self.checked = 0.0
        self.tally = ""
        self.alpha = False

    def options(self, cfg):
        self.alpha = bool(cfg.get("alpha"))

    def available(self):
        if self.lib is None:
            self.lib, self.error = self.loader()
        return self.lib is not None

    def open(self, name):
        if not self.available():
            return False
        if self.sender and self.name == name:
            return True
        self.close()
        self.sender = self.lib.omt_send_create(name.encode("utf-8"), QUALITY_DEFAULT) or None
        self.name = name
        self.error = "" if self.sender else "OMT could not create the source " + name + "."
        return bool(self.sender)

    def send(self, frame, width, height, fps):
        if not self.sender:
            return
        now = time.monotonic()
        if now - self.checked > 1:
            self.checked = now
            self.receivers = max(0, self.lib.omt_send_connections(self.sender))
            tally = OmtTally()
            self.lib.omt_send_gettally(self.sender, 0, ctypes.byref(tally))
            self.tally = "program" if tally.program else "preview" if tally.preview else ""
        if not self.receivers:
            return  # Nobody watches: save the work.
        picture = swap_red_blue(frame)
        data = (ctypes.c_uint8 * len(picture)).from_buffer(picture)
        video = OmtFrame(
            type=FRAME_VIDEO, timestamp=int(now * 10_000_000), codec=CODEC_BGRA, width=width, height=height,
            stride=width * 4, flags=FLAG_ALPHA if self.alpha else 0, frame_rate_n=max(1, round(fps * 1000)),
            frame_rate_d=1000, aspect=width / height, data=ctypes.addressof(data), length=len(picture))
        self.lib.omt_send(self.sender, ctypes.byref(video))

    def close(self):
        if self.sender:
            self.lib.omt_send_destroy(self.sender)
        self.sender = None
        self.receivers = 0
        self.tally = ""


class OmtInput(NdiInput):
    """One OMT source's video or audio, received like NDI."""

    label = "OMT"

    def __init__(self, loader=None, **options):
        super().__init__(loader or LIBRARY, **options)
        self.old_colours = ""  # A source whose YUV has the colours of small pictures (BT.601).

    def _refused(self, lib):
        return ""

    def sources(self):
        if not self.available():
            return []
        with self.lock:
            count = ctypes.c_int(0)
            found = None if self.closed else self.lib.omt_discovery_getaddresses(ctypes.byref(count))
            names = [found[i].decode("utf-8", "replace") for i in range(min(count.value, MAX_SOURCES)) if found[i]] if found else []
        return sorted(set(names))

    def compact(self):
        return super().compact() and self.old_colours != self.source

    def _connect(self, lib, source, preview, compact):
        return lib.omt_receive_create(
            source.encode("utf-8"), FRAME_AUDIO if self.audio else FRAME_VIDEO,
            WANT_UYVY_OR_BGRA if compact else WANT_BGRA, RECEIVE_PREVIEW if preview else 0)

    def _disconnect(self, lib, recv):
        lib.omt_receive_destroy(recv)

    def _tell(self, lib, recv, on_air):
        lib.omt_receive_settally(recv, ctypes.byref(OmtTally(0, int(on_air))))

    def _capture(self, lib, recv):
        got = lib.omt_receive(recv, FRAME_AUDIO if self.audio else FRAME_VIDEO, 200)
        if not got:
            return None
        frame = got.contents
        if self.audio:
            return copy_sound(frame.data, frame.sample_rate, frame.channels, frame.samples)
        width, height = frame.width, frame.height
        if width < 2 or height < 1 or not frame.data:
            return None
        if frame.codec == CODEC_UYVY:
            if (frame.color_space or (601 if height < 720 else 709)) != 709:
                self.old_colours = self.source
                return None
            return width - width % 2, height, copy_planes(frame.data, width - width % 2, height, frame.stride or width * 2)
        if frame.codec == CODEC_BGRA:
            picture = swap_red_blue(copy_rows(frame.data, width, height, frame.stride or width * 4))
            if not frame.flags & FLAG_ALPHA:
                picture[3::4] = b"\xff" * (width * height)
            return width, height, picture
        return None
