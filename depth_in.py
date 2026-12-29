"""Depth sensors for the studio: Intel RealSense, Stereolabs ZED, Kinect for Xbox One and
whatever OpenNI 2 knows (Kinect 360, Orbbec Astra, PrimeSense, Structure).

Each maker's own software has to be installed; nothing of it comes with Eidolarium. The
launcher passes the distances on as they are, 16 bits a pixel, and depth-sensor.js turns
them into a picture. A sensor runs while the studio asks for it and stops soon after.
"""
import ctypes
import importlib
import os
import queue
import sys
import threading
import time

IDLE_SECONDS = 5.0
LIST_SECONDS = 4.0


class RealSense:
    label = "RealSense"
    need = "pip install pyrealsense2"

    def __init__(self):
        self.rs = importlib.import_module("pyrealsense2")

    def list(self):
        info = self.rs.camera_info
        return [(d.get_info(info.serial_number), d.get_info(info.name)) for d in self.rs.context().query_devices()]

    def open(self, serial):
        rs = self.rs
        config = rs.config()
        config.enable_device(serial)
        config.enable_stream(rs.stream.depth)
        pipe = rs.pipeline()
        profile = pipe.start(config)
        return RealSenseStream(pipe, profile.get_device().first_depth_sensor().get_depth_scale() * 1000)


class RealSenseStream:
    def __init__(self, pipe, scale):
        self.pipe, self.scale = pipe, scale

    def read(self):
        ok, frames = self.pipe.try_wait_for_frames(200)
        depth = frames.get_depth_frame() if ok else None
        return (depth.get_width(), depth.get_height(), bytes(memoryview(depth.get_data()))) if depth else None

    def close(self):
        self.pipe.stop()


class Zed:
    label = "ZED"
    need = "the ZED SDK with its Python API"

    def __init__(self):
        self.sl = importlib.import_module("pyzed.sl")

    def list(self):
        return [(str(d.serial_number), str(d.camera_model)) for d in self.sl.Camera.get_device_list()]

    def open(self, serial):
        sl = self.sl
        init = sl.InitParameters()
        init.set_from_serial_number(int(serial))
        init.coordinate_units = sl.UNIT.MILLIMETER
        camera = sl.Camera()
        result = camera.open(init)
        if result != sl.ERROR_CODE.SUCCESS:
            camera.close()
            raise OSError(str(result))
        return ZedStream(sl, camera)


class ZedStream:
    scale = 1

    def __init__(self, sl, camera):
        self.sl, self.camera, self.mat = sl, camera, sl.Mat()

    def read(self):
        sl = self.sl
        if self.camera.grab() != sl.ERROR_CODE.SUCCESS:
            time.sleep(0.02)
            return None
        self.camera.retrieve_measure(self.mat, sl.MEASURE.DEPTH_U16_MM, sl.MEM.CPU, sl.Resolution(640, 360))
        data = self.mat.get_data()
        return data.shape[1], data.shape[0], data.tobytes()

    def close(self):
        self.camera.close()


# -- OpenNI 2 --------------------------------------------------------------------

class OniVideoMode(ctypes.Structure):
    _fields_ = [("format", ctypes.c_int), ("width", ctypes.c_int), ("height", ctypes.c_int), ("fps", ctypes.c_int)]


class OniDeviceInfo(ctypes.Structure):
    _fields_ = [("uri", ctypes.c_char * 256), ("vendor", ctypes.c_char * 256), ("name", ctypes.c_char * 256),
                ("usb_vendor", ctypes.c_uint16), ("usb_product", ctypes.c_uint16)]


class OniFrame(ctypes.Structure):
    _fields_ = [("size", ctypes.c_int), ("data", ctypes.c_void_p), ("sensor", ctypes.c_int), ("timestamp", ctypes.c_uint64),
                ("index", ctypes.c_int), ("width", ctypes.c_int), ("height", ctypes.c_int), ("mode", OniVideoMode),
                ("cropping", ctypes.c_int), ("crop_x", ctypes.c_int), ("crop_y", ctypes.c_int), ("stride", ctypes.c_int)]


ONI_API, ONI_DEPTH, ONI_TENTH_MM = 2002, 3, 101


def openni_candidates():
    own = os.environ.get("EIDOLARIUM_OPENNI_LIBRARY")
    if own:
        return [own]
    name = {"win32": "OpenNI2.dll", "darwin": "libOpenNI2.dylib"}.get(sys.platform, "libOpenNI2.so")
    folders = [os.environ.get(k) for k in ("OPENNI2_REDIST64", "OPENNI2_REDIST")]
    return [os.path.join(f, name) for f in folders if f] + [name] + ([name + ".0"] if name.endswith(".so") else [])


class OneThread:
    """Runs everything it is given on one thread that never ends. OpenNI remembers each thread
    that called it and asks about it later, which crashes the program once that thread is gone."""

    def __init__(self):
        self.jobs = queue.SimpleQueue()
        threading.Thread(target=self._work, daemon=True).start()

    def _work(self):
        while True:
            job, answer = self.jobs.get()
            try:
                answer.put((job(), None))
            except BaseException as exc:
                answer.put((None, exc))
            del job, answer

    def __call__(self, job, *args):
        answer = queue.SimpleQueue()
        self.jobs.put((lambda: job(*args), answer))
        value, wrong = answer.get()
        if wrong is not None:
            raise wrong
        return value


class OpenNi:
    label = "OpenNI"
    need = "OpenNI 2 and the sensor's driver"

    def __init__(self):
        self.run = OneThread()
        self.run(self._load)

    def _load(self):
        for name in openni_candidates():
            try:
                self.lib = lib = ctypes.CDLL(name)
                break
            except OSError:
                continue
        else:
            raise ImportError("OpenNI 2 was not found.")
        lib.oniGetExtendedError.restype = ctypes.c_char_p
        lib.oniGetDeviceList.argtypes = [ctypes.POINTER(ctypes.POINTER(OniDeviceInfo)), ctypes.POINTER(ctypes.c_int)]
        lib.oniReleaseDeviceList.argtypes = [ctypes.POINTER(OniDeviceInfo)]
        lib.oniDeviceOpen.argtypes = [ctypes.c_char_p, ctypes.POINTER(ctypes.c_void_p)]
        lib.oniDeviceClose.argtypes = [ctypes.c_void_p]
        lib.oniDeviceCreateStream.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.POINTER(ctypes.c_void_p)]
        lib.oniStreamReadFrame.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.POINTER(OniFrame))]
        lib.oniWaitForAnyStream.argtypes = [ctypes.POINTER(ctypes.c_void_p), ctypes.c_int, ctypes.POINTER(ctypes.c_int), ctypes.c_int]
        lib.oniFrameRelease.argtypes = [ctypes.POINTER(OniFrame)]
        for name in ("oniStreamStart", "oniStreamStop", "oniStreamDestroy"):
            getattr(lib, name).argtypes = [ctypes.c_void_p]
        for name in ("oniStreamStop", "oniStreamDestroy", "oniFrameRelease"):
            getattr(lib, name).restype = None
        self.check(lib.oniInitialize(ONI_API))

    def check(self, status):
        if status:
            raise OSError((self.lib.oniGetExtendedError() or b"").decode("utf-8", "replace").strip() or "OpenNI error %d" % status)

    def list(self):
        return self.run(self._list)

    def _list(self):
        devices, count = ctypes.POINTER(OniDeviceInfo)(), ctypes.c_int()
        self.check(self.lib.oniGetDeviceList(ctypes.byref(devices), ctypes.byref(count)))
        try:
            return [(d.uri.decode("utf-8", "replace"), (d.vendor + b" " + d.name).decode("utf-8", "replace").strip()) for d in devices[:count.value]]
        finally:
            self.lib.oniReleaseDeviceList(devices)

    def open(self, uri):
        return self.run(OpenNiStream, self, uri)


class OpenNiStream:
    scale = 1

    def __init__(self, api, uri):
        self.api, self.lib = api, api.lib
        self.device, self.stream = ctypes.c_void_p(), ctypes.c_void_p()
        api.check(self.lib.oniDeviceOpen(uri.encode(), ctypes.byref(self.device)))
        try:
            api.check(self.lib.oniDeviceCreateStream(self.device, ONI_DEPTH, ctypes.byref(self.stream)))
            api.check(self.lib.oniStreamStart(self.stream))
        except OSError:
            self._close()
            raise

    def read(self):
        return self.api.run(self._read)

    def _read(self):
        ready = ctypes.c_int()
        if self.lib.oniWaitForAnyStream(ctypes.byref(self.stream), 1, ctypes.byref(ready), 200):
            time.sleep(0.005)
            return None
        frame = ctypes.POINTER(OniFrame)()
        self.api.check(self.lib.oniStreamReadFrame(self.stream, ctypes.byref(frame)))
        try:
            f = frame.contents
            self.scale = 0.1 if f.mode.format == ONI_TENTH_MM else 1
            return f.width, f.height, b"".join(ctypes.string_at(f.data + y * f.stride, f.width * 2) for y in range(f.height))
        finally:
            self.lib.oniFrameRelease(frame)

    def close(self):
        self.api.run(self._close)

    def _close(self):
        if self.stream:
            self.lib.oniStreamStop(self.stream)
            self.lib.oniStreamDestroy(self.stream)
        if self.device:
            self.lib.oniDeviceClose(self.device)
        self.stream = self.device = None


# -- Kinect for Xbox One and Kinect for Windows v2 -------------------------------------
# Kinect20.dll speaks COM. Only these few entries of its tables are needed.
RELEASE = 2
SENSOR_OPEN, SENSOR_CLOSE, SENSOR_DEPTH = 6, 7, 11
SOURCE_READER, READER_LATEST, FRAME_COPY = 7, 6, 3
KINECT_SIZE = 512, 424


def com(pointer, index, *args):
    table = ctypes.cast(pointer, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
    call = getattr(ctypes, "WINFUNCTYPE", ctypes.CFUNCTYPE)(ctypes.c_int32, ctypes.c_void_p, *(type(a) for a in args))(table[index])
    return call(pointer, *args)


class KinectV2:
    label = "Kinect"
    need = "the Kinect for Windows SDK 2.0"

    def __init__(self):
        name = os.environ.get("EIDOLARIUM_KINECT_LIBRARY") or ("Kinect20.dll" if sys.platform == "win32" else "")
        if not name:
            raise ImportError("Only on Windows.")
        try:
            self.lib = getattr(ctypes, "WinDLL", ctypes.CDLL)(name)
        except OSError as exc:
            raise ImportError(str(exc)) from exc

    def list(self):
        # The library cannot tell whether one is plugged in before it runs.
        return [("v2", "for Xbox One")]

    def open(self, _):
        return KinectStream(self.lib)


class KinectStream:
    scale = 1

    def __init__(self, lib):
        self.sensor, self.source, self.reader = ctypes.c_void_p(), ctypes.c_void_p(), ctypes.c_void_p()
        self.buffer = (ctypes.c_uint16 * (KINECT_SIZE[0] * KINECT_SIZE[1]))()
        if lib.GetDefaultKinectSensor(ctypes.byref(self.sensor)) < 0 or not self.sensor:
            raise OSError("no Kinect was found")
        into = lambda p: ctypes.cast(ctypes.byref(p), ctypes.c_void_p)
        if (com(self.sensor, SENSOR_OPEN) < 0 or com(self.sensor, SENSOR_DEPTH, into(self.source)) < 0
                or com(self.source, SOURCE_READER, into(self.reader)) < 0):
            self.close()
            raise OSError("the Kinect did not start")

    def read(self):
        frame = ctypes.c_void_p()
        if com(self.reader, READER_LATEST, ctypes.cast(ctypes.byref(frame), ctypes.c_void_p)) < 0 or not frame:
            time.sleep(0.008)
            return None
        try:
            if com(frame, FRAME_COPY, ctypes.c_uint32(len(self.buffer)), ctypes.cast(self.buffer, ctypes.c_void_p)) < 0:
                return None
            return *KINECT_SIZE, bytes(self.buffer)
        finally:
            com(frame, RELEASE)

    def close(self):
        for part in (self.reader, self.source):
            if part:
                com(part, RELEASE)
        if self.sensor:
            com(self.sensor, SENSOR_CLOSE)
            com(self.sensor, RELEASE)
        self.sensor = self.source = self.reader = None


MAKERS = {"realsense": RealSense, "zed": Zed, "kinect": KinectV2, "openni": OpenNi}


class DepthInput:
    """One running sensor. Sources are "maker:id"."""
    audio = False

    def __init__(self, makers=MAKERS, idle=IDLE_SECONDS):
        self.makers, self.idle = makers, idle
        self.loaded, self.missing = {}, {}
        self.lock = threading.Condition()
        self.listing = threading.Lock()
        self.listed, self.listed_at = [], None
        self.source, self.frame, self.seq, self.scale = "", None, 0, 1
        self.wanted, self.thread, self.closed, self.error = 0.0, None, False, ""

    def maker(self, kind):
        if kind not in self.loaded and kind not in self.missing:
            try:
                self.loaded[kind] = self.makers[kind]()
            except ImportError:
                self.missing[kind] = "Needs " + self.makers[kind].need + "."
            except Exception as exc:  # Third-party software may fail in its own ways.
                self.missing[kind] = str(exc)[:200] or "It could not start."
        return self.loaded.get(kind)

    def info(self):
        with self.listing:
            if self.listed_at is None or time.monotonic() - self.listed_at > LIST_SECONDS:
                found = []
                for kind in self.makers:
                    maker = self.maker(kind)
                    try:
                        found += [{"source": kind + ":" + key, "name": maker.label + " " + name if maker.label.lower() not in name.lower() else name}
                                  for key, name in (maker.list() if maker else [])]
                    except Exception as exc:
                        self.error = "%s: %s" % (maker.label, exc)
                self.listed, self.listed_at = found, time.monotonic()
            return {"sources": self.listed, "makers": [{"name": m.label, "ready": k in self.loaded, "error": self.missing.get(k, "")} for k, m in self.makers.items()],
                    "error": self.error, "watching": self.source if self.thread else ""}

    def latest(self, source, after=0, preview=False, wait=0.0):
        if source.partition(":")[0] not in self.makers:
            return None
        with self.lock:
            if self.closed:
                return None
            self.wanted = time.monotonic()
            if source != self.source or not self.thread:
                self.source, self.frame = source, None
                self.lock.notify_all()
                if not self.thread:
                    self.thread = threading.Thread(target=self._loop, daemon=True)
                    self.thread.start()
            self.lock.wait_for(lambda: self.closed or source != self.source or (self.frame and self.seq > after), wait)
            return self.frame if source == self.source and self.frame and self.seq > after else None

    def _loop(self):
        while True:
            with self.lock:
                if self.closed or time.monotonic() - self.wanted > self.idle:
                    self.thread, self.frame = None, None
                    self.lock.notify_all()
                    return
                source = self.source
            try:
                self._watch(source)
            except Exception as exc:  # A sensor that is unplugged, busy or missing.
                self.error = "%s: %s" % (source.partition(":")[0], exc or "it stopped")
                with self.lock:
                    self.lock.wait_for(lambda: self.closed or source != self.source, 1)

    def _watch(self, source):
        kind, _, key = source.partition(":")
        with self.listing:
            maker = self.maker(kind)
        if not maker:
            raise OSError(self.missing[kind])
        stream = maker.open(key)
        try:
            while not self.closed and source == self.source and time.monotonic() - self.wanted <= self.idle:
                got = stream.read()
                if not got:
                    continue
                self.error = ""
                with self.lock:
                    if source == self.source:
                        self.seq += 1
                        self.frame, self.scale = (self.seq, *got), stream.scale
                        self.lock.notify_all()
        finally:
            stream.close()

    def close(self):
        with self.lock:
            self.closed = True
            thread = self.thread
            self.lock.notify_all()
        if thread:
            thread.join(2)
