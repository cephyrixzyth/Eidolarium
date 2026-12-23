import json
import socket
import struct
import sys
import threading
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import stagelinq  # noqa: E402
from stagelinq import text  # noqa: E402
from tempo_sync import TempoSync  # noqa: E402

TOKEN = bytes(range(16))


class FakePlayer:
    """Two decks: deck 1 plays at 120 and deck 2, the tempo master, at 128."""

    def __init__(self):
        self.main, self.beat, self.state = (socket.create_server(("127.0.0.1", 0)) for _ in range(3))
        self.asked, self.stop = [], False
        for run in (self.run_main, self.run_beat, self.run_state):
            threading.Thread(target=run, daemon=True).start()

    def close(self):
        self.stop = True
        for s in (self.main, self.beat, self.state):
            s.close()

    def announcement(self):
        return b"airD" + TOKEN + text("prime4") + text(stagelinq.HOWDY) + text("JC11") + text("1.0") + struct.pack(">H", self.main.getsockname()[1])

    def run_main(self):
        sock, _ = self.main.accept()
        assert sock.recv(20)[:4] == b"\0\0\0\2"
        out = struct.pack(">I", 1) + TOKEN + bytes(24)
        for name, server in (("BeatInfo", self.beat), ("StateMap", self.state), ("FileTransfer", self.beat)):
            out += struct.pack(">I", 0) + TOKEN + text(name) + struct.pack(">H", server.getsockname()[1])
        # In pieces, as a network may deliver it.
        for i in range(0, len(out), 7):
            sock.sendall(out[i:i + 7])
        while not self.stop and sock.recv(1000):
            pass

    def hello(self, server):
        sock, _ = server.accept()
        file = sock.makefile("rb")
        file.read(20)
        name = file.read(struct.unpack(">I", file.read(4))[0]).decode("utf-16-be")
        file.read(2)
        return sock, file, name

    def run_beat(self):
        sock, file, name = self.hello(self.beat)
        self.asked.append((name, file.read(8)))
        start = time.monotonic()
        while not self.stop:
            t = time.monotonic() - start
            body = struct.pack(">IQI", 2, 0, 2) + struct.pack(">3d", t * 2, 400, 120) + struct.pack(">3d", 100 + t * 128 / 60, 400, 128) + bytes(16)
            try:
                sock.sendall(struct.pack(">I", len(body)) + body)
            except OSError:
                return
            time.sleep(0.01)

    def run_state(self):
        sock, file, name = self.hello(self.state)
        body = file.read(struct.unpack(">I", file.read(4))[0])
        self.asked.append((name, body))
        for key, value in (("/Engine/Deck1/PlayState", {"type": 1, "state": True}), ("/Engine/Deck2/PlayState", {"type": 1, "state": True}),
                           ("/Client/Deck2/DeckIsMaster", {"type": 1, "state": True}), ("/Engine/Deck2/Track/SongName", {"type": 8, "string": "Søng"})):
            body = b"smaa\0\0\0\0" + text(key) + text(json.dumps(value))
            sock.sendall(struct.pack(">I", len(body)) + body)
        while not self.stop and sock.recv(1000):
            pass


class StagelinqTests(unittest.TestCase):
    def follow(self, player=0):
        fake, got = FakePlayer(), []
        self.addCleanup(fake.close)
        follower = stagelinq.StagelinqFollower(got.append, player, port=0, targets=())
        self.addCleanup(follower.stop)
        follower.handle(fake.announcement(), "127.0.0.1")
        end = time.monotonic() + 4
        while time.monotonic() < end and (len(got) < 5 or (not player and got[-1]["player"] != 2)):
            time.sleep(0.02)
        self.assertTrue(got, follower.error)
        return fake, follower, got

    def test_follows_the_master_deck(self):
        fake, follower, got = self.follow()
        time.sleep(0.3)
        a, b = got[-4], got[-1]
        self.assertEqual((b["player"], b["bpm"], b["master"], b["track"]["title"]), (2, 128, 2, "Søng"))
        self.assertAlmostEqual((b["beat"] - a["beat"]) / (b["at"] - a["at"]), 128 / 60, delta=0.3)
        self.assertEqual([d["bpm"] for d in follower.devices.values()], [120, 128])
        self.assertIn(("BeatInfo", b"\0\0\0\4\0\0\0\0"), fake.asked)
        # The same announcement again does not connect twice; a goodbye lets go.
        follower.handle(fake.announcement(), "127.0.0.1")
        self.assertEqual(len(follower.players), 1)
        follower.handle(fake.announcement().replace(text(stagelinq.HOWDY), text(stagelinq.EXIT)), "127.0.0.1")
        self.assertEqual(follower.players, {})

    def test_a_chosen_deck(self):
        _, _, got = self.follow(1)
        self.assertEqual({(g["player"], g["bpm"]) for g in got}, {(1, 120)})

    def test_noise_is_ignored(self):
        follower = stagelinq.StagelinqFollower(print, port=0, targets=())
        for data in (b"", b"airD", b"airD" + bytes(16) + b"\xff\xff\xff\xff", stagelinq.announcement(TOKEN), b"x" * 90):
            follower.handle(data, "127.0.0.1")
        self.assertEqual(follower.players, {})
        self.assertIsNone(stagelinq.parse_beats(b"\0\0\0\2" + bytes(8) + b"\0\0\0\4"))
        self.assertIsNone(stagelinq.parse_state(b"smaa\0\0\0\0" + text("a") + text("[1]")))

    def test_the_bridge_can_choose_it(self):
        sync = TempoSync(lambda r: None, link_module=False, stagelinq_port=0)
        self.addCleanup(sync.stop)
        self.assertTrue(sync.configure("stagelinq"))
        self.assertEqual((sync.info()["mode"], sync.info()["devices"], sync.info()["error"]), ("stagelinq", [], ""))


if __name__ == "__main__":
    unittest.main()
