import array
import ctypes
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import depth_in  # noqa: E402


def compile_fake(name, folder):
    out = os.path.join(folder, name + ".so")
    subprocess.run(["gcc", "-shared", "-fPIC", "-w", "-o", out, str(ROOT / "tests/fixtures" / (name + ".c"))], check=True)
    return out


def first(test, maker, source):
    unit = depth_in.DepthInput({source.partition(":")[0]: maker}, idle=0.3)
    test.addCleanup(unit.close)
    return unit, unit.latest(source, wait=3)


@unittest.skipUnless(shutil.which("gcc") and os.name == "posix", "needs gcc")
class LibraryTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = folder.name

    def test_openni(self):
        path = compile_fake("fake-openni", self.folder)
        with mock.patch.dict(os.environ, {"EIDOLARIUM_OPENNI_LIBRARY": path}):
            unit, frame = first(self, depth_in.OpenNi, "openni:fake/1")
            self.assertEqual(unit.info()["sources"], [{"source": "openni:fake/1", "name": "OpenNI Acme Depth"}])
        seq, width, height, data = frame
        self.assertEqual((width, height, len(data)), (64, 48, 64 * 48 * 2))
        self.assertEqual(set(array.array("H", data)), {3000})
        self.assertGreater(unit.latest("openni:fake/1", seq, wait=1)[0], seq)
        opened = ctypes.CDLL(path).fakeOpened
        self.assertEqual(opened(), 1)
        time.sleep(0.6)
        self.assertEqual(opened(), 0, "nobody asks, so it is let go")
        self.assertIsNone(unit.latest("openni:gone", wait=0.4))
        self.assertIn("stand-in error", unit.error)

    def test_kinect(self):
        path = compile_fake("fake-kinect", self.folder)
        with mock.patch.dict(os.environ, {"EIDOLARIUM_KINECT_LIBRARY": path}):
            unit, frame = first(self, depth_in.KinectV2, "kinect:v2")
        self.assertEqual(frame[1:3], (512, 424))
        self.assertEqual(array.array("H", frame[3])[513], 1)
        unit.close()
        self.assertEqual(ctypes.CDLL(path).fakeLive(), 0)


class ModuleTests(unittest.TestCase):
    def test_realsense(self):
        log = []
        raw = array.array("H", [100] * 12)
        depth = types.SimpleNamespace(get_width=lambda: 4, get_height=lambda: 3, get_data=lambda: raw)
        pipe = types.SimpleNamespace(
            start=lambda config: types.SimpleNamespace(get_device=lambda: types.SimpleNamespace(first_depth_sensor=lambda: types.SimpleNamespace(get_depth_scale=lambda: 0.0001))),
            try_wait_for_frames=lambda ms: (time.sleep(0.01), (True, types.SimpleNamespace(get_depth_frame=lambda: depth)))[1],
            stop=lambda: log.append("stop"))
        device = types.SimpleNamespace(get_info=lambda what: {"s": "123", "n": "Intel RealSense D435"}[what])
        module = types.ModuleType("pyrealsense2")
        module.camera_info = types.SimpleNamespace(serial_number="s", name="n")
        module.stream = types.SimpleNamespace(depth=1)
        module.context = lambda: types.SimpleNamespace(query_devices=lambda: [device])
        module.config = lambda: types.SimpleNamespace(enable_device=log.append, enable_stream=log.append)
        module.pipeline = lambda: pipe
        with mock.patch.dict(sys.modules, {"pyrealsense2": module}):
            unit, frame = first(self, depth_in.RealSense, "realsense:123")
            self.assertEqual(unit.info()["sources"], [{"source": "realsense:123", "name": "Intel RealSense D435"}])
        self.assertEqual(frame[1:], (4, 3, raw.tobytes()))
        self.assertAlmostEqual(unit.scale, 0.1)
        unit.close()
        self.assertEqual(log, ["123", 1, "stop"])

    def test_what_is_missing_is_named(self):
        with mock.patch.dict(sys.modules, {"pyrealsense2": None, "pyzed": None, "pyzed.sl": None}), mock.patch.dict(os.environ, {"EIDOLARIUM_OPENNI_LIBRARY": "/none.so"}):
            unit = depth_in.DepthInput()
            self.addCleanup(unit.close)
            info = unit.info()
        self.assertEqual(info["sources"], [] if sys.platform != "win32" else info["sources"])
        self.assertIn("pip install pyrealsense2", info["makers"][0]["error"])
        self.assertIn("OpenNI 2", info["makers"][3]["error"])
        self.assertIsNone(unit.latest("bogus:1", wait=1))



class OneThreadForOpenNi(unittest.TestCase):
    def test_every_call_comes_from_the_same_living_thread(self):
        run, seen = depth_in.OneThread(), []

        def ask():
            run(lambda: seen.append(threading.current_thread()))

        for _ in range(3):
            t = threading.Thread(target=ask)
            t.start()
            t.join()
        self.assertEqual(len(set(seen)), 1)
        self.assertTrue(seen[0].is_alive())

        def wrong():
            raise OSError("no sensor")

        self.assertRaisesRegex(OSError, "no sensor", run, wrong)
        self.assertEqual(run(max, 2, 3), 3)


if __name__ == "__main__":
    unittest.main()
