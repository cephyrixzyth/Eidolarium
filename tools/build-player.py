#!/usr/bin/env python3
"""Make a player: a folder that plays one show and nothing else has to be set up.

    python3 tools/build-player.py "My show.eidolshow.zip" "/Volumes/USB/My show"

The folder holds the studio's files, the show, and one start file each for
Windows, macOS and Linux. The start files open the show full screen from its
first cue. The computer needs Python 3.9 or newer and Chrome, Edge or Chromium.
The show opened this way is locked and never replaces one saved in the browser.
CHECKSUMS.txt lists every file, and `--check FOLDER` compares them again on site.

A signed player starts only when it is exactly as you signed it:

    python3 tools/build-player.py --new-key my-key.json            once; keep this file to yourself
    python3 tools/build-player.py SHOW FOLDER --sign my-key.json
    python3 tools/build-player.py --replace-show NEW-SHOW FOLDER --sign my-key.json
    python3 tools/build-player.py --check FOLDER --key PUBLIC-KEY

--with-python puts Python for Windows in the folder, so nothing has to be
installed there but a browser (Windows has Edge).
"""
import argparse
import json
import pathlib
import shutil
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
import player_check  # noqa: E402
import signing  # noqa: E402
import windows_python  # noqa: E402

# What a player never needs.
SKIP_FOLDERS = {".git", ".github", ".claude", "node_modules", "store", "tests", "docs", "evidence", "tools", "examples", "companion", "unraid", "__pycache__"}
SKIP_FILES = {"Dockerfile", ".dockerignore", ".gitignore", "package-lock.json", "eslint.config.mjs", "ruff.toml", "factory-presets-v1.zip"}

WINDOWS = """@echo off\r
cd /d "%~dp0studio"\r
set "PY=py -3"\r
if exist "..\\python\\python.exe" set "PY=..\\python\\python.exe"\r
%PY% -B launch.py --kiosk --show "..\\{show}" --port 4873{check}\r
if %errorlevel%==3 (\r
  pause\r
  exit /b 3\r
)\r
if errorlevel 1 (\r
  echo.\r
  echo The show could not start. It needs Python 3 from python.org.\r
  pause\r
)\r
"""
UNIX = """#!/bin/sh
cd "$(dirname "$0")/studio" || exit 1
exec python3 -B launch.py --kiosk --show "../{show}" --port 4873{check}
"""
README = """{name}

Windows: double-click "Start show.bat".
macOS:   double-click "Start show.command". The first time, right-click it and choose Open.
Linux:   run "./Start show.sh".

The show opens full screen. Hold Esc to leave it.
{needs}
"""
NEEDS = "This computer needs Python 3.9 or newer and Chrome, Edge or Chromium."
NEEDS_BROWSER = "Windows needs nothing else. macOS and Linux need Python 3.9 or newer and Chrome, Edge or Chromium."


def is_show(path):
    try:
        if zipfile.is_zipfile(path):
            with zipfile.ZipFile(path) as z:
                return any(n.endswith(".json") for n in z.namelist())
        data = json.loads(path.read_text(encoding="utf-8"))
        return isinstance(data, dict) and isinstance(data.get("cues"), list)
    except (OSError, ValueError):
        return False


def build(show, out, log=print, key=None, name="", python=None):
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
    # Tells the launcher that this copy never updates itself.
    (out / "studio" / "install.json").write_text('{"kind": "player"}\n', encoding="utf-8")
    if python:
        windows_python.unpack(python, out / "python")
    file = "show.zip" if zipfile.is_zipfile(show) else "show.json"
    shutil.copyfile(show, out / file)
    checked = " --check-player .." if key else ""
    (out / "Start show.bat").write_bytes(WINDOWS.format(show=file, check=checked).encode("ascii"))
    for start in ("Start show.command", "Start show.sh"):
        path = out / start
        path.write_text(UNIX.format(show=file, check=checked), encoding="utf-8", newline="\n")
        path.chmod(0o755)
    (out / "READ ME.txt").write_text(README.format(name=name or out.name, needs=NEEDS_BROWSER if python else NEEDS), encoding="utf-8")
    player_check.write_sums(out)
    if key:
        player_check.sign(out, key, name or out.name)
    log("The player is in %s." % out)


def replace_show(show, folder, key=None):
    """Puts another show in a player. A signed one keeps its signer."""
    show, folder = pathlib.Path(show), pathlib.Path(folder)
    if not is_show(show):
        raise SystemExit("%s is not an Eidolarium show. Export one with Export show." % show)
    zipped, old = zipfile.is_zipfile(show), folder / "show.zip"
    if not old.is_file():
        old = folder / "show.json"
    if not old.is_file() or not (folder / player_check.SUMS).is_file():
        raise SystemExit("%s is not a player." % folder)
    if zipped != (old.suffix == ".zip"):
        raise SystemExit("This player was made with %s. Give the same kind, or build a new player." % ("a show package (.zip)" if old.suffix == ".zip" else "a show file (.json)"))
    problems = player_check.check(folder, key=signing.public_key(key) if key else None)
    if problems:
        raise SystemExit("This player is not as it was made, or was signed with another key:\n  " + "\n  ".join(problems[:20]))
    signed = (folder / player_check.SIGNATURE).exists()
    if signed and not key:
        raise SystemExit("This player is signed. Give the same key with --sign.")
    name = json.loads((folder / player_check.SIGNATURE).read_text(encoding="utf-8")).get("name", "") if signed else ""
    shutil.copyfile(show, old)
    player_check.write_sums(folder)
    if key:
        player_check.sign(folder, key, name)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("show", nargs="?", help="The exported show: .eidolshow.zip or .eidolarium.json")
    parser.add_argument("folder", nargs="?", help="A new or empty folder for the player")
    parser.add_argument("--check", metavar="FOLDER", help="Compare a player with its CHECKSUMS.txt")
    parser.add_argument("--key", default="", help="With --check: the public key the player must be signed with")
    parser.add_argument("--sign", metavar="KEY-FILE", help="Sign the player, so it starts only when nothing in it was changed")
    parser.add_argument("--new-key", metavar="KEY-FILE", help="Make a key to sign with, and show its public part")
    parser.add_argument("--replace-show", metavar="SHOW", help="Put another show in the player FOLDER")
    parser.add_argument("--name", default="", help="A name for the player. The folder's name if left out")
    parser.add_argument("--with-python", action="store_true", help="Include Python for Windows (15 MB to download)")
    args = parser.parse_args(argv)
    try:
        return run(parser, args)
    except (OSError, ValueError) as e:
        print(e, file=sys.stderr)
        return 1


def run(parser, args):
    if args.new_key:
        public = signing.new_key(args.new_key)
        print("Wrote %s. Keep it secret and keep a copy: players signed with it can only be changed with it.\n"
              "Public key: %s\nFingerprint: %s" % (args.new_key, signing.text(public), signing.fingerprint(public)))
        return 0
    if args.check:
        problems = player_check.check(args.check, key=signing.data(args.key, 32) if args.key else None)
        print("\n".join(problems) or "Every file is as it was built.")
        signer = None if problems else player_check.signer(args.check)
        if signer:
            print("Signed with key %s (fingerprint %s)." % (signing.text(signer), signing.fingerprint(signer)))
        return 1 if problems else 0
    key = signing.read_key(args.sign) if args.sign else None
    if args.replace_show:
        # The one position left holds the folder.
        if not args.show or args.folder:
            parser.error("Give the new show with --replace-show, and the player's folder.")
        replace_show(args.replace_show, args.show, key)
        print("The player has the new show.")
        return 0
    if not args.show or not args.folder:
        parser.error("Give the show and the folder, or --check and a folder.")
    build(args.show, args.folder, key=key, name=args.name, python=windows_python.fetch() if args.with_python else None)
    return 0


if __name__ == "__main__":
    sys.exit(main())
