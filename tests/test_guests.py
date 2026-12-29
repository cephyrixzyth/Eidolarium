"""The guest page: votes, what guests send, and that it can do nothing else."""
import base64
import http.client
import json
import pathlib
import socket
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

import guests  # noqa: E402

JPEG = b"\xff\xd8\xff\xe0" + b"photo" * 20
ALL = {"enabled": False, "photos": True, "messages": True, "songs": True, "cheer": True, "perAddress": 3}


def phone(n):
    return "%032x" % n


class Case(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = pathlib.Path(tmp.name) / "guests"
        self.now = 1000.0
        self.guests = self.fresh()

    def fresh(self, **options):
        g = guests.Guests(self.folder, clock=lambda: self.now)
        g.configure(dict(ALL, **options))
        return g

    def refused(self, status, call, *args):
        with self.assertRaises(guests.Refused) as caught:
            call(*args)
        self.assertEqual(caught.exception.status, status)


class DrawTests(Case):
    def join(self, n, name="", address="10.0.0.1", raffle=None):
        self.guests.join((address, phone(n)), {"raffle": raffle or self.guests.raffle["id"], "name": name})

    def test_each_phone_joins_once_and_learns_that_it_won(self):
        self.refused(409, self.guests.join, ("10.0.0.1", phone(1)), {"raffle": "x"})
        self.assertIsNone(self.guests.public(("10.0.0.1", phone(1)))["raffle"])
        self.guests.ask({"do": "raffle", "text": "A poster"})
        self.join(1, "Ada")
        self.join(2, "Ben")
        self.join(1, "Ada L")
        self.assertEqual(self.guests.state()["raffle"]["entries"], [[1, "Ada L"], [2, "Ben"]])
        self.guests.ask({"do": "raffle-open", "open": False})
        self.refused(409, self.join, 3)
        self.assertIsNone(self.guests.public(("10.0.0.1", phone(3)))["raffle"], "who is not in it sees nothing of a closed draw")
        self.guests.ask({"do": "raffle-won", "number": 2})
        self.guests.ask({"do": "raffle-won", "number": 2})
        self.refused(404, self.guests.ask, {"do": "raffle-won", "number": 9})
        self.assertEqual(self.guests.state()["raffle"]["won"], [2])
        self.assertTrue(self.guests.public(("10.0.0.1", phone(2)))["raffle"]["won"])
        self.assertFalse(self.guests.public(("10.0.0.1", phone(1)))["raffle"]["won"])

    def test_one_address_joins_only_so_often_and_a_number_is_used_once(self):
        self.guests.ask({"do": "raffle"})
        for n in range(3):
            self.join(n)
        self.refused(429, self.join, 9)
        self.guests.ask({"do": "raffle-remove", "number": 3})
        self.join(9)
        self.assertEqual([n for n, _ in self.guests.state()["raffle"]["entries"]], [1, 2, 4])
        self.guests.ask({"do": "raffle-forget"})
        self.assertIsNone(self.guests.state()["raffle"])


class VoteTests(Case):
    def open(self, **more):
        return self.guests.ask({"do": "open", "question": "Next?", "options": ["A", "B"], **more})["poll"]["id"]

    def vote(self, n, poll, choice, address="10.0.0.1"):
        self.guests.vote((address, phone(n)), {"poll": poll, "choice": choice})

    def test_each_phone_has_one_vote_and_may_change_it(self):
        poll = self.open()
        self.vote(1, poll, 0)
        self.vote(1, poll, 1)
        self.vote(2, poll, 1)
        self.assertEqual(self.guests.tally()["counts"], [0, 2])
        self.refused(400, self.vote, 3, poll, 2)
        self.refused(400, self.vote, 3, poll, True)
        self.refused(409, self.vote, 3, "other", 0)

    def test_one_address_has_only_so_many_votes(self):
        poll = self.open()
        for n in range(3):
            self.vote(n, poll, 0)
        self.refused(429, self.vote, 9, poll, 0)
        self.vote(1, poll, 1)  # who voted before may still change it
        self.vote(9, poll, 1, "10.0.0.2")
        self.assertEqual(self.guests.tally()["counts"], [2, 2])
        self.guests.configure(dict(ALL, perAddress=0))
        self.vote(10, poll, 1)

    def test_a_vote_ends_by_itself(self):
        poll = self.open(seconds=20)
        before = self.guests.version
        self.now += 21
        self.guests.tick()
        self.assertGreater(self.guests.version, before)
        self.assertFalse(self.guests.tally()["open"])
        self.refused(409, self.vote, 1, poll, 0)

    def test_guests_see_the_count_after_they_voted_unless_it_is_a_surprise(self):
        who = ("10.0.0.1", phone(1))
        poll = self.open()
        self.assertIsNone(self.guests.public(who)["poll"]["counts"])
        self.vote(1, poll, 0)
        self.assertEqual(self.guests.public(who)["poll"]["counts"], [1, 0])
        self.assertEqual(self.guests.public(who)["poll"]["mine"], 0)
        poll = self.open(results=False)
        self.vote(1, poll, 0)
        self.assertIsNone(self.guests.public(who)["poll"]["counts"])
        self.refused(400, self.guests.ask, {"do": "open", "options": ["only one"]})


class SendTests(Case):
    who = ("10.0.0.1", phone(1))

    def send(self, n=1, address="10.0.0.1", **data):
        self.guests.send((address, phone(n)), {"kind": "message", "text": "Hello", **data})

    def test_nothing_is_let_through_by_itself_and_all_is_kept_over_a_restart(self):
        self.send(text="  Hi\n\u202ethere \x00 ", name="Ann")
        self.send(2, kind="photo", text="", photo=base64.b64encode(JPEG).decode())
        first, second = self.guests.state()["items"]
        self.assertEqual((first["text"], first["name"], first["ok"]), ("Hi there", "Ann", False))
        self.assertEqual(self.guests.photo(second["id"]), JPEG)
        self.guests.ask({"do": "allow", "id": second["id"]})
        again = self.fresh(enabled=False)
        again.load()
        self.assertEqual([it["ok"] for it in again.state()["items"]], [False, True])
        again.ask({"do": "remove", "id": second["id"]})
        self.assertIsNone(again.photo(second["id"]))
        again.ask({"do": "clear"})
        self.assertEqual([p.name for p in self.folder.iterdir()], ["guests.json"])

    def test_what_is_refused(self):
        with self.assertRaises(guests.Refused):
            self.send(text="   ")
        for photo in ("", "not base64!", base64.b64encode(b"<svg>").decode(), None, 7):
            with self.assertRaises(guests.Refused):
                self.send(kind="photo", photo=photo)
        with self.assertRaises(guests.Refused):
            self.send(kind="ok")
        self.send()
        with self.assertRaises(guests.Refused):
            self.send()  # too soon
        self.now += 9
        self.send()
        self.guests.configure(dict(ALL, messages=False))
        self.now += 9
        with self.assertRaises(guests.Refused):
            self.send()
        self.assertIsNone(self.guests.photo("../guests"))

    def test_the_waiting_list_does_not_grow_without_end(self):
        for n in range(guests.MAX_WAITING):
            self.send(n, "10.0.%d.%d" % divmod(n, 250))
        with self.assertRaises(guests.Refused) as caught:
            self.send(999, "10.9.9.9")
        self.assertEqual(caught.exception.status, 503)

    def test_cheers_are_counted_for_a_second_and_one_phone_cannot_shout_down_the_rest(self):
        self.guests.cheer(self.who, {"n": 4})
        self.guests.cheer(("10.0.0.2", phone(2)), {"n": 100000})
        self.assertEqual(self.guests.state()["cheer"], [14, 14])
        self.now += 2
        before = self.guests.version
        self.guests.tick()
        self.assertGreater(self.guests.version, before)
        self.assertEqual(self.guests.state()["cheer"], [0, 14])


class SongbookTests(Case):
    def test_phones_look_songs_up_only_while_wishes_are_open(self):
        g = self.guests
        g.ask({"do": "songbook", "songs": ["Anna \u2013 \u00c9t\u00e9", "Bob \u2013 Winter\n", 7, ""]})
        g.ask({"do": "songbook", "songs": ["Cy \u2013 Winter Sun"], "more": True})
        self.assertEqual(g.find_songs("ETE anna"), ["Anna \u2013 \u00c9t\u00e9"])
        self.assertEqual(g.find_songs("winter"), ["Bob \u2013 Winter", "Cy \u2013 Winter Sun"])
        self.assertEqual(g.find_songs(" "), [])
        self.assertTrue(g.public(("a", phone(1)))["songbook"])
        g.configure(dict(ALL, songs=False))
        self.assertEqual(g.find_songs("winter"), [])
        self.assertFalse(g.public(("a", phone(1)))["songbook"])
        g.ask({"do": "songbook", "songs": "nonsense"})
        self.assertEqual(g.songbook, [])


class CaptionTests(Case):
    def test_phones_hear_the_next_line(self):
        g = self.guests
        order = {"do": "captions", "on": True, "languages": ["nl", "no way"], "lines": [{"id": 1, "text": {"": "Hello\u202e", "nl": "Hallo", "<b>": "x"}}, "junk", {"id": "2"}]}
        before = g.version
        g.ask(order)
        self.assertEqual(g.version, before)
        self.assertFalse(g.read_captions(-1)["on"])     # guests may not read them yet
        g.options["captions"] = True
        now = g.read_captions(-1)
        self.assertEqual((now["on"], now["languages"], now["lines"]), (True, ["nl"], [{"id": 1, "text": {"": "Hello", "nl": "Hallo"}}]))
        self.assertTrue(g.public(("a", phone(1)))["captions"])
        got = []
        waiting = threading.Thread(target=lambda: got.append(g.read_captions(now["version"])))
        waiting.start()
        time.sleep(0.05)
        self.assertEqual(got, [])
        g.ask(order)            # the same again is no news
        time.sleep(0.05)
        self.assertEqual(got, [])
        g.ask({**order, "lines": []})
        waiting.join(5)
        self.assertEqual(got[0]["lines"], [])


class LightTests(Case):
    SHOW = {"look": "wave", "colours": ["#FF0000", "red"], "blocks": ["Left", "Right"], "level": 0.5, "perBar": 3}

    def test_phones_hear_of_a_change_at_once(self):
        g = self.fresh(lights=True)
        first = g.live(("10.0.0.1", phone(1)), -1)
        self.assertIsNone(first["show"])
        heard = []
        waiting = threading.Thread(target=lambda: heard.append(g.live(("10.0.0.1", phone(1)), first["version"])))
        waiting.start()
        while not g.live_waiting:
            time.sleep(0.005)
        g.ask({"do": "lights", "show": self.SHOW, "beats": 8, "bpm": 100})
        waiting.join(5)
        self.assertEqual(heard[0]["show"], {"look": "wave", "colours": ["#ff0000"], "blocks": ["Left", "Right"], "level": 0.5, "perBar": 3})
        self.assertEqual((heard[0]["beats"], heard[0]["bpm"]), (8.0, 100.0))
        self.assertEqual(g.state()["lit"], 1)
        self.assertTrue(g.public(("10.0.0.1", phone(1)))["lights"])
        # The same again is no news.
        g.ask({"do": "lights", "show": self.SHOW, "beats": 8, "bpm": 100})
        self.assertEqual(g.live_version, heard[0]["version"])
        g.ask({"do": "hit", "colour": "#00ff00"})
        self.assertEqual(g.live(("10.0.0.1", phone(1)), -1)["hit"]["colour"], "#00ff00")

    def test_nothing_shows_when_the_setting_is_off_or_the_order_is_wrong(self):
        g = self.fresh()
        g.ask({"do": "lights", "show": self.SHOW, "beats": 0, "bpm": 100})
        self.assertIsNone(g.live(("10.0.0.1", phone(1)), -1)["show"])
        for bad in ({"look": "laser", "colours": ["#ff0000"]}, {"look": "wave", "colours": []}, "x"):
            self.refused(400, g.ask, {"do": "lights", "show": bad})


class ServerTests(Case):
    def setUp(self):
        super().setUp()
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        self.guests.configure(dict(ALL, enabled=True, port=self.port, title="Night"))
        self.addCleanup(self.guests.close)
        self.assertEqual(self.guests.error, "")

    def ask(self, method, path, body=None, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            c.request(method, path, body if isinstance(body, (bytes, type(None))) else json.dumps(body), headers)
            r = c.getresponse()
            return r.status, r.read(), r.headers
        finally:
            c.close()

    def test_only_the_guest_page_is_there(self):
        status, page, headers = self.ask("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn(b"guest.js", page)
        self.assertIn("script-src 'self'", headers["Content-Security-Policy"])
        for path in ("/control.html", "/index.html", "/api/state", "/api/guests", "/../bridge.py", "/bridge.py", "/api/guests/photo/x"):
            self.assertEqual(self.ask("GET", path)[0], 404, path)
        self.assertEqual(self.ask("POST", "/api/command", {}, **{"X-Guest": phone(1)})[0], 404)

    def test_a_vote_over_http(self):
        poll = self.guests.ask({"do": "open", "question": "Q", "options": ["A", "B"]})["poll"]["id"]
        body = {"poll": poll, "choice": 1}
        self.assertEqual(self.ask("POST", "/api/vote", body)[0], 403)  # another site's page cannot set the header
        self.assertEqual(self.ask("POST", "/api/vote", body, **{"X-Guest": phone(1)})[0], 200)
        self.assertEqual(self.ask("POST", "/api/vote", b"[1]", **{"X-Guest": phone(1)})[0], 400)
        self.assertEqual(self.ask("POST", "/api/vote", b"x" * 5000, **{"X-Guest": phone(1)})[0], 413)
        state = json.loads(self.ask("GET", "/api/guest", **{"X-Guest": phone(1)})[1])
        self.assertEqual((state["title"], state["poll"]["counts"]), ("Night", [0, 1]))
        self.assertEqual(self.guests.state()["phones"], 1)

    def test_many_at_once(self):
        poll = self.guests.ask({"do": "open", "question": "Q", "options": ["A", "B"]})["poll"]["id"]
        self.guests.configure(dict(self.guests.options, perAddress=0))
        done = []
        def one(n):
            done.append(self.ask("POST", "/api/vote", {"poll": poll, "choice": n % 2}, **{"X-Guest": phone(n)})[0])
        threads = [threading.Thread(target=one, args=(n,)) for n in range(1, 121)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(done, [200] * 120)
        self.assertEqual(self.guests.tally()["counts"], [60, 60])


if __name__ == "__main__":
    unittest.main()
