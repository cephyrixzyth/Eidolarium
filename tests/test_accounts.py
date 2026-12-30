"""Sign-in and saved shows: the store, and the web server with sign-in on."""
import functools
import http.client
import io
import json
import pathlib
import sqlite3
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

import accounts  # noqa: E402
import launch  # noqa: E402
import site_language
import web_guard  # noqa: E402

SHOW = json.dumps({"format": "eidolarium", "version": 1, "name": "Night one"})


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.clock = [1000.0]
        self.store = accounts.AccountStore(":memory:", now=lambda: self.clock[0])

    def tearDown(self):
        self.store.close()

    def test_passwords_are_hashed_and_checked(self):
        self.store.create_user("chris", "correct horse")
        stored = self.store._q("SELECT hash FROM users")[0][0]
        self.assertTrue(stored.startswith("scrypt$"))
        self.assertNotIn("correct horse", stored)
        self.assertTrue(self.store.verify("CHRIS", "correct horse"))
        self.assertFalse(self.store.verify("chris", "wrong horse"))
        self.assertFalse(self.store.verify("nobody", "correct horse"))

    def test_names_and_passwords_are_checked(self):
        for name in ("", "a", "-dash", "has space", "x" * 33, None, "../etc"):
            with self.assertRaises(accounts.AccountError):
                self.store.create_user(name, "long enough")
        with self.assertRaises(accounts.AccountError):
            self.store.create_user("chris", "short")
        self.store.create_user("chris", "long enough")
        with self.assertRaises(accounts.AccountError) as caught:
            self.store.create_user("Chris", "long enough")
        self.assertEqual(caught.exception.status, 409)

    def test_sessions_expire_and_are_stored_hashed(self):
        user = self.store.create_user("chris", "long enough")
        token = self.store.start_session(user)
        self.assertEqual(self.store.session_user(token)["name"], "chris")
        self.assertNotIn(token, json.dumps(self.store._q("SELECT token FROM sessions")))
        self.clock[0] += accounts.SESSION_DAYS * 86400 + 1
        self.assertIsNone(self.store.session_user(token))

    def test_password_change_signs_out_everywhere(self):
        user = self.store.create_user("chris", "long enough")
        token = self.store.start_session(user)
        with self.assertRaises(accounts.AccountError):
            self.store.change_password(user, "not it", "brand new pass")
        self.store.change_password(user, "long enough", "brand new pass")
        self.assertIsNone(self.store.session_user(token))
        self.assertTrue(self.store.verify("chris", "brand new pass"))

    def test_failed_sign_ins_are_throttled(self):
        self.store.create_user("chris", "long enough")
        for _ in range(accounts.FAIL_LIMIT):
            with self.assertRaises(accounts.AccountError):
                self.store.login("chris", "wrong", "1.2.3.4")
        with self.assertRaises(accounts.AccountError) as caught:
            self.store.login("chris", "long enough", "5.6.7.8")
        self.assertEqual(caught.exception.status, 429)
        self.clock[0] += accounts.FAIL_WINDOW + 1
        self.assertEqual(self.store.login("chris", "long enough", "5.6.7.8")["name"], "chris")

    def fail(self, name, address):
        with self.assertRaises(accounts.AccountError) as caught:
            self.store.login(name, "wrong", address)
        return caught.exception

    def test_a_pause_is_announced_and_says_how_long(self):
        self.store.create_user("chris", "long enough")
        messages = [str(self.fail("chris", "1.2.3.4")) for _ in range(accounts.FAIL_LIMIT)]
        self.assertEqual(messages[0], "Wrong name or password.")
        self.assertIn("3 tries left", messages[-4])
        self.assertIn("1 try left", messages[-2])
        self.assertIn("Try again in 15 minutes", messages[-1])
        self.clock[0] += 10 * 60 + 30
        later = self.fail("chris", "1.2.3.4")
        self.assertIn("5 minutes", str(later))
        self.assertEqual((later.status, later.retry_after), (429, 270))

    def test_unknown_names_get_the_same_answers(self):
        self.store.create_user("chris", "long enough")
        self.assertEqual([str(self.fail("chris", "1.1.1.1")) for _ in range(9)],
                         [str(self.fail("nobody", "2.2.2.2")) for _ in range(9)])

    def test_one_persons_failures_do_not_pause_the_household(self):
        self.store.create_user("chris", "long enough")
        for _ in range(accounts.FAIL_LIMIT):
            self.fail("guest", "1.2.3.4")
        self.assertEqual(self.store.login("chris", "long enough", "1.2.3.4")["name"], "chris")
        # Guessing across many names from one address does pause it.
        for i in range(accounts.ADDRESS_FAIL_LIMIT - accounts.FAIL_LIMIT):
            self.fail("name%d" % i, "1.2.3.4")
        self.assertEqual(self.fail("chris", "1.2.3.4").status, 429)
        self.assertEqual(self.store.login("chris", "long enough", "5.6.7.8")["name"], "chris")

    def test_tries_sent_together_cannot_pass_the_limit(self):
        checks = []
        self.store.verify = lambda name, password: checks.append(1) or time.sleep(0.02) or False
        def attempt():
            try:
                self.store.login("chris", "wrong", "1.2.3.4")
            except accounts.AccountError:
                pass
        threads = [threading.Thread(target=attempt) for _ in range(30)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(len(checks), accounts.FAIL_LIMIT)

    def test_failure_records_do_not_pile_up(self):
        self.store.verify = lambda name, password: False
        limit, accounts.MAX_FAIL_KEYS = accounts.MAX_FAIL_KEYS, 20
        try:
            for i in range(60):
                self.fail("name%d" % i, "10.0.0.%d" % i)
        finally:
            accounts.MAX_FAIL_KEYS = limit
        self.assertLessEqual(len(self.store.failures), 21)

    def test_unused_sign_ins_end_and_used_ones_last(self):
        user = self.store.create_user("chris", "long enough")
        idle, used = self.store.start_session(user), self.store.start_session(user)
        for _ in range(3):
            self.clock[0] += accounts.SESSION_IDLE / 2
            if self.clock[0] < 1000 + accounts.SESSION_DAYS * 86400:
                self.assertIsNotNone(self.store.session_user(used))
        self.assertIsNone(self.store.session_user(idle))

    def test_devices_can_be_signed_out(self):
        user = self.store.create_user("chris", "long enough")
        other = self.store.create_user("guest", "long enough")
        here, phone, tv = (self.store.start_session(user, d) for d in ("Chrome on Windows", "Phone remote", "TV"))
        guest = self.store.start_session(other)
        listed = self.store.sessions(user, here)
        self.assertEqual([s["device"] for s in listed if s["current"]], ["Chrome on Windows"])
        self.assertEqual(len(listed), 3)
        self.assertNotIn(here, json.dumps(listed))
        phone_id = next(s["id"] for s in listed if s["device"] == "Phone remote")
        with self.assertRaises(accounts.AccountError):
            self.store.end_session_id(other, phone_id)
        self.store.end_session_id(user, phone_id)
        self.assertIsNone(self.store.session_user(phone))
        self.assertEqual(self.store.end_other_sessions(user, here), 1)
        self.assertIsNone(self.store.session_user(tv))
        self.assertIsNotNone(self.store.session_user(here))
        self.assertIsNotNone(self.store.session_user(guest))

    def test_an_older_accounts_file_keeps_its_sign_ins(self):
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / "accounts.db"
            db = sqlite3.connect(path)
            db.executescript("""
                CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    hash TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, created REAL NOT NULL);
                CREATE TABLE sessions (token TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires REAL NOT NULL);
                INSERT INTO users VALUES (1, 'chris', 'x', 1, 0);
            """)
            db.execute("INSERT INTO sessions VALUES (?, 1, ?)", (accounts.AccountStore._token_key("old"), 1000 + 86400))
            db.commit()
            db.close()
            for _ in range(2):  # the second start finds the file already updated
                store = accounts.AccountStore(path, now=lambda: 1000.0)
                user = store.session_user("old")
                self.assertEqual(user["name"], "chris")
                self.assertEqual(len(store.sessions(user, "old")[0]["id"]), 32)
                store.close()

    def test_devices_are_named_from_the_browser(self):
        chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36"
        phone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1 Version/18.0 Mobile Safari/604.1"
        self.assertEqual(accounts.device_name(chrome), "Chrome on Windows")
        self.assertEqual(accounts.device_name(chrome + " Edg/140.0"), "Edge on Windows")
        self.assertEqual(accounts.device_name(phone), "Safari on iPhone")
        self.assertEqual(accounts.device_name(None), "Browser")

    def test_shows_belong_to_one_person(self):
        a = self.store.create_user("alex", "long enough")
        b = self.store.create_user("billie", "long enough")
        self.store.save_show(a, "Night one", SHOW)
        self.assertEqual([s["name"] for s in self.store.shows(a)], ["Night one"])
        self.assertEqual(self.store.shows(b), [])
        with self.assertRaises(accounts.AccountError):
            self.store.show(b, "Night one")
        with self.assertRaises(accounts.AccountError) as caught:
            self.store.save_show(a, "night one", SHOW)
        self.assertEqual(caught.exception.status, 409)
        self.store.save_show(a, "night one", SHOW, overwrite=True)
        self.assertEqual(len(self.store.shows(a)), 1)
        self.store.delete_show(a, "Night one")
        self.assertEqual(self.store.shows(a), [])

    def test_only_shows_are_saved(self):
        user = self.store.create_user("chris", "long enough")
        for name, text in (("x", "not json"), ("x", "{}"), ("", SHOW), ("x" * 80, SHOW), ("x", None)):
            with self.assertRaises(accounts.AccountError):
                self.store.save_show(user, name, text)

    def test_removing_a_person_removes_their_shows_but_keeps_an_admin(self):
        admin = self.store.create_user("admin", "long enough", admin=True)
        user = self.store.create_user("guest", "long enough")
        self.store.save_show(user, "Night one", SHOW)
        with self.assertRaises(accounts.AccountError):
            self.store.delete_user("admin")
        self.store.delete_user("guest")
        self.assertEqual(self.store._q("SELECT COUNT(*) FROM shows")[0][0], 0)
        self.assertTrue(self.store.user("admin")["admin"])
        self.assertEqual(admin["name"], "admin")

    def test_sign_up_is_closed_unless_turned_on(self):
        self.store.create_user("admin", "long enough", admin=True)
        with self.assertRaises(accounts.AccountError) as caught:
            self.store.sign_up("guest", "long enough")
        self.assertEqual(caught.exception.status, 403)
        self.assertIsNone(self.store.user("guest"))
        self.assertEqual([accounts.signup_mode(v) for v in ("", None, "off", "On", "approve")], ["off", "off", "off", "on", "approve"])
        with self.assertRaises(ValueError):
            accounts.signup_mode("maybe")

    def test_people_who_sign_up_wait_to_be_let_in(self):
        self.store.signup = "approve"
        with self.assertRaises(accounts.AccountError):
            self.store.sign_up("guest", "long enough")  # The first account is the administrator's.
        admin = self.store.create_user("admin", "long enough", admin=True)
        self.assertTrue(self.store.sign_up("guest", "long enough")["waiting"])
        self.assertFalse(self.store.user("guest")["admin"])
        with self.assertRaises(accounts.AccountError) as caught:
            self.store.login("guest", "long enough")
        self.assertIn("let you in", str(caught.exception))
        with self.assertRaises(accounts.AccountError) as caught:
            self.store.login("guest", "wrong password")
        self.assertIn("Wrong name", str(caught.exception))
        self.assertIsNone(self.store.session_user(self.store.start_session(self.store.user("guest"))))
        self.assertEqual(self.store.shares.people(admin), [])
        self.assertEqual(self.store.waiting(), 1)
        self.store.approve("guest")
        self.assertEqual(self.store.login("guest", "long enough")["name"], "guest")
        self.assertEqual(self.store.shares.people(admin), ["guest"])

    def test_sign_ups_are_limited_for_each_address(self):
        self.store.signup = "on"
        self.store.create_user("admin", "long enough", admin=True)
        self.store.sign_up("guest0", "long enough", "10.0.0.1")
        for _ in range(accounts.SIGNUP_LIMIT - 1):  # A name that is taken counts as well.
            with self.assertRaises(accounts.AccountError) as caught:
                self.store.sign_up("guest0", "long enough", "10.0.0.1")
            self.assertEqual(caught.exception.status, 409)
        with self.assertRaises(accounts.AccountError) as caught:
            self.store.sign_up("another", "long enough", "10.0.0.1")
        self.assertEqual(caught.exception.status, 429)
        self.store.sign_up("another", "long enough", "10.0.0.2")
        self.clock[0] += accounts.SIGNUP_WINDOW + 1
        self.store.sign_up("later", "long enough", "10.0.0.1")
        self.assertEqual(set(self.store.signups), {"signup:10.0.0.1", "signups"})

    def test_the_working_copy_is_not_replaced_unseen(self):
        user = self.store.create_user("chris", "long enough")
        self.assertEqual(self.store.draft(user), {"version": 0})
        first = self.store.save_draft(user, SHOW, 0, "d1", "Chrome on Windows")
        for base in (0, None, True, first["version"] + 1):
            with self.assertRaises(accounts.AccountError) as caught:
                self.store.save_draft(user, SHOW, base)
            self.assertEqual(caught.exception.status, 409)
        second = self.store.save_draft(user, SHOW, first["version"], "d2")
        self.assertGreater(second["version"], first["version"])
        self.assertNotIn("show", self.store.draft(user))
        self.assertEqual(self.store.draft(user, text=True)["show"], SHOW)
        self.assertEqual(self.store.draft(user)["name"], "Night one")
        with self.assertRaises(accounts.AccountError):
            self.store.save_draft(user, "{}", second["version"])
        self.assertEqual(self.store.shows(user), [])

    def test_clips_of_the_working_copy_are_kept(self):
        user = self.store.create_user("chris", "long enough")
        data = b"clip"
        digest = accounts.clip_digest(io.BytesIO(data).read, len(data))
        self.store.add_clip(user, digest, io.BytesIO(data).read, len(data))
        self.store.save_draft(user, json.dumps({"format": "eidolarium", "version": 1, "clip": digest}), 0)
        self.assertEqual(self.store.prune_clips(user)["removed"], 0)

    def test_setup_needs_the_code_and_works_once(self):
        code = self.store.new_setup_code()
        with self.assertRaises(accounts.AccountError):
            self.store.setup("WRONG", "chris", "long enough")
        user = self.store.setup(code.lower(), "chris", "long enough")
        self.assertTrue(user["admin"])
        with self.assertRaises(accounts.AccountError):
            self.store.setup(code, "other", "long enough")


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        cls.store = accounts.open_store(pathlib.Path(cls.folder.name) / "accounts.db", "admin", "admin password", log=lambda m: None)
        handler = type("WebHandler", (launch.WebHandler,), {"accounts": cls.store})
        cls.server = launch.LocalServer(("127.0.0.1", 0), functools.partial(handler, directory=str(launch.ROOT)))
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.store.close()
        cls.folder.cleanup()

    def request(self, method, path, body=None, cookie=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Host": "127.0.0.1:%d" % self.port}
        if body is not None:
            h.update({"Content-Type": "application/json", "X-Eidolarium-Account": "1"})
        if cookie:
            h["Cookie"] = cookie
        h.update(headers or {})
        conn.request(method, path, json.dumps(body) if body is not None else None, h)
        response = conn.getresponse()
        data = response.read()
        conn.close()
        return response, data

    def sign_in(self, name="admin", password="admin password"):
        response, _ = self.request("POST", "/account/login", {"username": name, "password": password})
        self.assertEqual(response.status, 200)
        cookies = response.headers.get_all("Set-Cookie")
        self.assertTrue(any("HttpOnly" in c and c.startswith("eidolarium_session=") for c in cookies))
        return "; ".join(c.split(";")[0] for c in cookies)

    def test_signed_out_visitors_see_only_the_sign_in_page(self):
        response, _ = self.request("GET", "/")
        self.assertEqual(response.status, 303)
        self.assertTrue(response.headers["Location"].startswith("/login.html?next="))
        self.assertEqual(self.request("GET", "/app.js")[0].status, 401)
        self.assertEqual(self.request("GET", "/account/shows")[0].status, 401)
        for path in ("/login.html", "/login.js", "/account-client.js", "/mark.svg", "/theme.css", "/ui-boot.js", "/fonts/plex-sans-400.woff2", "/fonts/instrument-serif.ttf"):
            self.assertEqual(self.request("GET", path)[0].status, 200, path)
        status = json.loads(self.request("GET", "/account/status")[1])
        self.assertEqual(status, {"enabled": True, "setup": False, "signup": "off", "language": "", "user": None})

    def test_an_administrator_chooses_the_language_for_everyone(self):
        self.addCleanup(setattr, site_language, "site", site_language.site)
        site_language.site = site_language.SiteLanguage(self.folder.name)
        admin = self.sign_in()
        self.request("POST", "/account/users/create", {"username": "speaker", "password": "long enough"}, admin)
        person = self.sign_in("speaker", "long enough")
        for cookie, status in ((None, 401), (person, 403), (admin, 200)):
            self.assertEqual(self.request("POST", "/account/language", {"language": "es-MX"}, cookie)[0].status, status)
        self.assertEqual(self.request("POST", "/account/language", {"language": "../x"}, admin)[0].status, 400)
        # The sign-in page knows it and may load the words.
        self.assertEqual(json.loads(self.request("GET", "/account/status")[1])["language"], "es-MX")
        for path in ("/interface-language.js", "/languages.js", "/words/es-MX.json"):
            self.assertEqual(self.request("GET", path)[0].status, 200, path)

    def test_signed_in_people_reach_the_studio_and_their_shows(self):
        cookie = self.sign_in()
        self.assertEqual(self.request("GET", "/", cookie=cookie)[0].status, 200)
        self.assertEqual(self.request("GET", "/app.js", cookie=cookie)[0].status, 200)
        response, _ = self.request("POST", "/account/shows/save", {"name": "Night one", "show": SHOW}, cookie)
        self.assertEqual(response.status, 200)
        shows = json.loads(self.request("GET", "/account/shows", cookie=cookie)[1])["shows"]
        self.assertEqual([s["name"] for s in shows], ["Night one"])
        response, data = self.request("GET", "/account/shows/open?name=Night%20one", cookie=cookie)
        self.assertEqual(json.loads(data)["name"], "Night one")
        self.request("POST", "/account/shows/delete", {"name": "Night one"}, cookie)

    def test_writes_from_other_sites_are_refused(self):
        cookie = self.sign_in()
        body = {"name": "Night one", "show": SHOW}
        response, _ = self.request("POST", "/account/shows/save", body, cookie, {"Origin": "https://evil.example"})
        self.assertEqual(response.status, 403)
        response, _ = self.request("POST", "/account/shows/save", body, cookie, {"X-Eidolarium-Account": "0"})
        self.assertEqual(response.status, 403)
        response, _ = self.request("POST", "/account/shows/save", body, cookie, {"Sec-Fetch-Site": "cross-site"})
        self.assertEqual(response.status, 403)

    def test_only_admins_manage_people(self):
        admin = self.sign_in()
        response, _ = self.request("POST", "/account/users/create", {"username": "guest", "password": "guest password"}, admin)
        self.assertEqual(response.status, 200)
        guest = self.sign_in("guest", "guest password")
        self.assertEqual(self.request("GET", "/account/users", cookie=guest)[0].status, 403)
        self.assertEqual(self.request("POST", "/account/users/delete", {"username": "admin"}, guest)[0].status, 403)
        self.assertEqual(self.request("POST", "/account/users/delete", {"username": "guest"}, admin)[0].status, 200)
        self.assertEqual(self.request("GET", "/account/shows", cookie=guest)[0].status, 401)

    def upload(self, cookie, data, digest=None, headers=None):
        digest = digest or accounts.clip_digest(__import__("io").BytesIO(data).read, len(data))
        h = {"Content-Type": "application/octet-stream", "X-Eidolarium-Account": "1", **(headers or {})}
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.request("POST", "/account/clips/upload?hash=" + digest, data,
                     {"Host": "127.0.0.1:%d" % self.port, "Cookie": cookie, **h})
        response = conn.getresponse()
        body = response.read()
        conn.close()
        return response, body, digest

    def test_clips_are_kept_on_the_server_for_each_person(self):
        admin = self.sign_in()
        clip = bytes(range(256)) * 20000 + b"tail"  # just over 4 MiB, so two hash chunks
        response, body, digest = self.upload(admin, clip)
        self.assertEqual(response.status, 200, body)
        self.assertEqual(json.loads(body), {"hash": digest, "bytes": len(clip), "stored": True})
        # A clip already on the server is answered at once, without reading it again
        # (the studio asks /account/clips/has first, so it never sends one).
        small = b"x" * 1000
        self.upload(admin, small)
        self.assertEqual(json.loads(self.upload(admin, small)[1])["stored"], False)
        self.request("POST", "/account/clips/delete", {"hash": accounts.clip_digest(__import__("io").BytesIO(small).read, 1000)}, admin)
        has = json.loads(self.request("GET", "/account/clips/has?hash=" + digest, cookie=admin)[1])
        self.assertEqual(has, {"exists": True})
        response, data = self.request("GET", "/account/clips/get?hash=" + digest, cookie=admin)
        self.assertEqual((response.status, data), (200, clip))
        listing = json.loads(self.request("GET", "/account/clips", cookie=admin)[1])
        self.assertEqual([c["hash"] for c in listing["clips"]], [digest])
        self.assertEqual(listing["bytes"], len(clip))

        # Another person cannot see it, and signed-out visitors get nothing.
        self.request("POST", "/account/users/create", {"username": "viewer", "password": "viewer password"}, admin)
        viewer = self.sign_in("viewer", "viewer password")
        self.assertEqual(self.request("GET", "/account/clips/get?hash=" + digest, cookie=viewer)[0].status, 404)
        self.assertEqual(self.request("GET", "/account/clips/get?hash=" + digest)[0].status, 401)
        self.request("POST", "/account/users/delete", {"username": "viewer"}, admin)

        response, _ = self.request("POST", "/account/clips/delete", {"hash": digest}, admin)
        self.assertEqual(response.status, 200)
        self.assertEqual(self.request("GET", "/account/clips/get?hash=" + digest, cookie=admin)[0].status, 404)

    def test_unused_clips_can_be_pruned(self):
        admin = self.sign_in()
        kept, current, unused = (b"kept clip" * 50, b"current clip" * 50, b"unused clip" * 50)
        digests = [self.upload(admin, data)[2] for data in (kept, current, unused)]
        show = json.dumps({"format": "eidolarium", "version": 1, "name": "Clips",
                           "assets": [{"source": json.dumps({"clip": {"hash": digests[0]}})}]})
        self.request("POST", "/account/shows/save", {"name": "Clips", "show": show}, admin)
        response, body = self.request("POST", "/account/clips/prune", {"keep": [digests[1]]}, admin)
        self.assertEqual(json.loads(body), {"removed": 1, "bytes": len(unused)})
        left = {c["hash"] for c in json.loads(self.request("GET", "/account/clips", cookie=admin)[1])["clips"]}
        self.assertEqual(left, set(digests[:2]))
        self.request("POST", "/account/shows/delete", {"name": "Clips"}, admin)
        self.request("POST", "/account/clips/prune", {}, admin)

    def test_clip_uploads_are_checked(self):
        admin = self.sign_in()
        clip = b"not really a video" * 100
        response, body, _ = self.upload(admin, clip, digest="0" * 64)
        self.assertEqual(response.status, 422, "a clip whose bytes do not match its hash is refused")
        self.assertEqual(self.upload(admin, clip, digest="../../etc")[0].status, 400)
        self.assertEqual(self.upload(admin, clip, headers={"X-Eidolarium-Account": "0"})[0].status, 403)
        self.assertEqual(self.upload(admin, clip, headers={"Origin": "https://evil.example"})[0].status, 403)
        limit = accounts.MAX_CLIP_BYTES
        accounts.MAX_CLIP_BYTES = 100
        try:
            self.assertEqual(self.upload(admin, clip)[0].status, 413)
        finally:
            accounts.MAX_CLIP_BYTES = limit
        quota = accounts.MAX_USER_CLIP_BYTES
        accounts.MAX_USER_CLIP_BYTES = 100
        try:
            self.assertEqual(self.upload(admin, clip)[0].status, 413)
        finally:
            accounts.MAX_USER_CLIP_BYTES = quota
        self.assertEqual(json.loads(self.request("GET", "/account/clips", cookie=admin)[1])["clips"], [])

    def test_sign_up_and_the_working_copy_over_http(self):
        status = lambda cookie=None: json.loads(self.request("GET", "/account/status", cookie=cookie)[1])
        self.assertEqual(status()["signup"], "off")
        self.assertEqual(self.request("POST", "/account/signup", {"username": "walkin", "password": "long enough"})[0].status, 403)
        self.assertEqual(self.request("GET", "/account/draft")[0].status, 401)
        self.store.signup = "approve"
        try:
            response, data = self.request("POST", "/account/signup", {"username": "walkin", "password": "long enough", "admin": True})
            self.assertEqual((response.status, json.loads(data)), (200, {"waiting": True}))
            self.assertIsNone(response.headers["Set-Cookie"])
            admin = self.sign_in()
            self.assertEqual(status(admin)["waiting"], 1)
            self.assertEqual(self.request("POST", "/account/users/approve", {"username": "walkin"}, admin)[0].status, 200)
            guest = self.sign_in("walkin", "long enough")
            self.assertEqual(status(guest)["user"], {"name": "walkin", "admin": False})
            self.assertNotIn("waiting", status(guest))
            self.assertEqual(self.request("POST", "/account/users/approve", {"username": "walkin"}, guest)[0].status, 403)
            saved = json.loads(self.request("POST", "/account/draft", {"show": SHOW, "base": 0, "digest": "d"}, guest)[1])
            self.assertEqual(self.request("POST", "/account/draft", {"show": SHOW, "base": 0}, guest)[0].status, 409)
            self.assertEqual(json.loads(self.request("GET", "/account/draft?text=1", cookie=guest)[1])["version"], saved["version"])
            self.assertEqual(json.loads(self.request("GET", "/account/draft", cookie=admin)[1]), {"version": 0})
        finally:
            self.store.signup = "off"

    def test_sign_out_ends_the_session(self):
        cookie = self.sign_in()
        response, _ = self.request("POST", "/account/logout", {}, cookie)
        self.assertEqual(response.status, 200)
        self.assertEqual(self.request("GET", "/app.js", cookie=cookie)[0].status, 401)

    def test_devices_are_listed_and_signed_out_over_http(self):
        here, there = self.sign_in(), self.sign_in()
        self.assertEqual(self.request("GET", "/account/sessions")[0].status, 401)
        listed = json.loads(self.request("GET", "/account/sessions", cookie=here)[1])["sessions"]
        self.assertEqual(sum(s["current"] for s in listed), 1)
        self.assertEqual(self.request("POST", "/account/sessions/end-others", {}, here, {"X-Eidolarium-Account": "0"})[0].status, 403)
        self.assertEqual(self.request("POST", "/account/sessions/end-others", {}, here)[0].status, 200)
        self.assertEqual(self.request("GET", "/app.js", cookie=there)[0].status, 401)
        current = next(s["id"] for s in listed if s["current"])
        response, data = self.request("POST", "/account/sessions/end", {"id": current}, here)
        self.assertTrue(json.loads(data)["current"])
        self.assertTrue(any("Max-Age=0" in c for c in response.headers.get_all("Set-Cookie")))
        self.assertEqual(self.request("GET", "/app.js", cookie=here)[0].status, 401)

    def test_a_visitor_cannot_choose_their_address(self):
        """A made-up X-Forwarded-For on every try does not get round the address limit."""
        self.store.failures.clear()
        try:
            for i in range(accounts.ADDRESS_FAIL_LIMIT):
                self.request("POST", "/account/login", {"username": "name%d" % i, "password": "wrong"},
                             headers={"X-Forwarded-For": "10.9.8.%d" % i})
            response, _ = self.request("POST", "/account/login", {"username": "other", "password": "wrong"},
                                       headers={"X-Forwarded-For": "10.9.9.9"})
            self.assertEqual(response.status, 429)
            self.assertGreater(int(response.headers["Retry-After"]), 0)
        finally:
            self.store.failures.clear()

    def test_bad_sign_in_bodies_are_refused(self):
        for name in (7, None, ["admin"]):
            response, _ = self.request("POST", "/account/login", {"username": name, "password": "wrong"})
            self.assertEqual(response.status, 403)
        self.store.failures.clear()

    def test_pages_carry_security_headers(self):
        login, _ = self.request("GET", "/login.html")
        self.assertIn("script-src 'self';", login.headers["Content-Security-Policy"])
        self.assertEqual(login.headers["X-Frame-Options"], "DENY")
        studio, _ = self.request("GET", "/", cookie=self.sign_in())
        self.assertIn("frame-ancestors 'self'", studio.headers["Content-Security-Policy"])
        self.assertNotIn("unsafe-inline", studio.headers["Content-Security-Policy"].split("style-src")[0])
        for path in ("/", "/mark.svg", "/account/status", "/nothing.js"):
            response, _ = self.request("GET", path)
            self.assertEqual(response.headers.get_all("X-Content-Type-Options"), ["nosniff"], path)


class ProxyTests(unittest.TestCase):
    def test_forwarded_addresses_count_only_from_named_proxies(self):
        proxies = web_guard.parse_proxies("172.17.0.0/16, 10.0.0.5")
        find = lambda peer, forwarded: web_guard.client_address(peer, forwarded, proxies)
        self.assertEqual(find("172.17.0.1", "203.0.113.9"), "203.0.113.9")
        self.assertEqual(find("::ffff:172.17.0.1", "203.0.113.9"), "203.0.113.9")
        # The visitor wrote the left part; the proxy added the right.
        self.assertEqual(find("172.17.0.1", "1.1.1.1, 203.0.113.9"), "203.0.113.9")
        self.assertEqual(find("172.17.0.1", "1.1.1.1, 203.0.113.9, 10.0.0.5"), "203.0.113.9")
        self.assertEqual(find("192.168.1.7", "203.0.113.9"), "192.168.1.7")
        self.assertEqual(find("172.17.0.1", "rubbish"), "172.17.0.1")
        self.assertEqual(find("172.17.0.1", ""), "172.17.0.1")
        self.assertEqual(web_guard.client_address("172.17.0.1", "203.0.113.9", ()), "172.17.0.1")
        with self.assertRaises(ValueError):
            web_guard.parse_proxies("nginx")


class DisabledTests(unittest.TestCase):
    def test_status_says_sign_in_is_off(self):
        server = launch.LocalServer(("127.0.0.1", 0), functools.partial(launch.WebHandler, directory=str(launch.ROOT)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=10)
            conn.request("GET", "/account/status")
            self.assertEqual(json.loads(conn.getresponse().read()), {"enabled": False, "language": ""})
            conn.request("GET", "/")
            self.assertEqual(conn.getresponse().status, 200)
            conn.close()
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
