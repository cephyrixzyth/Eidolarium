import json
import pathlib
import re
import unittest

import bridge
import oscquery

ROOT = pathlib.Path(__file__).resolve().parent.parent


class ControlSurfaceTest(unittest.TestCase):
    def test_param_and_color_commands(self):
        ok = bridge.clean_command
        self.assertEqual(ok({"type": "param", "index": 2, "value": 7}), {"type": "param", "index": 2, "value": 1.0, "axis": None})
        self.assertEqual(ok({"type": "param", "index": 2, "value": 0.5, "axis": "y"})["axis"], "y")
        self.assertIsNone(ok({"type": "param", "index": 2, "value": 0.5, "axis": "z"}))
        self.assertIsNone(ok({"type": "param", "index": -1, "value": 0.5}))
        self.assertIsNone(ok({"type": "param", "index": True, "value": 0.5}))
        self.assertEqual(ok({"type": "color", "target": "param.2", "value": "#FF00aa"})["value"], "#ff00aa")
        self.assertIsNone(ok({"type": "color", "target": "text", "value": "url(x)"}))
        self.assertIsNone(ok({"type": "color", "target": "text", "value": "#gggggg"}))

    def test_osc(self):
        osc = bridge.osc_to_command
        self.assertEqual(osc("/eidolarium/param/3", [0.5])["index"], 2)
        self.assertEqual(osc("/eidolarium/param/3/x", [0.5])["axis"], "x")
        self.assertIsNone(osc("/eidolarium/param/0", [0.5]))
        self.assertIsNone(osc("/eidolarium/param/3", ["a"]))
        self.assertEqual(osc("/eidolarium/color/text", ["#ffffff"])["target"], "text")

    def test_pages_travel_apart_from_the_state(self):
        hub = bridge.Hub(4863)
        try:
            pages = {"pages": [{"name": "Main", "widgets": []}]}
            hub.set_state({"scene": "A", "surfaces": pages})
            self.assertNotIn("surfaces", hub.state)
            first = hub.state["surfacesVersion"]
            self.assertTrue(first)
            self.assertEqual(hub.surfaces, pages)
            hub.set_state({"scene": "B", "surfaces": json.loads(json.dumps(pages))})
            self.assertEqual(hub.state["surfacesVersion"], first)
            hub.set_state({"scene": "B", "surfaces": {"pages": pages["pages"] * 2}})
            self.assertNotEqual(hub.state["surfacesVersion"], first)
            hub.set_state({"scene": "B", "surfaces": None})
            self.assertEqual(hub.state["surfacesVersion"], "")
        finally:
            hub.close()

    def test_oscquery_lists_parameters(self):
        tree = oscquery.build_tree({"params": [{"label": "Zoom", "v": 0.3}, {"label": "Centre", "v": [0.1, 0.2]}, {"label": "Tint", "v": "#ffffff"}]})
        params = tree["CONTENTS"]["eidolarium"]["CONTENTS"]["param"]["CONTENTS"]
        self.assertEqual(params["1"]["DESCRIPTION"], "Zoom")
        self.assertEqual(params["2"]["CONTENTS"]["y"]["VALUE"], [0.2])
        self.assertNotIn("3", params)

    def test_phone_files_import_only_served_files(self):
        """The remote port serves a fixed list; a module it needs must be on it."""
        for name in bridge.REMOTE_FILES:
            if name.endswith(".js"):
                for needed in re.findall(r"""(?:from |import\()'\./([\w.-]+)'""", (ROOT / name).read_text("utf-8")):
                    self.assertIn(needed, bridge.REMOTE_FILES, name)


if __name__ == "__main__":
    unittest.main()
