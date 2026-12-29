"""Splitting a song into parts with Demucs, when it is installed on this computer.

Demucs is a free program that takes a song apart into drums, bass, voice and the
rest. Eidolarium does not bring it along: `pip install demucs` does. The studio
hands over the song, asks how far it is and fetches the parts one by one. The
song and its parts are in a folder of their own and are deleted afterwards.
"""
import importlib.util
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import threading

import legacy

SONG_LIMIT = 400 * 1048576
ENDINGS = (".mp3", ".wav", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".aif", ".aiff", ".wma", ".webm", ".mp4")
MODELS = {"4": "htdemucs", "6": "htdemucs_6s", "fine": "htdemucs_ft"}
PARTS = ("drums", "bass", "vocals", "other", "guitar", "piano")
PERCENT = re.compile(rb"(\d{1,3})%\|")


def find_demucs():
    """The command that runs Demucs: EIDOLARIUM_DEMUCS, `demucs` on the PATH, or this Python's own."""
    chosen = legacy.env("DEMUCS", "")
    if chosen:
        return [chosen] if os.path.isfile(chosen) else None
    found = shutil.which("demucs")
    if found:
        return [found]
    return [sys.executable, "-m", "demucs"] if importlib.util.find_spec("demucs") else None


def progress_of(text, passes=1):
    """How far a stretch of Demucs's output says it is, 0 to 1, or None. `passes` is how many bars it draws in all."""
    found = PERCENT.findall(text)
    return min(1.0, int(found[-1]) / 100 / passes) if found else None


class StemSplit:
    """One song at a time."""

    def __init__(self, finder=find_demucs, popen=subprocess.Popen):
        self.finder, self.popen = finder, popen
        self.lock = threading.Lock()
        self.job = 0
        self.process = None
        self.folder = None
        self.state = "idle"
        self.done = 0.0
        self.error = ""
        self.files = {}

    def available(self):
        return self.finder() is not None

    def start(self, name, data, model="4"):
        command = self.finder()
        if not command:
            return {"ok": False, "error": "Demucs is not installed on this computer. Install it with: pip install demucs"}
        ending = pathlib.PurePath(str(name)).suffix.lower()
        if ending not in ENDINGS or not data:
            return {"ok": False, "error": "Choose a song file such as MP3, WAV or FLAC."}
        model = MODELS.get(model, MODELS["4"])
        self.cancel()
        folder = tempfile.mkdtemp(prefix="eidolarium-split-")
        song = os.path.join(folder, "song" + ending)
        try:
            with open(song, "wb") as f:
                f.write(data)
            options = {"creationflags": subprocess.CREATE_NO_WINDOW} if hasattr(subprocess, "CREATE_NO_WINDOW") else {}
            process = self.popen(command + ["-n", model, "-o", folder, "--filename", "{stem}.{ext}", song],
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, **options)
        except OSError as exc:
            shutil.rmtree(folder, ignore_errors=True)
            return {"ok": False, "error": "Demucs could not start (%s)." % (exc.strerror or exc)}
        with self.lock:
            self.job += 1
            job = self.job
            self.process, self.folder, self.state, self.done, self.error, self.files = process, folder, "running", 0.0, "", {}
        threading.Thread(target=self._watch, args=(job, process, folder, model), daemon=True).start()
        return {"ok": True, "job": job}

    def _watch(self, job, process, folder, model):
        # The fine model goes through the song four times.
        passes = 4 if model.endswith("_ft") else 1
        finished, last, tail = 0, 0.0, b""
        while True:
            piece = process.stderr.read1(4096)
            if not piece:
                break
            tail = (tail + piece)[-2000:]
            part = progress_of(piece, passes)
            if part is None:
                continue
            if part < last - 0.5 / passes:
                finished += 1  # the next bar begins; the first may be a download
            last = part
            with self.lock:
                if self.job == job:
                    self.done = max(self.done, min(0.99, (min(finished, passes - 1) / passes) + part))
        code = process.wait()
        process.stderr.close()
        out = pathlib.Path(folder, model)
        files = {p: str(out / (p + ".wav")) for p in PARTS if (out / (p + ".wav")).is_file()}
        with self.lock:
            if self.job != job:
                gone = True
            else:
                gone = False
                self.process = None
                if code == 0 and files:
                    self.state, self.done, self.files = "done", 1.0, files
                else:
                    words = [line.strip() for line in tail.decode("utf-8", "replace").replace("\r", "\n").splitlines() if line.strip()]
                    self.state, self.error = "failed", ("Demucs stopped: " + (words[-1] if words else "code %s" % code))[:300]
        if gone or self.state == "failed":
            shutil.rmtree(folder, ignore_errors=True)

    def info(self):
        with self.lock:
            return {"available": self.available(), "job": self.job, "state": self.state, "done": round(self.done, 3),
                    "error": self.error, "parts": list(self.files)}

    def read(self, job, part):
        """One finished part as WAV, or None."""
        with self.lock:
            path = self.files.get(part) if job == self.job else None
        if not path:
            return None
        try:
            with open(path, "rb") as f:
                return f.read()
        except OSError:
            return None

    def cancel(self):
        """Ends the job, or clears away the parts of a finished one."""
        with self.lock:
            process, folder = self.process, self.folder
            self.job += 1
            self.process = self.folder = None
            self.state, self.done, self.error, self.files = "idle", 0.0, "", {}
        if process is not None:
            process.kill()  # _watch clears its folder
        elif folder:
            shutil.rmtree(folder, ignore_errors=True)
        return {"ok": True}
