import os
import pathlib
import stat
import sys
import tempfile
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import stem_split  # noqa: E402

FAKE = """#!%s
import os, sys, time
args = sys.argv[1:]
model, out, song = args[args.index("-n") + 1], args[args.index("-o") + 1], args[-1]
assert args[args.index("--filename") + 1] == "{stem}.{ext}"
if open(song, "rb").read() == b"slow":
    time.sleep(30)
if open(song, "rb").read() == b"broken":
    sys.stderr.write("Traceback\\nRuntimeError: could not read the song\\n")
    sys.exit(1)
for n in (0, 50, 100):
    sys.stderr.write("\\r%%3d%%%%|####  | 1/2" %% n)
    sys.stderr.flush()
folder = os.path.join(out, model)
os.makedirs(folder)
for stem in ("drums", "bass", "vocals", "other"):
    open(os.path.join(folder, stem + ".wav"), "wb").write(stem.encode())
"""


def until(check, seconds=8):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if check():
            return True
        time.sleep(0.02)
    return False


class Splitting(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        program = pathlib.Path(self.folder.name, "demucs")
        program.write_text(FAKE % sys.executable, encoding="utf-8")
        program.chmod(program.stat().st_mode | stat.S_IEXEC)
        self.split = stem_split.StemSplit(finder=lambda: [sys.executable, str(program)])
        self.addCleanup(self.split.cancel)

    def test_a_song_comes_back_in_parts_and_leaves_nothing_behind(self):
        answer = self.split.start("../../My song.MP3", b"sound", "fine")
        self.assertTrue(answer["ok"])
        self.assertTrue(until(lambda: self.split.info()["state"] == "done"), self.split.info())
        info = self.split.info()
        self.assertEqual((info["parts"], info["done"]), (["drums", "bass", "vocals", "other"], 1.0))
        self.assertEqual(self.split.read(answer["job"], "vocals"), b"vocals")
        self.assertIsNone(self.split.read(answer["job"], "../song"))
        self.assertIsNone(self.split.read(answer["job"] - 1, "vocals"))
        folder = self.split.folder
        self.assertTrue(os.path.isdir(folder))
        self.split.cancel()
        self.assertFalse(os.path.exists(folder))
        self.assertIsNone(self.split.read(answer["job"], "vocals"))

    def test_what_went_wrong_is_said(self):
        self.split.start("a.wav", b"broken")
        folder = self.split.folder
        self.assertTrue(until(lambda: self.split.info()["state"] == "failed"))
        self.assertEqual(self.split.info()["error"], "Demucs stopped: RuntimeError: could not read the song")
        self.assertTrue(until(lambda: not os.path.exists(folder)))

    def test_a_new_song_ends_the_one_before(self):
        first = self.split.start("a.wav", b"slow")
        folder, process = self.split.folder, self.split.process
        second = self.split.start("b.wav", b"sound")
        self.assertGreater(second["job"], first["job"])
        self.assertTrue(until(lambda: process.poll() is not None and not os.path.exists(folder)))
        self.assertTrue(until(lambda: self.split.info()["state"] == "done"))

    def test_only_songs_and_only_with_demucs(self):
        self.assertIn("song file", self.split.start("a.exe", b"x")["error"])
        self.assertIn("song file", self.split.start("a.wav", b"")["error"])
        none = stem_split.StemSplit(finder=lambda: None)
        self.assertFalse(none.info()["available"])
        self.assertIn("pip install demucs", none.start("a.wav", b"x")["error"])

    def test_progress(self):
        self.assertEqual(stem_split.progress_of(b"\r 12%|# \r 48%|####"), 0.48)
        self.assertEqual(stem_split.progress_of(b" 50%|", 4), 0.125)
        self.assertIsNone(stem_split.progress_of(b"Separating track"))


if __name__ == "__main__":
    unittest.main()
