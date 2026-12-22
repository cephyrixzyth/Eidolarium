import json
import pathlib
import socket
import sys
import time
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import bridge  # noqa: E402
import studios  # noqa: E402


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def until(check, seconds=6):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if check():
            return True
        time.sleep(0.02)
    return False


class Addresses(unittest.TestCase):
    def test_reading(self):
        self.assertEqual(studios.read_addresses("10.0.0.5, https://stage-left:4900 10.0.0.5 ftp://x user@evil/%s :: http://a b:99999"),
                         [(False, "10.0.0.5", 4864), (True, "stage-left", 4900), (False, "evil", 4864), (False, "a", 4864)])


class Pair(unittest.TestCase):
    """A lead and a follower, each a whole hub, talking over the follower's remote port."""

    def setUp(self):
        self.port = free_port()
        self.follower, self.lead = bridge.Hub(0), bridge.Hub(0)
        self.addCleanup(self.follower.close)
        self.addCleanup(self.lead.close)
        self.follower.configure({"pin": "2468", "remote": {"enabled": True, "port": self.port}, "studios": {"role": "backup"}})
        self.follower.studio_streams = 1
        self.follower.set_state({"show": "Gala", "scene": "Prism", "cueIndex": 1, "standby": True})

    def link(self, pin="2468"):
        self.lead.configure({"studios": {"role": "lead", "addresses": "127.0.0.1:%d" % self.port, "pin": pin}})

    def peer(self):
        return self.lead.studios.info()["peers"][0]

    def followed(self):
        return [c["state"] for _, c in self.follower.commands if c["type"] == "follow"]

    def test_state_and_heartbeat(self):
        self.link()
        self.lead.set_state({"show": "Gala", "cueIndex": 3, "blackout": True, "health": {"fps": 60}})
        self.assertTrue(until(lambda: any(s.get("cueIndex") == 3 for s in self.followed())))
        self.assertNotIn("health", self.followed()[-1])
        self.assertTrue(until(lambda: self.peer()["ok"]))
        peer = self.peer()
        self.assertEqual((peer["role"], peer["show"], peer["cueIndex"], peer["live"]), ("backup", "Gala", 1, False))
        self.assertTrue(self.follower.studios.info()["leading"])
        count = len(self.followed())
        self.assertTrue(until(lambda: len(self.followed()) > count), "a word every second without changes")

    def test_a_wrong_pin_is_named(self):
        self.link("1111")
        self.assertTrue(until(lambda: "PIN" in self.peer()["error"]))
        self.assertEqual(self.followed(), [])

    def test_typing_the_pin_late_does_not_lock_the_lead_out(self):
        self.link("")
        self.assertTrue(until(lambda: self.peer()["error"] == "Enter its PIN."))
        self.link("1111")
        self.assertTrue(until(lambda: "PIN" in self.peer()["error"] and "accept" in self.peer()["error"]))
        for blackout in (True, False) * 6:
            self.lead.set_state({"show": "Gala", "blackout": blackout})
            time.sleep(0.06)
        self.link()
        self.assertTrue(until(lambda: self.peer()["ok"]))

    def test_a_studio_that_works_alone_refuses(self):
        self.follower.configure({"studios": {"role": "off"}})
        self.link()
        self.assertTrue(until(lambda: "not set to follow" in self.peer()["error"]))

    def test_a_show_is_handed_over(self):
        self.link()
        self.assertEqual(self.lead.studios.send_show(b"PK\x03\x04show"), 1)
        self.assertTrue(until(lambda: any(c["type"] == "followShow" for _, c in self.follower.commands)))
        cmd = [c for _, c in self.follower.commands if c["type"] == "followShow"][0]
        self.assertEqual(self.follower.take_phone_media(cmd["id"]), ("application/zip", b"PK\x03\x04show"))

    def test_the_pin_guards_both_paths(self):
        for path in ("/api/follow", "/api/follow-show"):
            request = urllib.request.Request("http://127.0.0.1:%d%s" % (self.port, path), data=json.dumps({"cueIndex": 1}).encode(), headers={"Content-Type": "application/json"})
            with self.assertRaises(urllib.error.HTTPError) as caught:
                urllib.request.urlopen(request, timeout=3)
            caught.exception.close()
            self.assertEqual(caught.exception.code, 401)

    def test_finding(self):
        found = studios.Studios.find(["127.0.0.1"], 0.5)
        self.assertEqual([(f["address"], f["role"]) for f in found], [("127.0.0.1:%d" % self.port, "backup")])


if __name__ == "__main__":
    unittest.main()
