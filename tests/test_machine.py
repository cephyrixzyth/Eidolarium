"""Editing a show machine from another computer: files in parts, one editor, and the way over both launchers."""
import functools
import io
import json
import os
import pathlib
import socket
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import accounts  # noqa: E402
import bridge  # noqa: E402
import launch  # noqa: E402
import machine  # noqa: E402
from account_error import AccountError  # noqa: E402

SHOW = {"format": "eidolarium", "version": 1, "name": "Gala", "fade": 1}


def digest_of(data):
    return accounts.clip_digest(io.BytesIO(data).read, len(data))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Files(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = pathlib.Path(folder.name) / "files"
        self.clips = machine.ClipFolder(self.root)

    def test_a_file_goes_on_where_it_stopped_and_shows_up_whole(self):
        data = os.urandom(100000)
        digest = digest_of(data)
        self.assertEqual(self.clips.have(digest), {"done": False, "at": 0})
        self.clips.put(digest, len(data), 0, data[:40000])
        again = machine.ClipFolder(self.root)  # The launcher was started anew.
        self.assertEqual(again.have(digest), {"done": False, "at": 40000})
        with self.assertRaises(AccountError):
            again.file(digest)
        # A part that was sent twice, or too early, changes nothing.
        self.assertEqual(again.put(digest, len(data), 0, data[:40000])["at"], 40000)
        self.assertEqual(again.put(digest, len(data), 50000, data[50000:])["at"], 40000)
        self.assertTrue(again.put(digest, len(data), 40000, data[40000:])["done"])
        self.assertEqual(again.file(digest).read_bytes(), data)
        self.assertEqual([p.name for p in self.root.iterdir()], [digest])

    def test_a_damaged_file_starts_over(self):
        data = b"right" * 100
        with self.assertRaises(AccountError) as caught:
            self.clips.put(digest_of(data), len(data), 0, b"wrong" * 100)
        self.assertEqual(caught.exception.status, 422)
        self.assertEqual(self.clips.have(digest_of(data))["at"], 0)

    def test_only_hashes_and_files_that_fit(self):
        for name in ("../../etc/passwd", "a" * 63, "A" * 64, None):
            with self.assertRaises(AccountError):
                self.clips.have(name)
        with self.assertRaises(AccountError):
            self.clips.put("a" * 64, accounts.MAX_CLIP_BYTES + 1, 0, b"x")

    def test_unused_old_files_go(self):
        for data in (b"used", b"old", b"new"):
            self.clips.put(digest_of(data), len(data), 0, data)
        self.clips.put(digest_of(b"half"), 4, 0, b"ha")
        long_ago = time.time() - 20 * 86400
        for data in (b"used", b"old"):
            os.utime(self.root / digest_of(data), (long_ago, long_ago))
        os.utime((self.root / digest_of(b"half")).with_suffix(".part"), (long_ago, long_ago))
        self.clips.prune('{"hash":"%s"}' % digest_of(b"used"))
        self.assertEqual({p.name for p in self.root.iterdir()}, {digest_of(b"used"), digest_of(b"new")})


class Editing(unittest.TestCase):
    """The show machine's hub, and a laptop's launcher that reaches it over the remote port."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        before = os.environ.get("EIDOLARIUM_DATA")
        self.addCleanup(lambda: os.environ.pop("EIDOLARIUM_DATA") if before is None else os.environ.update(EIDOLARIUM_DATA=before))
        self.port = free_port()
        self.hubs, self.urls = [], []
        for name in ("stage", "laptop"):
            os.environ["EIDOLARIUM_DATA"] = os.path.join(folder.name, name)
            hub = bridge.Hub(0)
            self.addCleanup(hub.close)
            handler = type("StudioHandler", (launch.StudioHandler,), {"hub": hub})
            server = launch.LocalServer(("127.0.0.1", 0), functools.partial(handler, directory=str(launch.ROOT)))
            threading.Thread(target=server.serve_forever, daemon=True).start()
            self.addCleanup(server.server_close)
            self.addCleanup(server.shutdown)
            self.hubs.append(hub)
            self.urls.append("http://127.0.0.1:%d/api/" % server.server_address[1])
        self.stage, self.laptop = self.hubs
        self.stage.studio_streams = 1
        self.stage.configure({"pin": "2468", "remote": {"enabled": True, "port": self.port}, "machine": {"role": "machine"}})
        self.link()
        # The studio page on the machine: it opens its show when it is asked to.
        push = self.stage.machine.push
        def page(cmd):
            push(cmd)
            if cmd["type"] == "machineOpen":
                threading.Thread(target=lambda: self.ask(0, "machine/join", {"client": "page" * 3, "text": json.dumps(SHOW), "kept": True})).start()
        self.stage.machine.push = page

    def link(self, pin="2468"):
        self.laptop.configure({"machine": {"role": "editor", "address": "127.0.0.1:%d" % self.port, "pin": pin}})

    def ask(self, who, path, body=None, raw=None, headers=None):
        data = raw if raw is not None else json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(self.urls[who] + path, data, {
            "X-Eidolarium-Bridge": "1", "Content-Type": "application/octet-stream" if raw is not None else "application/json", **(headers or {})})
        try:
            with urllib.request.urlopen(request, timeout=20) as answer:
                got = answer.read()
                return answer.status, json.loads(got) if answer.headers["Content-Type"] == "application/json" else got
        except urllib.error.HTTPError as exc:
            with exc:
                got = exc.read()
            return exc.code, json.loads(got) if got.startswith(b"{") else got

    def join(self, client, claim=True):
        status, answer = self.ask(1, "machine-link/join", {"client": client, "claim": claim})
        self.assertEqual(status, 200, answer)
        return answer

    def change(self, client, room, version, fade, who=1):
        return self.ask(who, "machine-link/change" if who else "machine/change",
                        {"client": client, "room": room, "version": version, "ops": [{"p": ["show", "fade"], "v": fade}]})

    def test_one_edits_at_a_time_and_another_can_take_over(self):
        first = self.join("laptop-one")
        room = first["room"]
        self.assertEqual((first["doc"]["show"], first["edit"], first["kept"], first["editor"]), (SHOW, True, True, "laptop-one"))
        self.assertEqual(self.change("laptop-one", room, 0, 2), (200, {"version": 1}))
        # The machine hears of it, and may not change anything itself meanwhile.
        status, heard = self.ask(0, "machine/wait?show=1&client=pagepagepage&room=%s&version=0&people=99&said=0" % room)
        self.assertEqual((status, heard["changes"][0]["ops"][0]["v"], heard["edit"] if "edit" in heard else False), (200, 2, False))
        status, answer = self.change("page" * 3, room, 1, 3, who=0)
        self.assertEqual(status, 423)
        self.assertIn("is editing", answer["error"])
        # A second laptop watches, asks, and takes over.
        second = self.join("laptop-two")
        self.assertEqual((second["edit"], second["editor"]), (False, "laptop-one"))
        self.assertEqual(self.ask(1, "machine-link/claim", {"client": "laptop-two"})[0], 409)
        self.assertEqual(self.ask(1, "machine-link/claim", {"client": "laptop-two", "force": True})[0], 200)
        self.assertEqual(self.change("laptop-one", room, 1, 4)[0], 423)
        self.assertEqual(self.change("laptop-two", room, 1, 5)[0], 200)
        # With nobody editing, the machine changes its own show again.
        self.ask(1, "machine-link/leave", {"client": "laptop-two"})
        self.assertEqual(self.change("page" * 3, room, 2, 6, who=0)[0], 200)
        self.assertEqual(self.change("laptop-one", room, 3, 7)[0], 423)

    def test_nobody_passes_for_the_machine(self):
        self.join("laptop-one")
        self.assertEqual(self.ask(1, "machine-link/leave", {"client": "page" * 3})[0], 400)
        self.assertEqual(self.ask(1, "machine-link/join", {"client": "page" * 3})[0], 400)

    def test_wrong_pin_and_a_machine_that_is_not_one(self):
        self.link("1111")
        status, answer = self.ask(1, "machine-link/join", {"client": "laptop-one"})
        self.assertEqual((status, "PIN" in answer["error"]), (403, True))
        self.link()
        self.stage.configure({"machine": {"role": "off"}})
        self.assertEqual(self.ask(1, "machine-link/join", {"client": "laptop-one"})[0], 404)
        self.assertEqual(self.ask(1, "machine-link/clip-have?hash=" + "a" * 64)[0], 404)
        self.laptop.configure({"machine": {"role": "off"}})
        self.assertEqual(self.ask(1, "machine-link/state")[0], 400)
        self.assertEqual(self.ask(1, "machine-link/config", {})[0], 404)
        # Not from another website either.
        self.assertEqual(self.ask(1, "machine-link/join", {}, headers={"X-Eidolarium-Bridge": ""})[0], 403)

    def test_a_machine_that_is_switched_off_is_said_so(self):
        self.stage.configure({"remote": {"enabled": False, "port": self.port}})
        status, answer = self.ask(1, "machine-link/join", {"client": "laptop-one"})
        self.assertEqual(status, 502)
        self.assertIn("does not answer", answer["error"])

    def test_files_go_over_in_parts_and_state_and_picture_come_back(self):
        data = os.urandom(50000)
        where = "?hash=%s&size=%d&at=" % (digest_of(data), len(data))
        self.assertEqual(self.ask(1, "machine-link/clip-put" + where + "0", raw=data[:20000])[1], {"done": False, "at": 20000})
        self.assertEqual(self.ask(0, "machine/clip?hash=" + digest_of(data))[0], 404)
        self.assertTrue(self.ask(1, "machine-link/clip-put" + where + "20000", raw=data[20000:])[1]["done"])
        self.assertEqual(self.ask(0, "machine/clip?hash=" + digest_of(data))[1], data)
        self.assertEqual(self.ask(1, "machine-link/clip?hash=%s&at=49000&n=5000" % digest_of(data))[1], data[49000:])
        self.stage.set_state({"scene": "Prism", "cueIndex": 1})
        self.assertEqual(self.ask(1, "machine-link/state")[1]["scene"], "Prism")
        self.assertEqual(self.stage.info()["previewWanted"], False)
        self.stage.set_preview(b"\xff\xd8jpeg")
        self.assertEqual(self.ask(1, "machine-link/preview")[1], b"\xff\xd8jpeg")
        self.assertEqual(self.stage.info()["previewWanted"], True)
        self.assertEqual(self.ask(1, "machine-link/command", {"type": "cue", "index": 1})[0], 200)


if __name__ == "__main__":
    unittest.main()
