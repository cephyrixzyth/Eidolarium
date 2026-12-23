import importlib.util
import json
import pathlib
import subprocess
import sys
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
            self.assertEqual(player.player_check.check(out), [])
            (out / "show.json").write_text("{}")
            (out / "extra.txt").write_text("")
            self.assertEqual(player.player_check.check(out), ["added: extra.txt", "changed: show.json"])
            with self.assertRaises(SystemExit):
                player.build(ROOT / "examples" / "five-windows.eidolarium.json", out)

    def test_a_signed_player_starts_only_as_signed(self):
        show = ROOT / "examples" / "five-windows.eidolarium.json"
        with tempfile.TemporaryDirectory() as temp:
            keys = [pathlib.Path(temp, n) for n in ("a.json", "b.json")]
            for k in keys:
                player.signing.new_key(k)
            with self.assertRaises(FileExistsError):
                player.signing.new_key(keys[0])
            mine, other = (player.signing.read_key(k) for k in keys)
            public = player.signing.public_key(mine)
            out = pathlib.Path(temp, "Lobby")
            player.build(show, out, log=lambda m: None, key=mine)
            check = player.player_check.check
            self.assertEqual(json.loads((out / "studio" / "install.json").read_text())["kind"], "player")
            self.assertIn("--check-player ..", (out / "Start show.sh").read_text())
            self.assertEqual(check(out, key=public), [])
            self.assertIn("signed by someone else", check(out, key=player.signing.public_key(other))[0])

            changed = json.loads(show.read_text(encoding="utf-8"))
            changed["name"] = "Second"
            second = pathlib.Path(temp, "second.json")
            second.write_text(json.dumps(changed), encoding="utf-8")
            for key in (None, other):
                with self.assertRaises(SystemExit):
                    player.replace_show(second, out, key)
            player.replace_show(second, out, mine)
            self.assertEqual(check(out, key=public), [])
            self.assertEqual(json.loads((out / "show.json").read_text(encoding="utf-8"))["name"], "Second")

            # A cache put there by hand, then a list written anew without the key.
            cache = out / "studio" / "__pycache__" / "bridge.cpython-313.pyc"
            cache.parent.mkdir()
            cache.write_bytes(b"x")
            self.assertEqual(check(out), ["added: studio/__pycache__/bridge.cpython-313.pyc"])
            cache.unlink()
            (out / "show.json").write_bytes(show.read_bytes())
            player.player_check.write_sums(out)
            self.assertEqual(check(out), ["the signature does not fit"])
            run = subprocess.run([sys.executable, "-B", "launch.py", "--no-browser", "--check-player", ".."], cwd=out / "studio", capture_output=True, text=True, timeout=60)
            self.assertEqual(run.returncode, 3)
            self.assertIn("does not start", run.stderr)
            (out / "SIGNATURE.json").unlink()
            self.assertEqual(check(out, signed=True), ["not signed"])

    def test_only_shows(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(SystemExit):
                player.build(ROOT / "package.json" if (ROOT / "package.json").exists() else ROOT / "manifest.json", pathlib.Path(temp, "x"))


if __name__ == "__main__":
    unittest.main()
