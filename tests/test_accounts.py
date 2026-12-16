"""Sign-in and saved shows: the store, and the web server with sign-in on."""
import functools
import http.client
import json
import pathlib
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

import accounts  # noqa: E402
import launch  # noqa: E402

SHOW = json.dumps({"format": "prism-stage", "version": 1, "name": "Night one"})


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
            h.update({"Content-Type": "application/json", "X-Prism-Account": "1"})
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
        self.assertTrue(any("HttpOnly" in c and c.startswith("prism_session=") for c in cookies))
        return "; ".join(c.split(";")[0] for c in cookies)

    def test_signed_out_visitors_see_only_the_sign_in_page(self):
        response, _ = self.request("GET", "/")
        self.assertEqual(response.status, 303)
        self.assertTrue(response.headers["Location"].startswith("/login.html?next="))
        self.assertEqual(self.request("GET", "/app.js")[0].status, 401)
        self.assertEqual(self.request("GET", "/account/shows")[0].status, 401)
        for path in ("/login.html", "/login.js", "/account-client.js", "/mark.svg", "/fonts/dm-sans.ttf"):
            self.assertEqual(self.request("GET", path)[0].status, 200, path)
        status = json.loads(self.request("GET", "/account/status")[1])
        self.assertEqual(status, {"enabled": True, "setup": False, "user": None})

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
        response, _ = self.request("POST", "/account/shows/save", body, cookie, {"X-Prism-Account": "0"})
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

    def test_sign_out_ends_the_session(self):
        cookie = self.sign_in()
        response, _ = self.request("POST", "/account/logout", {}, cookie)
        self.assertEqual(response.status, 200)
        self.assertEqual(self.request("GET", "/app.js", cookie=cookie)[0].status, 401)


class DisabledTests(unittest.TestCase):
    def test_status_says_sign_in_is_off(self):
        server = launch.LocalServer(("127.0.0.1", 0), functools.partial(launch.WebHandler, directory=str(launch.ROOT)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=10)
            conn.request("GET", "/account/status")
            self.assertEqual(json.loads(conn.getresponse().read()), {"enabled": False})
            conn.request("GET", "/")
            self.assertEqual(conn.getresponse().status, 200)
            conn.close()
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
