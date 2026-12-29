"""The control surface script for Ableton Live, with a stand-in for Live."""
import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import bridge  # noqa: E402

spec = importlib.util.spec_from_file_location("ableton_eidolarium", ROOT / "ableton" / "Eidolarium" / "__init__.py")
script = importlib.util.module_from_spec(spec)
spec.loader.exec_module(script)


class Listeners:
    """Live's listeners: add_x_listener, remove_x_listener and x_has_listener for each property."""

    def __init__(self, **values):
        self.__dict__.update(values, heard={})

    def __getattr__(self, name):
        for start, end, act in (("add_", "_listener", "append"), ("remove_", "_listener", "remove")):
            if name.startswith(start) and name.endswith(end):
                return getattr(self.heard.setdefault(name[len(start):-len(end)], []), act)
        if name.endswith("_has_listener"):
            return lambda f: f in self.heard.get(name[:-len("_has_listener")], [])
        raise AttributeError(name)

    def change(self, name, value):
        setattr(self, name, value)
        for f in list(self.heard.get(name, [])):
            f()


class ScriptTests(unittest.TestCase):
    def setUp(self):
        self.scenes = [Listeners(name=n, is_triggered=False) for n in ("Intro", "Refrão", "Drop")]
        self.song = Listeners(scenes=list(self.scenes))
        self.sent = []
        self.script = script.Eidolarium(Listeners(song=lambda: self.song), send=self.sent.append)

    def commands(self):
        out = [bridge.osc_to_command(address, args) for data in self.sent for address, args in bridge.osc_parse(data)]
        self.sent.clear()
        return out

    def test_a_scene_counts_when_live_starts_it(self):
        self.scenes[1].change("is_triggered", True)
        self.assertEqual(self.commands(), [])
        self.scenes[1].change("is_triggered", False)
        self.assertEqual(self.commands(), [{"type": "liveScene", "index": 1, "name": "Refrão"}])

    def test_a_scene_that_was_replaced_before_it_started_does_nothing(self):
        self.scenes[0].change("is_triggered", True)
        self.scenes[2].change("is_triggered", True)
        self.scenes[0].change("is_triggered", False)
        self.assertEqual(self.commands(), [])
        self.scenes[2].change("is_triggered", False)
        self.assertEqual([c["index"] for c in self.commands()], [2])

    def test_added_and_moved_scenes_are_followed(self):
        new = Listeners(name="Break", is_triggered=False)
        self.song.change("scenes", [new, *self.scenes[1:]])
        self.assertEqual(self.scenes[0].heard["is_triggered"], [])
        self.assertEqual(len(self.scenes[1].heard["is_triggered"]), 1)
        for scene in (new, self.scenes[1]):
            scene.change("is_triggered", True)
            scene.change("is_triggered", False)
        self.assertEqual([(c["index"], c["name"]) for c in self.commands()], [(0, "Break"), (1, "Refrão")])
        self.script.disconnect()
        self.assertEqual((self.song.heard["scenes"], new.heard["is_triggered"]), ([], []))

    def test_the_address_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "address.txt"
            self.assertEqual(script.read_address(str(path)), ("127.0.0.1", 9000))
            for text, want in (("192.168.1.20 9100\n", ("192.168.1.20", 9100)), ("10.0.0.5:9001", ("10.0.0.5", 9001)), ("studio.local", ("studio.local", 9000)), ("", ("127.0.0.1", 9000))):
                path.write_text(text, encoding="utf-8")
                self.assertEqual(script.read_address(str(path)), want)


if __name__ == "__main__":
    unittest.main()
