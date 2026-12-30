"""OSCQuery tree and server (oscquery.py). Run with  python3 -m unittest tests/test_oscquery.py"""
import json
import pathlib
import re
import sys
import unittest
from unittest import mock
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import oscquery  # noqa: E402
from bridge import osc_to_command  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent


def leaves(node):
    if "CONTENTS" in node:
        for child in node["CONTENTS"].values():
            yield from leaves(child)
    if "TYPE" in node:
        yield node


class OscQueryTest(unittest.TestCase):
    def test_targets_match_the_studio(self):
        js = (ROOT / "performance-model.js").read_text()
        block = js[js.index("export const TARGETS = ["):js.index("];", js.index("export const TARGETS = ["))]
        studio = [(m[0], m[1], float(m[2]), float(m[3])) for m in re.findall(r"\['([\w.]+)', '([^']+)', ([-\d.]+), ([-\d.]+)\]", block)]
        self.assertEqual(studio, [(k, label, float(lo), float(hi)) for k, label, lo, hi in oscquery.SET_TARGETS])

    def test_every_writable_address_is_one_eidolarium_understands(self):
        state = {"cues": ["Intro", "Drop"], "actions": [{"id": "nextCue", "label": "Go"}],
                 "macros": [{"name": "Wash", "value": 0.25}], "bpm": 128.0, "blackout": True,
                 "audio": {"bass": 0.5}}
        tree = oscquery.build_tree(state)
        writable = [n for n in leaves(tree) if n.get("ACCESS", 0) & 2]
        self.assertGreater(len(writable), 60)
        for node in writable:
            args = [{"s": "hello", "i": 1, "f": 0.5}[kind] for kind in node["TYPE"]]
            if node["TYPE"] == "f" and "RANGE" in node:
                args = [(node["RANGE"][0]["MIN"] + node["RANGE"][0]["MAX"]) / 2]
            if node["FULL_PATH"] == "/eidolarium/beat":
                args = [1]
            self.assertIsNotNone(osc_to_command(node["FULL_PATH"], args), node["FULL_PATH"])
        self.assertEqual(oscquery.find(tree, "/eidolarium/macro/1")["VALUE"], [0.25])
        self.assertEqual(oscquery.find(tree, "/eidolarium/macro/1")["DESCRIPTION"], "Wash")
        self.assertEqual(oscquery.find(tree, "/eidolarium/blackout")["VALUE"], [1])
        self.assertEqual(oscquery.find(tree, "/eidolarium/raw/look.hue")["RANGE"], [{"MIN": -180, "MAX": 180}])
        self.assertIn("Drop", oscquery.find(tree, "/eidolarium/cue/2")["DESCRIPTION"])
        self.assertEqual(oscquery.find(tree, "/eidolarium/audio/bass")["VALUE"], [0.5])
        self.assertIsNone(oscquery.find(tree, "/eidolarium/nope"))

    def test_clip_addresses_follow_the_grid_size(self):
        self.assertIsNotNone(oscquery.find(oscquery.build_tree({}), "/eidolarium/clip/3/8"))
        self.assertIsNone(oscquery.find(oscquery.build_tree({}), "/eidolarium/clip/4/1"))
        tree = oscquery.build_tree({"clipLayers": 22, "clipColumns": 10})
        self.assertIsNotNone(oscquery.find(tree, "/eidolarium/clip/22/10"))
        self.assertIsNone(oscquery.find(tree, "/eidolarium/clip/22/11"))
        self.assertIsNotNone(osc_to_command("/eidolarium/clip/22/10", [1]))
        self.assertEqual(osc_to_command("/eidolarium/clip/column/3", [1]), {"type": "clip", "column": 2})
        self.assertIsNone(osc_to_command("/eidolarium/clip/column/0", [1]))
        tree = oscquery.build_tree({"clipLayers": 99, "clipColumns": True})
        self.assertIsNone(oscquery.find(tree, "/eidolarium/clip/4/1"), "an impossible size falls back to 3 x 8")

    def test_the_network_is_told_where_it_is(self):
        with mock.patch.object(oscquery, "Announcer") as announcer:
            oscquery.OscQueryServer(0, dict).close()
            announcer.assert_not_called()
            server = oscquery.OscQueryServer(0, dict, addresses=lambda: ["192.168.1.20"])
            self.assertEqual(announcer.call_args.args[:3], ("_oscjson._tcp", "Eidolarium", server.port))
            announcer.return_value.start.assert_called_once()
            server.close()
            announcer.return_value.stop.assert_called_once()

    def test_server_answers_tree_attributes_and_host_info(self):
        server = oscquery.OscQueryServer(0, lambda: oscquery.build_tree({"bpm": 120.0}), osc_port=9000)
        try:
            base = "http://127.0.0.1:%d" % server.port
            def get(path):
                with urllib.request.urlopen(base + path, timeout=5) as r:
                    return r.status, (json.loads(r.read() or b"null"))
            status, root = get("/")
            self.assertEqual(status, 200)
            self.assertIn("eidolarium", root["CONTENTS"])
            self.assertEqual(get("/?HOST_INFO")[1]["OSC_PORT"], 9000)
            self.assertEqual(get("/eidolarium/bpm?VALUE")[1], {"VALUE": [120.0]})
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                get("/eidolarium/missing")
            self.assertEqual(ctx.exception.code, 404)
        finally:
            server.close()


if __name__ == "__main__":
    unittest.main()
