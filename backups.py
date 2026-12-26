"""Backups that make themselves. Standard library only.

With sign-in on, the server copies everybody's accounts, saved shows, library
and video clips, and an administrator sets it up (/account/backups). Without
sign-in the shows live in the browser, so the studio page hands them to the
launcher on the same computer (/api/backups). A web-only server without sign-in
has nothing of its own to back up.

Each backup is a folder named after its time, in $EIDOLARIUM_BACKUPS or in
"backups" beside the studio's other data. manifest.json is written last, so a
folder without one is not a backup. Clips are kept once for all backups, in
"clips" by their hash. On the same disk they are hard links, which take no room.
"""
import json
import os
import pathlib
import re
import shutil
import sqlite3
import tempfile
import threading
import time

from account_error import AccountError

NAME_RE = re.compile(r"^\d{4}-\d\d-\d\d_\d{6}(?:-\d{1,3})?$")
HASH_RE = re.compile(r"^[0-9a-f]{64}$")
MANIFEST = "manifest.json"
SHOW_FILE = "show.eidolshow.zip"
RIG_FILE = "rig.json"
PARTIAL = ".partial-"
DAYS = (1, 7, 30)
MAX_KEEP = 90
RETRY = 3600            # after a backup that failed
ROOM_LEFT = 256 * 1048576  # never fill the disk the studio itself writes to
MAX_PACKAGE = 0xffffffff   # a show package has no ZIP64
MAX_RIG = 2000000


def next_time(last, now, days, hour):
    """When the next backup is due: at `hour` on this computer's clock, `days` after the last one.
    Straight away when there is none yet, and never put off because the clock was set back."""
    if last is None or last > now + 86400:
        return now
    day = time.localtime(last)
    at = time.mktime((day.tm_year, day.tm_mon, day.tm_mday, hour, 0, 0, 0, 0, -1))
    if at <= last:
        at = time.mktime((day.tm_year, day.tm_mon, day.tm_mday + 1, hour, 0, 0, 0, 0, -1))
    if days > 1:
        first = time.localtime(at)
        at = time.mktime((first.tm_year, first.tm_mon, first.tm_mday + days - 1, hour, 0, 0, 0, 0, -1))
    return at


def _private(path, mode):
    try:
        os.chmod(path, mode)
    except OSError:
        pass


class Backups:
    """The settings, the list and the schedule, whatever is being backed up."""

    kind = ""
    clips_by_default = True

    def __init__(self, data, folder="", now=time.time, log=lambda message: None):
        self.data = pathlib.Path(data)
        self.folder = pathlib.Path(folder).expanduser() if folder else self.data / "backups"
        self.now = now
        self.log = log
        self.lock = threading.Lock()     # held while a backup is made or put back
        self.settings_lock = threading.Lock()
        self.stopping = threading.Event()
        self.thread = None
        self.busy = ""
        self.error = ""
        self.failed_at = None
        self.settings = {"on": True, "days": 1, "hour": 4, "keep": 7, "clips": self.clips_by_default}
        try:
            self.settings = self._valid(json.loads(self.settings_file.read_text("utf-8")))
        except (OSError, ValueError, AccountError):
            pass

    # Settings

    @property
    def settings_file(self):
        # Beside the accounts, not in them: putting an old backup back leaves the schedule alone.
        return self.data / "backups.json"

    def _valid(self, change):
        if not isinstance(change, dict):
            raise AccountError("Bad request.")
        out = {**self.settings, **{k: v for k, v in change.items() if k in self.settings}}
        whole = all(isinstance(out[k], int) and not isinstance(out[k], bool) for k in ("days", "hour", "keep"))
        if (not whole or out["days"] not in DAYS or not 0 <= out["hour"] <= 23 or not 1 <= out["keep"] <= MAX_KEEP
                or not isinstance(out["on"], bool) or not isinstance(out["clips"], bool)):
            raise AccountError("That is not a backup setting.")
        return out

    def configure(self, change):
        with self.settings_lock:
            settings = self._valid(change)
            try:
                self.data.mkdir(parents=True, exist_ok=True)
                fresh = self.settings_file.with_suffix(".new")
                fresh.write_text(json.dumps(settings), "utf-8")
                os.replace(fresh, self.settings_file)
            except OSError as exc:
                raise AccountError("The backup settings could not be saved (%s)." % exc, 500)
            self.settings = settings

    # The backups that are there

    def _read(self, folder):
        try:
            found = json.loads((folder / MANIFEST).read_text("utf-8"))
        except (OSError, ValueError):
            return None
        if (not isinstance(found, dict) or found.get("kind") != self.kind or not isinstance(found.get("at"), (int, float))
                or not isinstance(found.get("hashes"), list)):
            return None
        return {**found, "name": folder.name}

    def _folders(self):
        try:
            return [f for f in self.folder.iterdir() if NAME_RE.match(f.name) and f.is_dir()]
        except OSError:
            return []

    def all(self):
        return sorted(filter(None, map(self._read, self._folders())), key=lambda b: (b["at"], b["name"]), reverse=True)

    def find(self, name):
        found = self._read(self.folder / name) if isinstance(name, str) and NAME_RE.match(name) else None
        if not found:
            raise AccountError("That backup is no longer there.", 404)
        return found

    def due_at(self, backups=None):
        if not self.settings["on"]:
            return None
        backups = self.all() if backups is None else backups
        last = max((b["at"] for b in backups if b.get("why") != "restore"), default=None)
        at = next_time(last, self.now(), self.settings["days"], self.settings["hour"])
        return max(at, self.failed_at + RETRY) if self.failed_at is not None else at

    def info(self):
        backups = self.all()
        due = self.due_at(backups)
        return {"kind": self.kind, "settings": self.settings, "folder": str(self.folder), "sameDisk": self._same_disk(),
                "backups": [{k: v for k, v in b.items() if k not in ("hashes", "kind")} for b in backups],
                "busy": self.busy, "error": self.error, "next": due, "due": due is not None and due <= self.now(),
                "clock": time.strftime("%H:%M", time.localtime(self.now()))}

    def _same_disk(self):
        try:
            here = next(p for p in (self.folder, *self.folder.parents) if p.exists())
            return here.stat().st_dev == self.data.stat().st_dev
        except (OSError, StopIteration):
            return True

    # Making one

    def _start(self):
        """A new folder to fill. It gets its name when it is complete."""
        self.folder.mkdir(parents=True, exist_ok=True)
        for old in self.folder.glob(PARTIAL + "*"):  # from a run that was cut off
            shutil.rmtree(old, ignore_errors=True)
        return pathlib.Path(tempfile.mkdtemp(prefix=PARTIAL, dir=self.folder))  # only its owner can open it

    def _finish(self, partial, manifest):
        now = self.now()
        with open(partial / MANIFEST, "w", encoding="utf-8") as out:
            json.dump({"version": 1, "kind": self.kind, "at": now, "hashes": [], **manifest}, out)
            out.flush()
            os.fsync(out.fileno())
        base = name = time.strftime("%Y-%m-%d_%H%M%S", time.localtime(now))
        for n in range(2, 1000):
            if not (self.folder / name).exists():
                break
            name = "%s-%d" % (base, n)
        os.rename(partial, self.folder / name)
        return name

    def _room_for(self, size, what="the backup"):
        if size and shutil.disk_usage(self.folder).free - size < ROOM_LEFT:
            raise AccountError("There is not enough free space for %s in %s." % (what, self.folder), 507)

    def _copy(self, read, target, size=None):
        """Copies in pieces, so that closing the studio does not wait for a long video."""
        left = size
        with open(target, "wb") as out:
            while left is None or left:
                data = read(1048576 if left is None else min(1048576, left))
                if not data:
                    break
                if self.stopping.is_set():
                    raise AccountError("The studio was closed during the backup.", 503)
                out.write(data)
                left = None if left is None else left - len(data)
            out.flush()
            os.fsync(out.fileno())
        if left:
            raise AccountError("The backup did not arrive whole. Try again.", 422)

    def _place(self, source, target):
        """A clip at another place: a hard link on the same disk, else a copy.
        Clip files are never written to again, so sharing one is safe."""
        try:
            os.link(source, target)
            return
        except FileExistsError:
            return
        except OSError:
            if not source.is_file():
                raise FileNotFoundError(str(source))
        self._room_for(source.stat().st_size, "the video clips")
        fd, fresh = tempfile.mkstemp(dir=target.parent, prefix=PARTIAL)
        os.close(fd)
        try:
            with open(source, "rb") as handle:
                self._copy(handle.read, fresh)
            os.replace(fresh, target)
        except BaseException:
            pathlib.Path(fresh).unlink(missing_ok=True)
            raise

    def _prune(self):
        """Keeps the newest of each sort, so the ones made by hand never push out the regular ones."""
        kept, counts = [], {}
        for backup in self.all():
            why = backup.get("why")
            counts[why] = counts.get(why, 0) + 1
            if counts[why] <= self.settings["keep"]:
                kept.append(backup)
            else:
                # Without its manifest it is no backup any more, even when the rest cannot be removed now.
                (self.folder / backup["name"] / MANIFEST).unlink(missing_ok=True)
                shutil.rmtree(self.folder / backup["name"], ignore_errors=True)
        pool = self.folder / "clips"
        # A backup that cannot be read may still need its clips.
        if not pool.is_dir() or any((f / MANIFEST).exists() and not self._read(f) for f in self._folders()):
            return
        used = {h for b in kept for h in b["hashes"]}
        for clip in pool.iterdir():
            if (HASH_RE.match(clip.name) and clip.name not in used) or clip.name.startswith(PARTIAL):
                clip.unlink(missing_ok=True)

    def _take(self, busy):
        """One job at a time. _run gives the turn back."""
        if not self.lock.acquire(blocking=False):
            raise AccountError("A backup is being made or put back right now. Try again in a moment.", 409)
        self.busy = busy

    def _run(self, busy, job):
        """Does the job and remembers how it went."""
        try:
            done = job()
            self.error, self.failed_at = "", None
            return done
        except Exception as exc:
            self.error = str(exc) if isinstance(exc, AccountError) else "%s (%s)" % (
                "The backup could not be put back" if busy == "restore" else "The backup could not be made", exc)
            if busy == "backup":
                self.failed_at = self.now()
            self.log(self.error)
            raise AccountError(self.error, getattr(exc, "status", 500))
        finally:
            self.busy = ""
            self.lock.release()

    def close(self):
        self.stopping.set()
        if self.thread:
            self.thread.join(10)
        if self.lock.acquire(timeout=10):
            self.lock.release()


class ServerBackups(Backups):
    """Everything people keep on a server with sign-in."""

    kind = "server"

    def __init__(self, store, folder="", **more):
        super().__init__(pathlib.Path(store.path).parent, folder, **more)
        self.store = store

    def start(self, first=60, every=60):
        def loop():
            wait = first
            while not self.stopping.wait(wait):
                wait = every
                try:
                    due = self.due_at()
                    if due is not None and due <= self.now():
                        self.make("schedule")
                except AccountError:
                    pass  # Logged, shown to administrators, and tried again in an hour.
                except Exception as exc:
                    self.log("The backup schedule had a problem (%s)." % exc)
        self.thread = threading.Thread(target=loop, name="backups", daemon=True)
        self.thread.start()

    def make(self, why="hand"):
        self._take("backup")
        return self._run("backup", lambda: self._make(why))

    def begin(self, busy, job):
        """Answers at once and works on: a proxy would not wait for gigabytes of video."""
        self._take(busy)
        def run():
            try:
                self._run(busy, job)
            except AccountError:
                pass  # Logged, and in info() for the page that asks.
        threading.Thread(target=run, name="backup", daemon=True).start()

    def _make(self, why, prune=True):
        store = self.store
        partial = self._start()
        try:
            store.shares.live.flush_all()
            self._room_for(os.path.getsize(store.path))
            target = partial / "accounts.db"
            source, copy = sqlite3.connect(store.path), sqlite3.connect(target)
            try:
                source.backup(copy)
                # Sign-ins do not belong in a backup: a copy of one would still open the door.
                copy.execute("PRAGMA journal_mode = DELETE")
                copy.execute("PRAGMA secure_delete = ON")
                copy.execute("DELETE FROM sessions")
                copy.commit()
                if copy.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                    raise AccountError("The accounts file is damaged, so no backup was made of it.", 500)
                people = copy.execute("SELECT COUNT(*) FROM users").fetchone()[0]
                shows = copy.execute("SELECT COUNT(*) FROM shows").fetchone()[0]
                clips = copy.execute("SELECT hash, user_id FROM clips ORDER BY hash").fetchall()
            finally:
                source.close()
                copy.close()
            _private(target, 0o600)
            size, hashes, missing = target.stat().st_size, [], 0
            if self.settings["clips"] and clips:
                pool = self.folder / "clips"
                pool.mkdir(exist_ok=True)
                _private(pool, 0o700)
                holders = {}
                for digest, user in clips:
                    holders.setdefault(digest, []).append(user)
                for digest, users in holders.items():
                    if self.stopping.is_set():
                        raise AccountError("The studio was closed during the backup.", 503)
                    if self._keep_clip(pool / digest, [store.clip_root / str(u) / digest for u in users]):
                        hashes.append(digest)
                        size += (pool / digest).stat().st_size
                    else:
                        missing += 1
            name = self._finish(partial, {"why": why, "people": people, "shows": shows, "bytes": size, "hashes": hashes,
                                          "clips": len(hashes), "missing": missing, "withClips": self.settings["clips"]})
        except BaseException:
            shutil.rmtree(partial, ignore_errors=True)
            raise
        if prune:
            self._prune()
        self.log("Made backup %s in %s." % (name, self.folder))
        return name

    def _keep_clip(self, target, sources):
        if target.is_file():
            return True
        for source in sources:
            try:
                self._place(source, target)
                return True
            except FileNotFoundError:
                pass  # Removed since, or never there.
        return False

    def restore(self, name):
        """Puts a backup back, for everybody. What was there is backed up first."""
        store, found = self.store, self.find(name)
        # Opening a copy as an accounts file brings one from an older version up to date.
        work = pathlib.Path(tempfile.mkdtemp(prefix=".restore-", dir=self.data))
        try:
            shutil.copyfile(self.folder / name / "accounts.db", work / "accounts.db")
            check = sqlite3.connect(work / "accounts.db")
            try:
                sound = check.execute("PRAGMA quick_check").fetchone()[0] == "ok"
            except sqlite3.DatabaseError:
                sound = False
            finally:
                check.close()
            if not sound:
                raise AccountError("That backup is damaged. Nothing was changed.", 422)
            old = type(store)(work / "accounts.db")
            try:
                if not old.db.execute("SELECT 1 FROM users WHERE admin = 1 AND waiting = 0").fetchone():
                    raise AccountError("That backup has no administrator in it. Nothing was changed.", 422)
                # No clean-up yet: it could remove the backup that is being put back.
                self._make("restore", prune=False)
                self._clips_back(old.db.execute("SELECT user_id, hash FROM clips").fetchall())
                live = store.shares.live
                live.flush_all()
                for show_id in list(live.rooms):
                    live.close(show_id)
                with store.lock:
                    old.db.execute("DELETE FROM sessions")  # Everybody signs in again.
                    old.db.backup(store.db)
                store.setup_code = None
            finally:
                old.close()
        finally:
            shutil.rmtree(work, ignore_errors=True)
        self._prune()
        self.log("Put backup %s back." % found["name"])

    def _clips_back(self, rows):
        for user, digest in rows:
            source, target = self.folder / "clips" / digest, self.store.clip_root / str(user) / digest
            if HASH_RE.match(digest) and source.is_file() and not target.is_file():
                target.parent.mkdir(parents=True, exist_ok=True)
                self._place(source, target)


class ComputerBackups(Backups):
    """The show and rig of the studio on this computer, as the page hands them over."""

    kind = "computer"
    clips_by_default = False  # Every backup holds its own copy, and the files are often on this computer anyway.

    def save(self, read, size, show, digest, clips, why):
        if not isinstance(size, int) or not 0 < size <= MAX_PACKAGE:
            raise AccountError("Send the show with its length.", 411)
        def job():
            partial = self._start()
            try:
                self._room_for(size)
                self._copy(read, partial / SHOW_FILE, size)
                with open(partial / SHOW_FILE, "rb") as handle:
                    if handle.read(4) != b"PK\3\4":
                        raise AccountError("That is not a show package.", 422)
                name = self._finish(partial, {"why": "hand" if why == "hand" else "schedule", "show": show[:72], "digest": digest[:64],
                                              "clips": clips, "withClips": self.settings["clips"], "bytes": size})
            except BaseException:
                shutil.rmtree(partial, ignore_errors=True)
                raise
            self._prune()
            return name
        self._take("backup")
        return self._run("backup", job)

    def add_rig(self, name, text):
        self.find(name)
        target = self.folder / name / RIG_FILE
        try:
            target.write_text(text, "utf-8")
        except OSError as exc:
            raise AccountError("The rig could not be backed up (%s)." % exc, 500)
        _private(target, 0o600)

    def file(self, name, rig=False):
        self.find(name)
        path = self.folder / name / (RIG_FILE if rig else SHOW_FILE)
        if not path.is_file():
            raise AccountError("That backup has no such file in it.", 404)
        return path


def handle(api, method, path, user):
    """The administrator's side, called from accounts.py after the sign-in and same-site checks."""
    if path != "/account/backups" and not path.startswith("/account/backups/"):
        return False
    api._admin(user)
    backups, store = api.accounts.backups, api.accounts
    if backups is None:
        raise AccountError("This server makes no backups.", 404)
    if method in ("GET", "HEAD"):
        if path != "/account/backups":
            return False
        api._send(backups.info())
        return True
    data = api._body()
    if path == "/account/backups/settings":
        backups.configure(data)
        store.log("%r changed the backup settings." % user["name"])
    elif path == "/account/backups/make":
        backups.begin("backup", lambda: backups._make("hand"))
    elif path == "/account/backups/restore":
        name = backups.find(data.get("name"))["name"]
        store.log("%r is putting backup %s back." % (user["name"], name))
        backups.begin("restore", lambda: backups.restore(name))
    else:
        return False
    api._send(backups.info())
    return True
