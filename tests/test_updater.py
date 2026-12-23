"""Signatures and updates, against a release server on this computer.
Run with  python3 -m unittest tests/test_updater.py"""
import functools
import hashlib
import http.server
import io
import json
import pathlib
import subprocess
import sys
import tempfile
import threading
import unittest
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import signing  # noqa: E402
import updater  # noqa: E402

# A launcher that does what launch.py does around an update, and nothing else.
LAUNCHER = """import sys
import updater
code = updater.command_line(sys.argv[1:])
if code is not None:
    sys.exit(code)
if updater.Updates().at_start():
    updater.run_again()
import body
updater.Updates().started()
print("runs", updater.version(), body.WORD)
"""


class Signatures(unittest.TestCase):
    def test_the_published_examples(self):
        # RFC 8032, 7.1, tests 1 to 3.
        for seed, public, message, signature in (
            ("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60", "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "",
             "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
            ("4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb", "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72",
             "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"),
            ("c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7", "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025", "af82",
             "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a"),
        ):
            seed, public, message, signature = map(bytes.fromhex, (seed, public, message, signature))
            self.assertEqual(signing.public_key(seed), public)
            self.assertEqual(signing.sign(seed, message), signature)
            self.assertTrue(signing.verify(public, message, signature))
            self.assertFalse(signing.verify(public, message + b"x", signature))
            self.assertFalse(signing.verify(public, message, signature[:-1] + bytes([signature[-1] ^ 1])))
            more = signature[:32] + (int.from_bytes(signature[32:], "little") + signing.L).to_bytes(32, "little")
            self.assertFalse(signing.verify(public, message, more))
        # The neutral point as a key would accept this for every message.
        nothing = (1).to_bytes(32, "little")
        self.assertFalse(signing.verify(nothing, b"anything", nothing + bytes(32)))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Update(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.temp = pathlib.Path(temp.name).resolve()
        self.root, self.site, self.data = (self.temp / n for n in ("app", "site", "data"))
        self.site.mkdir()
        self.write(self.root, self.files("1.0.0", "old", {"old.js": "1", "mine.txt": "kept"}))
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(self.site)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.base = "http://127.0.0.1:%d/" % server.server_address[1]
        self.env = {"EIDOLARIUM_UPDATE_URL": self.base + "latest"}

    def files(self, number, word, more=None):
        own = {n: (ROOT / n).read_text(encoding="utf-8") for n in ("updater.py", "signing.py", "legacy.py")}
        return {**own, "launch.py": LAUNCHER, "VERSION": number + "\n", "body.py": "WORD = %r\n" % word, **(more or {})}

    def write(self, folder, files):
        for name, body in files.items():
            (folder / name).parent.mkdir(parents=True, exist_ok=True)
            (folder / name).write_text(body, encoding="utf-8")

    def release(self, number, files, digest=None, key=None, prefix="eidolarium/"):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for name, body in files.items():
                z.writestr(prefix + name, body)
        name = "Eidolarium-v%s-portable.zip" % number
        (self.site / name).write_bytes(out.getvalue())
        digest = digest or hashlib.sha256(out.getvalue()).hexdigest()
        assets = [{"name": name, "digest": "sha256:" + digest, "browser_download_url": self.base + name}]
        if key:
            (self.site / "sig").write_text(signing.text(signing.sign(key, updater.signed_text(number, digest))))
            assets.append({"name": name + ".sig", "browser_download_url": self.base + "sig"})
        (self.site / "latest").write_text(json.dumps({"tag_name": "v" + number, "assets": assets}))

    def updates(self, **more):
        return updater.Updates(self.root, self.data, env=self.env, log=lambda m: None, **more)

    def start(self, *args):
        """Starts the stand-in launcher the way a person does."""
        folder = self.temp / "home"
        env = {**__import__("os").environ, "EIDOLARIUM_DATA": str(folder), **self.env}
        env.pop("EIDOLARIUM_DATA_DEFAULT", None)
        return subprocess.run([sys.executable, str(self.root / "launch.py"), *args], env=env, capture_output=True, text=True, timeout=60)

    def test_an_update_goes_in_at_the_next_start(self):
        self.release("1.1.0", self.files("1.1.0", "new", {"sub/new.js": "2"}))
        u = self.updates()
        u.check()
        self.assertTrue(u.info()["newer"])
        u.download()
        self.assertEqual(updater.version(self.root), "1.0.0")
        self.assertEqual(self.updates().info()["ready"], "1.1.0")
        self.assertTrue(self.updates().at_start())
        self.assertEqual(updater.version(self.root), "1.1.0")
        self.assertEqual((self.root / "sub/new.js").read_text(), "2")
        self.assertEqual((self.root / "mine.txt").read_text(), "kept")
        self.updates().started()

        # The next one no longer has a file the last one brought.
        self.release("1.2.0", self.files("1.2.0", "newer"))
        self.updates().download()
        self.assertTrue(self.updates().at_start())
        self.assertFalse((self.root / "sub/new.js").exists())
        self.assertTrue((self.root / "mine.txt").exists())
        self.assertEqual(self.updates().undo(), "1.1.0")
        self.assertEqual((self.root / "sub/new.js").read_text(), "2")
        u = self.updates()
        u.check()
        self.assertTrue(u.info()["skipped"])
        self.assertEqual(u.undo(), "")

    def test_from_the_command_line(self):
        self.assertIn("runs 1.0.0 old", self.start().stdout)
        self.release("1.1.0", self.files("1.1.0", "new"))
        run = self.start("--update")
        self.assertEqual((run.returncode, run.stdout.splitlines()[-1]), (0, "Updated to version 1.1.0."), run.stderr)
        self.assertIn("runs 1.1.0 new", self.start().stdout)
        self.assertIn("is the newest", self.start("--update").stdout)
        self.assertIn("Back to version 1.0.0", self.start("--undo-update").stdout)
        self.assertIn("runs 1.0.0 old", self.start().stdout)

    def test_a_version_that_does_not_start_is_taken_back(self):
        broken = self.files("1.1.0", "new")
        broken["body.py"] = "raise SystemExit(7)\n"
        self.release("1.1.0", broken)
        self.assertEqual(self.start("--update").returncode, 0)
        self.assertEqual(self.start().returncode, 7)
        self.assertEqual(self.start().returncode, 7)
        self.assertIn("runs 1.0.0 old", self.start().stdout)
        self.assertIn("runs 1.0.0 old", self.start().stdout)

    def test_an_update_cut_short_is_taken_back(self):
        self.release("1.1.0", self.files("1.1.0", "new", {"added.js": ""}))
        self.updates().download()
        put, count = updater._put, []

        def cut(source, target):
            count.append(target)
            if len(count) > 3:
                raise KeyboardInterrupt  # Stands for the power going out: nothing is tidied up.
            put(source, target)
        updater._put = cut
        try:
            with self.assertRaises(KeyboardInterrupt):
                self.updates().at_start()
        finally:
            updater._put = put
        self.assertTrue(self.updates().at_start())
        self.assertEqual(updater.version(self.root), "1.0.0")
        self.assertEqual((self.root / "body.py").read_text(), "WORD = 'old'\n")
        self.assertFalse((self.root / "added.js").exists())
        self.assertFalse(self.updates().at_start())

    def test_not_under_a_running_studio(self):
        self.release("1.1.0", self.files("1.1.0", "new"))
        self.updates().download()
        code = ("import sys, updater; u = updater.Updates(sys.argv[1], sys.argv[2]); u.hold(); print('held', flush=True); sys.stdin.read()")
        other = subprocess.Popen([sys.executable, "-c", code, str(self.root), str(self.data)], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        try:
            self.assertEqual(other.stdout.readline().strip(), "held")
            self.assertFalse(self.updates().at_start())
        finally:
            other.communicate("")
        self.assertEqual(updater.version(self.root), "1.0.0")
        self.assertTrue(self.updates().at_start())

    def refused(self, words):
        with self.assertRaises(updater.UpdateError) as e:
            self.updates().download()
        self.assertIn(words, str(e.exception))
        self.assertEqual(self.updates().info()["ready"], "")
        self.assertFalse(self.updates().at_start())

    def test_bad_downloads_are_refused(self):
        good = self.files("1.1.0", "new")
        self.release("1.1.0", good, digest="0" * 64)
        self.refused("damaged")
        for name in ("../out.py", "/etc/x", "..\\b", "C:x", ".git/hooks/x", "install.json"):
            self.release("1.1.0", {**good, name: "x"})
            self.refused("bad name")
        self.release("1.1.0", good, prefix="other/")
        self.refused("outside")
        self.release("1.1.0", {**good, "VERSION": "1.3.0"})
        self.refused("is not version")
        self.release("1.0.0", self.files("1.0.0", "same"))
        self.refused("newest")
        self.release("1.1.0", good)
        answer = json.loads((self.site / "latest").read_text())
        answer["assets"][0]["browser_download_url"] = "http://localhost:1/x.zip"
        (self.site / "latest").write_text(json.dumps(answer))
        self.refused("not secure")
        self.assertFalse((self.temp / "out.py").exists())

    def test_a_download_changed_on_disk_is_not_used(self):
        self.release("1.1.0", self.files("1.1.0", "new"))
        self.updates().download()
        (self.data / "ready" / "body.py").write_text("bad")
        self.assertFalse(self.updates().at_start())
        self.assertEqual(updater.version(self.root), "1.0.0")

    def test_with_a_key_only_signed_updates(self):
        seed, other = b"a" * 32, b"b" * 32
        (self.root / updater.KEY_FILE).write_text(signing.text(signing.public_key(seed)) + "\n")
        good = self.files("1.1.0", "new")
        self.release("1.1.0", good)
        self.refused("not signed")
        self.release("1.1.0", good, key=other)
        self.refused("not signed")
        self.release("1.1.0", good, key=seed)
        self.updates().download()
        self.assertTrue(self.updates().at_start())
        (self.root / updater.KEY_FILE).write_text("damaged")
        self.release("1.2.0", self.files("1.2.0", "new"), key=seed)
        self.refused("not signed")

    def test_other_copies_are_left_alone(self):
        self.release("1.1.0", self.files("1.1.0", "new"))
        for made in ("store", "player"):
            (self.root / "install.json").write_text(json.dumps({"kind": made}))
            u = self.updates()
            u.check()
            self.assertEqual((u.info()["kind"], u.info()["latest"]), (made, ""))
            self.refused("not updated from here")
        (self.root / "install.json").unlink()
        self.assertEqual(updater.kind(self.root, {"EIDOLARIUM_DATA_DEFAULT": "/config"}), "docker")
        (self.root / ".git").mkdir()
        self.assertEqual(self.updates().kind, "git")
        self.env["EIDOLARIUM_UPDATES"] = "off"
        self.updates().check()
        self.assertEqual(self.updates().info()["latest"], "")

    def test_looks_about_once_a_day(self):
        self.release("1.1.0", {})
        clock = [1e9]
        u = self.updates(now=lambda: clock[0])
        u.check(force=False)
        (self.site / "latest").unlink()
        clock[0] += 3600
        u.check(force=False)
        clock[0] += 86400
        with self.assertRaises(updater.UpdateError):
            u.check(force=False)

    def test_this_checkout(self):
        self.assertIsNotNone(updater.parse(updater.version()))
        self.assertLess(updater.parse("0.9.0"), updater.parse("v0.10.0"))
        self.assertIsNone(updater.parse("1.2"))


if __name__ == "__main__":
    unittest.main()
