import json
import struct
import sys
import unittest
from importlib import util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import bridge  # noqa: E402

spec = util.spec_from_file_location("build_max_device", ROOT / "tools" / "build-max-device.py")
tool = util.module_from_spec(spec)
spec.loader.exec_module(tool)


class MaxDeviceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = (ROOT / "ableton" / "Eidolarium.amxd").read_bytes()
        cls.patcher = json.loads(cls.data[32:-1])["patcher"]
        cls.boxes = {b["box"]["id"]: b["box"] for b in cls.patcher["boxes"]}

    def test_the_file_is_what_the_tool_builds(self):
        self.assertEqual(self.data, tool.build())

    def test_the_container(self):
        self.assertEqual(self.data[:24], b"ampf\4\0\0\0mmmmmeta\4\0\0\0\0\0\0\0")
        self.assertEqual(self.data[24:28], b"ptch")
        self.assertEqual(struct.unpack("<I", self.data[28:32])[0], len(self.data) - 32)

    def test_every_cord_has_two_ends(self):
        self.assertEqual(len(self.boxes), len(self.patcher["boxes"]))
        for line in self.patcher["lines"]:
            (a, out), (b, into) = line["patchline"]["source"], line["patchline"]["destination"]
            self.assertLess(out, self.boxes[a]["numoutlets"], a)
            self.assertLess(into, self.boxes[b]["numinlets"], b)

    def test_eidolarium_knows_every_message(self):
        sent = [b["text"].removeprefix("prepend ") for b in self.boxes.values() if "/eidolarium/" in b.get("text", "")]
        self.assertEqual(len(sent), 14)
        for text in sent:
            address, *args = text.split()
            self.assertIsNotNone(bridge.osc_to_command(address, [float(a) for a in args] or [120 if address.endswith("bpm") else 1]), address)


if __name__ == "__main__":
    unittest.main()
