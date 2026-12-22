#!/usr/bin/env python3
"""Make a player: a folder that plays one show and nothing else has to be set up.

    python3 tools/build-player.py "My show.eidolshow.zip" "/Volumes/USB/My show"

The folder holds the studio's files, the show, and one start file each for
Windows, macOS and Linux. The start files open the show full screen from its
first cue. The computer needs Python 3.9 or newer and Chrome, Edge or Chromium.
The show opened this way is locked and never replaces one saved in the browser.
CHECKSUMS.txt lists every file, and `--check FOLDER` compares them again on site.
"""
import argparse
import hashlib
import json
import pathlib
import shutil
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
# What a player never needs.
SKIP_FOLDERS = {".git", ".github", ".claude", "node_modules", "tests", "docs", "evidence", "tools", "examples", "companion", "unraid", "__pycache__"}
SKIP_FILES = {"Dockerfile", ".dockerignore", ".gitignore", "package-lock.json", "eslint.config.mjs", "ruff.toml", "factory-presets-v1.zip"}
SUMS = "CHECKSUMS.txt"

WINDOWS = """@echo off\r
cd /d "%~dp0studio"\r
py -3 launch.py --kiosk --show "..\\{show}" --port 4873\r
if errorlevel 1 (\r
  echo.\r
  echo The show could not start. It needs Python 3 from python.org.\r
  pause\r
)\r
"""
UNIX = """#!/bin/sh
cd "$(dirname "$0")/studio" || exit 1
exec python3 launch.py --kiosk --show "../{show}" --port 4873
"""
README = """{name}

Windows: double-click "Start show.bat".
macOS:   double-click "Start show.command". The first time, right-click it and choose Open.
Linux:   run "./Start show.sh".

The show opens full screen. Hold Esc to leave it.
This computer needs Python 3.9 or newer and Chrome, Edge or Chromium.
"""


def is_show(path):
    try:
        if zipfile.is_zipfile(path):
            with zipfile.ZipFile(path) as z:
                return any(n.endswith(".json") for n in z.namelist())
        data = json.loads(path.read_text(encoding="utf-8"))
        return isinstance(data, dict) and isinstance(data.get("cues"), list)
    except (OSError, ValueError):
        return False


def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def files_in(folder):
    return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*")
                  if p.is_file() and "__pycache__" not in p.parts and p.name not in (SUMS, ".DS_Store"))


def build(show, out, log=print):
    show, out = pathlib.Path(show), pathlib.Path(out)
    if not is_show(show):
        raise SystemExit("%s is not an Eidolarium show. Export one with Export show." % show)
    if out.exists() and any(out.iterdir()):
        raise SystemExit("%s is not empty. Choose a new folder." % out)
    if ROOT in out.resolve().parents or out.resolve() == ROOT:
        raise SystemExit("Choose a folder outside Eidolarium.")
    out.mkdir(parents=True, exist_ok=True)

    def ignore(folder, names):
        top = pathlib.Path(folder) == ROOT
        return [n for n in names if n == "__pycache__" or n.endswith(".pyc") or (top and (n in SKIP_FOLDERS or n in SKIP_FILES))]
    shutil.copytree(ROOT, out / "studio", ignore=ignore)
    name = "show.zip" if zipfile.is_zipfile(show) else "show.json"
    shutil.copyfile(show, out / name)
    (out / "Start show.bat").write_bytes(WINDOWS.format(show=name).encode("ascii"))
    for start in ("Start show.command", "Start show.sh"):
        path = out / start
        path.write_text(UNIX.format(show=name), encoding="utf-8", newline="\n")
        path.chmod(0o755)
    (out / "READ ME.txt").write_text(README.format(name=out.name), encoding="utf-8")
    (out / SUMS).write_text("".join("%s  %s\n" % (digest(out / f), f) for f in files_in(out)), encoding="utf-8")
    log("The player is in %s." % out)


def check(folder):
    """What differs from the list made when the player was built."""
    folder = pathlib.Path(folder)
    wanted = dict(reversed(line.split("  ", 1)) for line in (folder / SUMS).read_text(encoding="utf-8").splitlines() if line)
    there = set(files_in(folder))
    problems = ["missing: " + f for f in sorted(set(wanted) - there)] + ["added: " + f for f in sorted(there - set(wanted))]
    return problems + ["changed: " + f for f in sorted(there & set(wanted)) if digest(folder / f) != wanted[f]]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("show", nargs="?", help="The exported show: .eidolshow.zip or .eidolarium.json")
    parser.add_argument("folder", nargs="?", help="A new or empty folder for the player")
    parser.add_argument("--check", metavar="FOLDER", help="Compare a player with its CHECKSUMS.txt")
    args = parser.parse_args(argv)
    if args.check:
        problems = check(args.check)
        print("\n".join(problems) or "Every file is as it was built.")
        return 1 if problems else 0
    if not args.show or not args.folder:
        parser.error("Give the show and the folder, or --check and a folder.")
    build(args.show, args.folder)
    return 0


if __name__ == "__main__":
    sys.exit(main())
