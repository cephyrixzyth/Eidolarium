"""Updates for the portable studio, from the project's GitHub releases.

A new version is downloaded and checked while the studio runs, and put in place
the next time the launcher starts, before anything of the old one is loaded. So
a show that is running is never changed. The version before is kept, and comes
back by itself when the new one does not start. Standard library only.
"""
import hashlib
import json
import os
import pathlib
import re
import secrets
import shutil
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
import zlib

import legacy
import signing

ROOT = pathlib.Path(__file__).resolve().parent
LATEST = "https://api.github.com/repos/cephyrixzyth/Eidolarium/releases/latest"
PAGE = "https://github.com/cephyrixzyth/Eidolarium/releases"
STUDIO = "eidolarium/"  # The folder inside the portable zip.
KEY_FILE = "update-key.txt"
MAX_ZIP, MAX_FILES, MAX_UNPACKED = 1 << 30, 20000, 3 << 30
CHECK_EVERY = 20 * 3600
TRIES = 2
VERSION = re.compile(r"v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})")


class UpdateError(Exception):
    """What went wrong, in words for the person."""


def parse(version):
    m = VERSION.fullmatch(str(version or "").strip())
    return tuple(map(int, m.groups())) if m else None


def version(root=ROOT):
    try:
        return (pathlib.Path(root) / "VERSION").read_text(encoding="utf-8").strip()
    except OSError:
        return ""


def kind(root=ROOT, env=os.environ):
    """How this copy was installed, which decides who updates it."""
    root = pathlib.Path(root)
    try:
        made = json.loads((root / "install.json").read_text(encoding="utf-8")).get("kind")
        if made in ("store", "player"):
            return made
    except (OSError, ValueError, AttributeError):
        pass
    if env.get("EIDOLARIUM_DATA_DEFAULT"):  # Set by the Docker image.
        return "docker"
    return "git" if (root / ".git").exists() else "portable"


def signed_text(number, digest):
    """What a release signature covers. The version is in it, so an old release can't pass for a new one."""
    return ("eidolarium-update\n%s\n%s\n" % (number, digest)).encode("ascii")


def _read(path, default=None):
    try:
        out = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
        return out if isinstance(out, dict) else default
    except (OSError, ValueError):
        return default


def _write(path, value):
    temp = path.with_name(path.name + ".part")
    temp.write_text(json.dumps(value), encoding="utf-8")
    os.replace(temp, path)


def _put(source, target):
    """Copies a file into place in one step."""
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(target.name + ".updating")
    shutil.copyfile(source, temp)
    if target.exists():
        shutil.copymode(target, temp)
    elif target.suffix in (".command", ".py"):
        temp.chmod(0o755)
    os.replace(temp, target)


def _lock(handle):
    """Holds a file until it is closed. False when another process holds it."""
    try:
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError:
        return False


def clean_name(name):
    """The path of a zip entry inside the studio folder, None for one to skip. Raises for a bad one."""
    if not name.startswith(STUDIO):
        raise UpdateError("The download has files outside the studio folder.")
    rel = name[len(STUDIO):]
    if not rel or rel.endswith("/"):
        return None
    parts = rel.split("/")
    if "\\" in rel or ":" in rel or "\0" in rel or any(p in ("", ".", "..", ".git") for p in parts) or rel == "install.json":
        raise UpdateError("The download has a file with a bad name.")
    return rel


class Updates:
    def __init__(self, root=ROOT, folder=None, env=os.environ, now=time.time, log=print):
        self.root = pathlib.Path(root).resolve()
        # Each copy of the studio on this computer has its own.
        self.folder = pathlib.Path(folder) if folder else (
            legacy.data_folder() / "updates" / hashlib.sha256(str(self.root).encode("utf-8", "surrogateescape")).hexdigest()[:12])
        self.kind = kind(self.root, env)
        self.version = version(self.root)
        self.url = env.get("EIDOLARIUM_UPDATE_URL") or LATEST
        self.off = env.get("EIDOLARIUM_UPDATES", "").strip().lower() in ("0", "off", "false", "no")
        self.now, self.log = now, log
        self.lock = threading.Lock()
        self.busy, self.done, self.total, self.error = "", 0, 0, ""
        self.release = None
        self.held = None
        self.run_id = secrets.token_hex(4)  # New at every start, so the page knows when a restart is over.

    # Where things are kept.
    def path(self, name):
        return self.folder / name

    def state(self):
        return _read(self.path("state.json"), {})

    def remember(self, **values):
        self.folder.mkdir(parents=True, exist_ok=True)
        _write(self.path("state.json"), dict(self.state(), **values))

    def info(self):
        state, ready, before = self.state(), _read(self.path("ready.json"), {}), _read(self.path("previous.json"), {})
        latest = state.get("latest") or ""
        newer = bool(parse(latest) and parse(self.version) and parse(latest) > parse(self.version))
        return {
            "version": self.version, "kind": self.kind, "off": self.off, "latest": latest, "newer": newer,
            "page": PAGE + ("/tag/v" + latest if newer else ""), "checked": state.get("checked") or 0,
            "skipped": newer and state.get("skip") == latest, "ready": ready.get("version") or "", "previous": before.get("version") or "",
            "busy": self.busy, "done": self.done, "total": self.total, "error": self.error, "signed": self.key() is not None,
            "run": self.run_id, "came": state.get("came") or "", "wentBack": state.get("wentBack") or "",
        }

    def key(self):
        """The public key updates must be signed with, once the project has one."""
        path = self.root / KEY_FILE
        if not path.exists():
            return None
        try:
            return signing.data(path.read_text(encoding="utf-8"), 32)
        except (OSError, ValueError):
            return b""  # Damaged: refuse every update rather than skip the check.

    def fetch(self, url, limit):
        with self.open(url) as answer:
            body = answer.read(limit + 1)
        if len(body) > limit:
            raise UpdateError("The answer from the release server is too large.")
        return body

    def open(self, url):
        # Only GitHub over HTTPS, or wherever EIDOLARIUM_UPDATE_URL points.
        own = urllib.parse.urlsplit(self.url)
        got = urllib.parse.urlsplit(url)
        if got.scheme != "https" and (got.scheme, got.netloc) != (own.scheme, own.netloc):
            raise UpdateError("The release server gave an address that is not secure.")
        request = urllib.request.Request(url, headers={"User-Agent": "Eidolarium", "Accept": "application/vnd.github+json" if url == self.url else "*/*"})
        try:
            return urllib.request.urlopen(request, timeout=20)
        except urllib.error.HTTPError as e:
            raise UpdateError("The release server answered with error %d. Try again later." % e.code)
        except (OSError, ValueError) as e:
            raise UpdateError("The release server can't be reached (%s)." % (getattr(e, "reason", None) or e))

    def check(self, force=True):
        """Looks for a newer release. Without force, at most about once a day."""
        if self.kind in ("store", "player") or self.off:
            return
        since = self.now() - (self.state().get("checked") or 0)
        if not force and 0 <= since < CHECK_EVERY:
            return
        self.find()

    def find(self):
        try:
            body = json.loads(self.fetch(self.url, 1 << 20).decode("utf-8"))
            number = parse(body.get("tag_name"))
            if number is None:
                raise ValueError
        except (ValueError, AttributeError):
            raise UpdateError("The release server gave an answer that can't be read.")
        number = "%d.%d.%d" % number
        assets = [a for a in body.get("assets") or [] if isinstance(a, dict)]
        self.release = {"version": number, "zip": None, "sig": None}
        for a in assets:
            name = str(a.get("name", ""))
            if name.endswith("-portable.zip"):
                self.release["zip"] = a
            elif name.endswith("-portable.zip.sig"):
                self.release["sig"] = a
        self.remember(latest=number, checked=int(self.now()))
        return self.release

    def download(self):
        """Fetches the newest release, checks it and lays it ready for the next start."""
        if self.kind != "portable":
            raise UpdateError("This copy of the studio is not updated from here.")
        if self.off:
            raise UpdateError("Updates are turned off on this computer.")
        release = self.find()
        number, asset = release["version"], release["zip"]
        if not parse(self.version) or parse(number) <= parse(self.version):
            raise UpdateError("This is the newest version.")
        if (_read(self.path("ready.json"), {}) or {}).get("version") == number:
            return number
        if not asset:
            raise UpdateError("Version %s has no portable download yet." % number)
        digest = re.fullmatch(r"sha256:([0-9a-f]{64})", str(asset.get("digest") or ""))
        if not digest:
            raise UpdateError("Version %s has no checksum, so it can't be checked." % number)
        digest = digest[1]
        self.check_signature(number, digest, release["sig"])
        probe = self.root / ".eidolarium-write-test"
        try:
            probe.write_bytes(b"")
            probe.unlink()
        except OSError:
            raise UpdateError("The studio's folder can't be changed by your user account: %s" % self.root)
        self.folder.mkdir(parents=True, exist_ok=True)
        part = self.path("download.part")
        try:
            self.save(str(asset.get("browser_download_url")), part, digest)
            self.unpack(part, number)
        except OSError as e:
            raise UpdateError("The update could not be saved (%s)." % (e.strerror or e))
        finally:
            part.unlink(missing_ok=True)
        self.remember(skip="")
        return number

    def check_signature(self, number, digest, asset):
        key = self.key()
        if key is None:
            return
        try:
            signature = signing.data(self.fetch(str((asset or {}).get("browser_download_url")), 4096).decode("ascii"), 64) if asset else b""
        except (ValueError, UnicodeDecodeError):
            signature = b""
        if not signing.verify(key, signed_text(number, digest), signature):
            raise UpdateError("Version %s is not signed by the makers of Eidolarium, so it was not installed." % number)

    def save(self, url, part, digest):
        have = hashlib.sha256()
        with self.open(url) as answer, open(part, "wb") as out:
            try:
                self.total = int(answer.headers.get("Content-Length") or 0)
            except ValueError:
                self.total = 0
            self.done = 0
            for block in iter(lambda: answer.read(1 << 18), b""):
                self.done += len(block)
                if self.done > MAX_ZIP:
                    raise UpdateError("The download is larger than a release can be.")
                have.update(block)
                out.write(block)
        if have.hexdigest() != digest:
            raise UpdateError("The download is damaged. Try again.")

    def unpack(self, part, number):
        ready = self.path("ready")
        self.path("ready.json").unlink(missing_ok=True)
        shutil.rmtree(ready, ignore_errors=True)
        files = {}
        try:
            with zipfile.ZipFile(part) as archive:
                entries = [(i, clean_name(i.filename)) for i in archive.infolist()]
                entries = [(i, rel) for i, rel in entries if rel]
                if len(entries) > MAX_FILES or sum(i.file_size for i, _ in entries) > MAX_UNPACKED:
                    raise UpdateError("The download is larger than a release can be.")
                for info, rel in entries:
                    target = ready / rel
                    target.parent.mkdir(parents=True, exist_ok=True)
                    have = hashlib.sha256()
                    with archive.open(info) as source, open(target, "wb") as out:
                        for block in iter(lambda: source.read(1 << 20), b""):
                            have.update(block)
                            out.write(block)
                    files[rel] = have.hexdigest()
        except (zipfile.BadZipFile, zlib.error, EOFError, NotImplementedError, RuntimeError):
            raise UpdateError("The download is damaged. Try again.")
        if "launch.py" not in files or version(ready) != number:
            raise UpdateError("The download is not version %s of the studio." % number)
        _write(self.path("ready.json"), {"version": number, "files": files})

    def drop_ready(self):
        self.path("ready.json").unlink(missing_ok=True)
        shutil.rmtree(self.path("ready"), ignore_errors=True)

    def run(self, what):
        """check or download on a thread, one at a time. The page asks info() how it goes."""
        with self.lock:
            if self.busy:
                return False
            self.busy, self.error, self.done, self.total = what, "", 0, 0

        def work():
            error = ""
            try:
                self.check() if what == "check" else self.download()
            except UpdateError as e:
                error = str(e)
            except Exception as e:  # Shown on the page; the show goes on.
                error = "The update did not work (%s)." % e
            self.error, self.busy = error, ""
        threading.Thread(target=work, daemon=True).start()
        return True

    # Which launchers use this folder now.
    def hold(self):
        """Marks this copy as in use until release_hold() or the end of the process."""
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            self.held = open(self.path("use-%d.lock" % os.getpid()), "w")
            _lock(self.held)
        except OSError:
            self.held = None

    def release_hold(self):
        if self.held:
            self.held.close()
            self.held = None
            self.path("use-%d.lock" % os.getpid()).unlink(missing_ok=True)

    def in_use(self):
        for path in self.folder.glob("use-*.lock"):
            try:
                with open(path, "r+") as handle:
                    if not _lock(handle):
                        return True
                path.unlink()
            except FileNotFoundError:
                continue
            except OSError:
                return True
        return False

    # At start, before the rest of the studio is loaded.
    def at_start(self):
        """Puts a waiting update in place. True when files changed, so the launcher must start afresh."""
        if self.kind != "portable" or not self.folder.is_dir():
            return False
        waiting = any(self.path(n).exists() for n in ("applying.json", "trial.json", "ready.json"))
        if not waiting or self.in_use():
            return False
        if self.path("applying.json").exists():
            self.log("The last update was cut short. Going back to the version before.")
            self.restore(_read(self.path("applying.json"), {}))
            return True
        trial = _read(self.path("trial.json"))
        if trial is not None:
            tries = trial.get("tries", 0)
            if tries >= TRIES:
                self.log("Version %s did not start. Going back to the version before." % self.version)
                failed = self.version
                self.undo()
                self.remember(wentBack=failed)
                return True
            _write(self.path("trial.json"), {"tries": tries + 1})
            return False
        ready = _read(self.path("ready.json"), {})
        if not parse(ready.get("version")) or parse(ready["version"]) <= (parse(self.version) or (0, 0, 0)):
            self.drop_ready()
            return False
        self.log("Updating to version %s." % ready["version"])
        try:
            self.apply(ready)
        except (OSError, UpdateError) as e:
            self.log("The update could not be put in place (%s). The studio starts as it was." % e)
            self.remember(skip=ready["version"])
            return False
        return True

    def apply(self, ready):
        source, files = self.path("ready"), ready["files"]
        for rel, digest in files.items():
            if hashlib.sha256((source / rel).read_bytes()).hexdigest() != digest:
                self.drop_ready()
                raise UpdateError("the download was changed after it was checked")
        # Files the last update brought and this one no longer has.
        gone = [rel for rel in self.state().get("files") or [] if rel not in files and (self.root / rel).is_file()]
        previous = self.path("previous")
        self.path("previous.json").unlink(missing_ok=True)
        shutil.rmtree(previous, ignore_errors=True)
        added = []
        for rel in [*files, *gone]:
            if (self.root / rel).is_file():
                (previous / rel).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(self.root / rel, previous / rel)
            else:
                added.append(rel)
        note = {"version": self.version, "added": added}
        _write(self.path("applying.json"), note)
        try:
            for rel in files:
                _put(source / rel, self.root / rel)
            for rel in gone:
                (self.root / rel).unlink()
            self.drop_caches()
        except OSError:
            self.restore(note)
            raise
        _write(self.path("previous.json"), note)
        _write(self.path("trial.json"), {"tries": 0})
        self.remember(files=sorted(files), came=ready["version"], wentBack="")
        self.path("applying.json").unlink()
        self.drop_ready()

    def drop_caches(self):
        """Python tells an old cache by time and size, which two versions can share."""
        shutil.rmtree(self.root / "__pycache__", ignore_errors=True)

    def restore(self, note):
        """The files of the version before, back where they were."""
        previous = self.path("previous")
        for path in previous.rglob("*"):
            if path.is_file():
                _put(path, self.root / path.relative_to(previous))
        for rel in note.get("added") or []:
            (self.root / rel).unlink(missing_ok=True)
        self.drop_caches()
        for name in ("applying.json", "trial.json", "previous.json"):
            self.path(name).unlink(missing_ok=True)
        self.drop_ready()

    def undo(self):
        """Back to the version before the last update. Its number, or '' when there is none."""
        note = _read(self.path("previous.json"))
        if note is None or self.kind != "portable":
            return ""
        current = self.version
        _write(self.path("applying.json"), note)  # Cut short, this goes on at the next start.
        self.restore(note)
        shutil.rmtree(self.path("previous"), ignore_errors=True)
        # Not offered by itself again; asking for it still works.
        self.remember(skip=current, files=[], came="")
        return note.get("version") or "before"

    def started(self):
        """The new version got as far as serving, so it stays."""
        self.path("trial.json").unlink(missing_ok=True)


def run_again(argv=None):
    """Starts this launcher anew with the same options. Does not return."""
    options = getattr(sys, "orig_argv", [None, *sys.argv])[1:]
    command = [sys.executable, *(options if argv is None else argv)]
    sys.stdout and sys.stdout.flush()
    if os.name == "nt":
        # Windows has no exec: this process waits, so the terminal and the exit code stay right.
        import subprocess
        try:
            sys.exit(subprocess.call(command))
        except KeyboardInterrupt:
            sys.exit(0)
    os.execv(sys.executable, command)


def command_line(argv):
    """The switches that end without a studio. The exit code, or None for a normal start."""
    if "--update" not in argv and "--undo-update" not in argv:
        return None
    updates = Updates()
    if updates.kind != "portable":
        print({"git": "This is a Git checkout. Update it with git pull.",
               "docker": "Update the container by pulling the newest image.",
               "store": "The Microsoft Store updates this copy.",
               "player": "A player stays as it was built."}[updates.kind])
        return 1
    if updates.in_use():
        print("Close the studio first.", file=sys.stderr)
        return 1
    if "--undo-update" in argv:
        back = updates.undo()
        print("Back to version %s." % back if back else "There is no earlier version here.")
        return 0 if back else 1
    try:
        updates.check()
        if not updates.info()["newer"]:
            print("Version %s is the newest." % updates.version)
            return 0
        print("Downloading version %s." % updates.info()["latest"], flush=True)
        updates.download()
        # Asked for by hand, so a version that was skipped is taken too.
        updates.at_start()
        now = version(updates.root)
        print("Updated to version %s." % now if now != updates.version else "The update is ready for the next start.")
        return 0
    except UpdateError as e:
        print(e, file=sys.stderr)
        return 1
