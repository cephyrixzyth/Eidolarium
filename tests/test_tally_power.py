import ctypes
import os
import shutil
import subprocess
import sys
import tempfile
import time
import types
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import power  # noqa: E402
import tally  # noqa: E402
from video_in import NdiInput  # noqa: E402


class TallyTests(unittest.TestCase):
    def test_a_display_message(self):
        self.assertEqual(tally.umd(1, "Intro é", True), b"\x81\x32Intro ?         ")
        self.assertEqual(len(tally.umd(126, "x" * 40, False)), 18)

    def test_follows_the_studio(self):
        sent = []
        unit = tally.Tally(lambda data, target: sent.append((data[1] & 3, data[2:].decode().strip(), target)))
        unit.update({"playing": True})
        self.assertEqual(sent, [])
        unit.configure({"host": "10.0.0.5", "port": 8900, "address": 3}, lambda h: True)
        unit.update({"playing": True, "cue": "Intro"})
        unit.update({"playing": True, "cue": "Intro"})
        unit.update({"playing": True, "cue": "Intro", "blackout": True})
        unit.close()
        self.assertEqual([s[:2] for s in sent], [(2, "Intro"), (0, "Intro"), (0, "")])
        self.assertEqual(sent[0][2], ("10.0.0.5", 8900))

    @unittest.skipUnless(shutil.which("gcc") and os.name == "posix", "needs gcc")
    def test_the_light_on_an_ndi_camera(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "ndi.so")
            subprocess.run(["gcc", "-shared", "-fPIC", "-w", "-o", path, str(ROOT / "tests/fixtures/fake-ndi.c")], check=True)
            with mock.patch.dict(os.environ, {"EIDOLARIUM_NDI_LIBRARY": path}):
                unit = NdiInput()
                self.addCleanup(unit.close)
                light = ctypes.CDLL(path).fake_tally
                self.assertTrue(unit.latest("FAKE (Bars)", wait=3))
                self.assertEqual(light(), 0)
                unit.on_air = True
                time.sleep(0.2)
                self.assertEqual(light(), 1)
                unit.close()


class PowerTests(unittest.TestCase):
    def test_only_when_allowed_and_never_after_a_cancel(self):
        ran = []
        run = lambda args: ran.append(args) or types.SimpleNamespace(returncode=1, stderr="not permitted")
        self.assertFalse(power.Power(run=run).shut_down()["ok"])
        unit = power.Power(True, run, 0.05)
        self.assertTrue(unit.shut_down()["ok"])
        unit.cancel()
        time.sleep(0.12)
        self.assertEqual(ran, [])
        unit.shut_down()
        unit.shut_down()
        time.sleep(0.12)
        self.assertEqual(ran, [power.command()])
        self.assertEqual(unit.info()["error"], "not permitted")

    def test_each_system(self):
        self.assertEqual([power.command(p)[0] for p in ("win32", "darwin", "linux")], ["shutdown", "osascript", "systemctl"])


if __name__ == "__main__":
    unittest.main()
