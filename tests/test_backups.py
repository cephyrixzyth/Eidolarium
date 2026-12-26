"""Automatic backups: the schedule, the server's own backups and those of one computer."""
import functools
import http.client
import io
import json
import os
import pathlib
import sqlite3
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

import accounts  # noqa: E402
import backups  # noqa: E402
import launch  # noqa: E402
from account_error import AccountError  # noqa: E402
from bridge import Hub  # noqa: E402

CLIP = b"a video clip" * 1000


def show(name):
    return json.dumps({"format": "eidolarium", "version": 1, "name": name})


def at(*when):
    return time.mktime((*when, 0, 0, 0, -1))


class ScheduleTests(unittest.TestCase):
    def test_the_next_one_comes_at_the_hour_that_was_chosen(self):
        now = at(2026, 12, 26, 12, 0)
        self.assertEqual(backups.next_time(None, now, 1, 4), now)
        self.assertEqual(backups.next_time(at(2026, 12, 26, 4, 1), now, 1, 4), at(2026, 12, 27, 4, 0))
        self.assertEqual(backups.next_time(at(2026, 12, 26, 4, 1), now, 7, 4), at(2027, 1, 2, 4, 0))
        self.assertEqual(backups.next_time(at(2026, 12, 26, 4, 1), now, 30, 4), at(2027, 1, 25, 4, 0))
        # Made by hand in the evening: the regular one still comes that night.
        self.assertEqual(backups.next_time(at(2026, 12, 25, 21, 0), now, 1, 4), at(2026, 12, 26, 4, 0))
        # A clock that was years ahead for a while does not stop backups.
        self.assertEqual(backups.next_time(at(2030, 1, 1, 4, 0), now, 1, 4), now)


class ServerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.data = pathlib.Path(self.tmp.name)
        self.clock = [at(2026, 12, 26, 12, 0)]
        self.store = accounts.AccountStore(self.data / "accounts.db", now=lambda: self.clock[0])
        self.addCleanup(self.store.close)
        self.backups = self.store.backups = backups.ServerBackups(self.store, now=lambda: self.clock[0])
        self.admin = self.store.create_user("admin", "long enough", admin=True)
        self.store.save_show(self.admin, "One", show("One"))
        self.digest = accounts.clip_digest(io.BytesIO(CLIP).read, len(CLIP))
        self.store.add_clip(self.admin, self.digest, io.BytesIO(CLIP).read, len(CLIP))

    def make(self, why="schedule"):
        self.clock[0] += 60
        return self.backups.make(why)

    def test_a_backup_holds_everything_but_the_sign_ins(self):
        token = self.store.start_session(self.admin)
        name = self.make()
        [found] = self.backups.all()
        self.assertEqual((found["name"], found["people"], found["shows"], found["clips"], found["missing"]), (name, 1, 1, 1, 0))
        copy = self.backups.folder / name / "accounts.db"
        db = sqlite3.connect(copy)
        self.addCleanup(db.close)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0], 0)
        self.assertNotIn(self.store._token_key(token).encode(), copy.read_bytes())
        self.assertEqual((self.backups.folder / "clips" / self.digest).read_bytes(), CLIP)
        self.assertTrue(self.store.session_user(token), "Making a backup signs nobody out.")
        self.assertEqual(list(self.backups.folder.glob(".partial-*")), [])

    def test_putting_one_back_undoes_what_happened_since(self):
        name = self.make()
        self.store.save_show(self.admin, "Two", show("Two"))
        self.store.delete_show(self.admin, "One")
        self.store.delete_clip(self.admin, self.digest)
        self.store.set_password("admin", "another password")
        self.store.create_user("late", "long enough")
        token = self.store.start_session(self.admin)
        self.clock[0] += 60
        self.backups.restore(name)
        self.assertEqual([s["name"] for s in self.store.shows(self.admin)], ["One"])
        self.assertTrue(self.store.verify("admin", "long enough"))
        self.assertIsNone(self.store.user("late"))
        self.assertTrue(self.store.has_clip(self.admin, self.digest))
        self.assertIsNone(self.store.session_user(token))
        # What it replaced was kept, and can itself be put back.
        before = next(b for b in self.backups.all() if b["why"] == "restore")
        self.backups.restore(before["name"])
        self.assertEqual([s["name"] for s in self.store.shows(self.admin)], ["Two"])
        self.assertEqual([p for p in self.data.iterdir() if p.name.startswith(".restore-")], [])

    def test_a_backup_from_an_older_version_is_brought_up_to_date(self):
        name = self.make()
        with sqlite3.connect(self.backups.folder / name / "accounts.db") as db:
            db.execute("DROP TABLE library")
            db.execute("ALTER TABLE users DROP COLUMN waiting")
        db.close()
        self.backups.restore(name)
        self.assertEqual(self.store.waiting(), 0)
        self.assertEqual(self.store.library.items(self.admin), [])

    def test_a_damaged_backup_changes_nothing(self):
        name = self.make()
        (self.backups.folder / name / "accounts.db").write_bytes(b"not a database" * 100)
        self.store.save_show(self.admin, "Two", show("Two"))
        with self.assertRaises(AccountError):
            self.backups.restore(name)
        self.assertEqual(len(self.store.shows(self.admin)), 2)
        for wrong in ("../../etc", "", None, "clips", "2026-01-01_000000"):
            with self.assertRaises(AccountError):
                self.backups.find(wrong)

    def test_shows_being_edited_together_are_saved_first(self):
        self.store.shares.live.flush_all = mock.Mock()
        self.make()
        self.store.shares.live.flush_all.assert_called()

    def test_old_ones_and_their_clips_go(self):
        self.backups.configure({"keep": 2})
        first, second = self.make(), self.make("hand")
        self.store.delete_clip(self.admin, self.digest)
        later = [self.make() for _ in range(3)]
        self.assertEqual([b["name"] for b in self.backups.all()], [later[2], later[1], second])
        self.assertFalse((self.backups.folder / first).exists())
        self.assertTrue((self.backups.folder / "clips" / self.digest).exists(), "The one made by hand still needs it.")
        [self.make("hand") for _ in range(2)]
        self.assertFalse((self.backups.folder / "clips" / self.digest).exists())

    def test_clips_are_copied_where_links_do_not_work(self):
        with mock.patch("os.link", side_effect=OSError("another disk")):
            self.make()
        self.assertEqual((self.backups.folder / "clips" / self.digest).read_bytes(), CLIP)

    def test_a_full_disk_stops_the_backup_and_says_so(self):
        self.make()
        usage = mock.Mock(free=1000)
        with mock.patch("shutil.disk_usage", return_value=usage), self.assertRaises(AccountError):
            self.make()
        info = self.backups.info()
        self.assertIn("free space", info["error"])
        self.assertEqual(len(info["backups"]), 1)
        self.assertGreaterEqual(info["next"], self.clock[0] + backups.RETRY)
        self.assertEqual(list(self.backups.folder.glob(".partial-*")), [])

    def test_settings_are_checked_and_kept(self):
        for wrong in ({"days": 2}, {"hour": 24}, {"keep": 0}, {"keep": True}, {"on": 1}, []):
            with self.assertRaises(AccountError):
                self.backups.configure(wrong)
        self.backups.configure({"on": False, "keep": 3, "folder": "/etc"})
        again = backups.ServerBackups(self.store)
        self.assertEqual(again.settings, {"on": False, "days": 1, "hour": 4, "keep": 3, "clips": True})
        self.assertIsNone(again.due_at())

    def test_it_runs_by_itself(self):
        self.backups.start(first=0.01, every=0.01)
        end = time.monotonic() + 10
        while not self.backups.all() and time.monotonic() < end:
            time.sleep(0.02)
        time.sleep(0.1)
        self.assertEqual([b["why"] for b in self.backups.all()], ["schedule"])
        self.clock[0] += 86400
        while len(self.backups.all()) < 2 and time.monotonic() < end:
            time.sleep(0.02)
        self.backups.close()
        self.assertEqual(len(self.backups.all()), 2)


class WebCase(unittest.TestCase):
    def serve(self, handler):
        class Quiet(handler):
            def log_message(self, *args):
                pass
        server = launch.LocalServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(launch.ROOT)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.port = server.server_address[1]

    def ask(self, method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        data = body if isinstance(body, bytes) or body is None else json.dumps(body)
        c.request(method, path, data, {"Content-Type": "application/json", **(headers or {})})
        r = c.getresponse()
        return r.status, r.read()


class AdminPageTests(WebCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = accounts.AccountStore(pathlib.Path(tmp.name) / "accounts.db")
        self.addCleanup(self.store.close)
        self.store.backups = backups.ServerBackups(self.store)
        self.addCleanup(self.store.backups.close)
        self.cookies = {}
        for name in ("admin", "guest"):
            user = self.store.create_user(name, "long enough", admin=name == "admin")
            self.cookies[name] = accounts.SESSION_COOKIE + "=" + self.store.start_session(user)
        self.serve(type("Handler", (launch.WebHandler,), {"accounts": self.store}))

    def call(self, who, method, path, body=None, header="1"):
        status, data = self.ask(method, path, body, {"Cookie": self.cookies.get(who, ""), "X-Eidolarium-Account": header})
        return status, json.loads(data)

    def test_only_an_administrator_gets_in(self):
        for who, code in (("guest", 403), ("nobody", 401)):
            self.assertEqual(self.call(who, "GET", "/account/backups")[0], code)
            for what in ("settings", "make", "restore"):
                self.assertEqual(self.call(who, "POST", "/account/backups/" + what, {})[0], code)
        self.assertEqual(self.call("admin", "POST", "/account/backups/make", {}, header="0")[0], 403)
        self.assertEqual(self.store.backups.all(), [])

    def test_make_one_and_put_it_back(self):
        status, info = self.call("admin", "POST", "/account/backups/make", {})
        self.assertEqual((status, info["busy"]), (200, "backup") if info["busy"] else (200, ""))
        end = time.monotonic() + 10
        while info["busy"] and time.monotonic() < end:
            info = self.call("admin", "GET", "/account/backups")[1]
        [made] = info["backups"]
        self.assertNotIn("hashes", made)
        self.assertEqual(self.call("admin", "POST", "/account/backups/restore", {"name": "../x"})[0], 404)
        self.assertEqual(self.call("admin", "POST", "/account/backups/settings", {"days": 7})[1]["settings"]["days"], 7)
        self.assertEqual(self.call("admin", "POST", "/account/backups/restore", {"name": made["name"]})[0], 200)
        while self.call("admin", "GET", "/account/backups")[0] != 401 and time.monotonic() < end:
            time.sleep(0.02)
        self.assertEqual(self.call("admin", "GET", "/account/backups")[0], 401)
        self.assertEqual(self.store.backups.settings["days"], 7)


class ComputerTests(WebCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        with mock.patch.dict(os.environ, {"EIDOLARIUM_DATA": self.tmp.name}):
            hub = Hub(4863)
        self.addCleanup(hub.close)
        self.hub = hub
        hub.backups = backups.ComputerBackups(self.tmp.name)
        self.serve(type("Handler", (launch.StudioHandler,), {"hub": hub}))

    def call(self, method, path, body=None, header="1"):
        return self.ask(method, "/api/backups" + path, body, {"X-Eidolarium-Bridge": header})

    def test_the_page_hands_over_the_show_and_gets_it_back(self):
        package, digest = b"PK\3\4" + b"x" * 3000000, "a" * 64
        query = "/save?show=Night%20one&clips=2&why=schedule&digest=" + digest
        self.assertTrue(json.loads(self.call("GET", "")[1])["due"])
        status, body = self.call("POST", query, package)
        info = json.loads(body)
        self.assertEqual((status, info["due"], info["backups"][0]["show"], info["backups"][0]["digest"]), (200, False, "Night one", digest))
        name = info["made"]
        self.assertEqual(self.call("GET", "/file?name=" + name)[1], package)
        self.assertEqual(self.call("GET", "/file?rig=1&name=" + name)[0], 404)
        self.assertEqual(self.call("POST", "/rig?name=" + name, {"format": "eidolarium-settings"})[0], 200)
        self.assertEqual(json.loads(self.call("GET", "/file?rig=1&name=" + name)[1]), {"format": "eidolarium-settings"})
        self.assertEqual(self.call("GET", "/file?name=../../accounts.db")[0], 404)

    def test_what_is_not_a_show_is_refused(self):
        query = "/save?show=x&clips=0&digest=" + "a" * 64
        self.assertEqual(self.call("POST", query, b"hello")[0], 422)
        self.assertEqual(self.call("POST", "/save?clips=0&digest=x", b"PK\3\4")[0], 400)
        self.assertEqual(self.call("POST", query, b"PK\3\4", header="0")[0], 403)
        self.assertEqual(self.call("GET", "", header="0")[0], 403)
        self.assertEqual(self.hub.backups.all(), [])

    def test_with_sign_in_there_are_none_of_these(self):
        self.hub.backups = None
        self.assertEqual(self.call("GET", "")[0], 404)


if __name__ == "__main__":
    unittest.main()
