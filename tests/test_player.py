import importlib.util
import pathlib
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("build_player", ROOT / "tools" / "build-player.py")
player = importlib.util.module_from_spec(spec)
spec.loader.exec_module(player)


class Player(unittest.TestCase):
    def test_build_and_check(self):
        with tempfile.TemporaryDirectory() as temp:
            out = pathlib.Path(temp, "Lobby")
            player.build(ROOT / "examples" / "five-windows.eidolarium.json", out, log=lambda m: None)
            self.assertTrue((out / "studio" / "launch.py").is_file())
            self.assertTrue((out / "studio" / "vendor").is_dir())
            for gone in ("tests", ".git", "docs"):
                self.assertFalse((out / "studio" / gone).exists(), gone)
            self.assertIn('--show "../show.json"', (out / "Start show.sh").read_text())
            self.assertIn(b'"..\\show.json"', (out / "Start show.bat").read_bytes())
            self.assertEqual(player.check(out), [])
            (out / "show.json").write_text("{}")
            (out / "extra.txt").write_text("")
            self.assertEqual(player.check(out), ["added: extra.txt", "changed: show.json"])
            with self.assertRaises(SystemExit):
                player.build(ROOT / "examples" / "five-windows.eidolarium.json", out)

    def test_only_shows(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(SystemExit):
                player.build(ROOT / "package.json" if (ROOT / "package.json").exists() else ROOT / "manifest.json", pathlib.Path(temp, "x"))


if __name__ == "__main__":
    unittest.main()
