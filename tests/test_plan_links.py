"""Links that let a client look at a plan without an account."""
import http.client
import http.server
import json
import pathlib
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

import accounts  # noqa: E402
import launch  # noqa: E402
import plan_links  # noqa: E402
from account_error import AccountError  # noqa: E402

PLAN = {"data": "QUJD"}
LOCKED = {"data": "QUJD", "salt": "AAAA", "iv": "BBBB", "rounds": 310000}


class PlanLinkTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.store = accounts.AccountStore(pathlib.Path(self.folder.name) / "accounts.db")
        self.ana, self.ben = (self.store.create_user(n, "long enough") for n in ("ana", "ben"))
        self.plans = self.store.plans

    def tearDown(self):
        self.store.close()
        self.folder.cleanup()

    def refused(self, status, run, *args):
        with self.assertRaises(AccountError) as caught:
            run(*args)
        self.assertEqual(caught.exception.status, status, str(caught.exception))

    def test_a_link_opens_until_it_ends_or_is_switched_off(self):
        made = self.plans.publish(self.ana, {"plan": PLAN, "name": " Hall \n one ", "days": 7})
        self.assertRegex(made["key"], r"^[\w-]{32}$")
        self.assertEqual(json.loads(self.plans.open(made["key"])), PLAN)
        listed = self.plans.links(self.ana)[0]
        self.assertEqual((listed["name"], listed["views"], listed["locked"], listed["over"]), ("Hall one", 1, False, False))
        self.assertEqual(self.plans.links(self.ben), [])
        now = self.store.now()
        self.store.now = lambda: now + 8 * 86400
        self.refused(404, self.plans.open, made["key"])
        self.assertTrue(self.plans.links(self.ana)[0]["over"])
        # A newer plan with new days opens the same address again.
        self.assertEqual(self.plans.publish(self.ana, {"id": made["id"], "plan": LOCKED, "days": 0})["key"], made["key"])
        self.assertEqual(json.loads(self.plans.open(made["key"])), LOCKED)
        self.assertEqual(self.plans.links(self.ana)[0]["name"], "Hall one")
        self.refused(404, self.plans.remove, self.ben, made["id"])
        self.refused(404, self.plans.publish, self.ben, {"id": made["id"], "plan": PLAN})
        self.plans.remove(self.ana, made["id"])
        self.refused(404, self.plans.open, made["key"])
        for wrong in (None, "", "x" * 32, "' OR 1=1 --"):
            self.refused(404, self.plans.open, wrong)

    def test_only_sealed_plans_and_within_limits(self):
        for wrong in (None, "x", {}, {"data": "<script>"}, {"data": "QUJD", "salt": "AAAA"}, {**LOCKED, "rounds": True}, {**LOCKED, "iv": "A" * 99}):
            self.refused(422, self.plans.publish, self.ana, {"plan": wrong})
        self.plans.publish(self.ana, {"plan": {**PLAN, "note": "<b>"}})
        self.assertNotIn("note", self.store._q("SELECT body FROM plan_links")[0][0])
        for days in (-1, True, 1.5, 99999):
            self.refused(400, self.plans.publish, self.ana, {"plan": PLAN, "days": days})
        for _ in range(plan_links.MAX_LINKS - 1):
            self.plans.publish(self.ana, {"plan": PLAN})
        self.refused(409, self.plans.publish, self.ana, {"plan": PLAN})
        self.plans.publish(self.ben, {"plan": PLAN})

    def test_links_go_with_their_owner(self):
        key = self.plans.publish(self.ben, {"plan": PLAN})["key"]
        self.store.delete_user("ben")
        self.refused(404, self.plans.open, key)

    def test_over_the_network_without_signing_in(self):
        class Quiet(launch.WebHandler):
            accounts = self.store

            def log_message(self, *args):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            def ask(method, path, headers=None, body=None):
                c = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=10)
                c.request(method, path, body, headers or {})
                reply = c.getresponse()
                out = reply.status, reply.headers, reply.read()
                c.close()
                return out

            key = self.plans.publish(self.ana, {"plan": PLAN})["key"]
            status, headers, body = ask("GET", "/account/plan-view", {"X-Eidolarium-Plan": key})
            self.assertEqual((status, json.loads(body)), (200, {"plan": PLAN}))
            self.assertIn("no-store", headers.get_all("Cache-Control"))
            self.assertEqual(ask("GET", "/account/plan-view")[0], 404)
            self.assertEqual(ask("GET", "/account/plan-view?key=" + key)[0], 404)
            status, headers, _ = ask("GET", "/plan-view.html")
            self.assertEqual(status, 200)
            self.assertIn("script-src 'self';", headers["Content-Security-Policy"])
            self.assertIn("frame-ancestors 'none'", headers["Content-Security-Policy"])
            for path in ("/plan-view.js", "/venue-view.js", "/venue-snapshot.js"):
                self.assertEqual(ask("GET", path)[0], 200, path)
            # Everything else still asks for a sign-in.
            for path in ("/account/plans", "/venue-page.js", "/account/shows"):
                self.assertEqual(ask("GET", path)[0], 401, path)
            self.assertEqual(ask("POST", "/account/plans/publish", {"Content-Type": "application/json", "X-Eidolarium-Account": "1"}, json.dumps({"plan": PLAN}))[0], 401)
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
