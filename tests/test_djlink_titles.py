"""Track titles from Pioneer players, against a stand-in player on this computer."""
import socket
import sys
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bridge  # noqa: E402
import djlink_titles as dt  # noqa: E402
import tempo_sync  # noqa: E402
from test_sync_video import beat_packet, status_packet  # noqa: E402

LOADED = (2, 3, 1, 77)
WORDS = {"title": "Night Bus", "artist": "Ada", "album": "Lines"}


def loaded_packet(player=1, holds=LOADED):
    p = bytearray(status_packet(player))
    p[0x28:0x2B] = bytes(holds[:3])
    p[0x2C:0x30] = holds[3].to_bytes(4, "big")
    return bytes(p)


PICTURE = b"\xff\xd8\xffcover"


def blob(value):
    return b"\x14" + len(value).to_bytes(4, "big") + value


def text(value):
    return b"\x26" + (len(value) + 1).to_bytes(4, "big") + (value + "\0").encode("utf-16-be")


def answer(transaction, kind, *args):
    body = b"".join(text(a) if isinstance(a, str) else blob(a) if isinstance(a, bytes) else dt.number_field(a) for a in args)
    return (dt.number_field(0x872349AE) + dt.number_field(transaction) + dt.number_field(kind, 2) + dt.number_field(len(args), 1)
            + b"\x14\0\0\0\x0c" + bytes(12) + body)


def until(test, seconds=3):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if test():
            return True
        time.sleep(0.01)
    return False


class Player:
    """Answers the two connections a question takes, and keeps what it was asked."""

    def __init__(self, count=4, art=0):
        self.count, self.asked, self.art = count, [], art
        self.doors = [socket.create_server(("127.0.0.1", 0)) for _ in range(2)]
        self.port = self.doors[0].getsockname()[1]
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        try:
            with self.doors[0].accept()[0] as c:
                self.asked.append(c.recv(64))
                c.sendall(self.doors[1].getsockname()[1].to_bytes(2, "big"))
            with self.doors[1].accept()[0] as c:
                c.sendall(c.recv(5))
                reader = dt.Answers(c)
                self.asked.append(reader.message())
                c.sendall(answer(0xFFFFFFFE, 0x4000, 0, 2))
                self.asked.append(reader.message())
                c.sendall(answer(1, 0x4000, 0x2002, self.count))
                if not self.count:
                    return
                self.asked.append(reader.message())
                item = lambda label, kind: answer(2, 0x4101, 0, 0, 0, label, 0, "", kind, 0, self.art, 0, 0, 0)
                c.sendall(answer(2, 0x4001, 1, 0) + item("Night Bus", 0x04) + item("Ada", 0x01000007) + item("Lines", 2) + item("Fm", 0x0F) + answer(2, 0x4201))
                if self.art:
                    self.asked.append(reader.message())
                    c.sendall(answer(3, 0x4002, 0x2003, 0, len(PICTURE), PICTURE))
        except (OSError, ValueError):
            pass

    def close(self):
        for door in self.doors:
            door.close()


class Questions(unittest.TestCase):
    def ask(self, count=4, loaded=LOADED, art=0):
        player = Player(count, art)
        self.addCleanup(player.close)
        with mock.patch.object(dt, "ASK_PORT", player.port):
            return dt.ask_track("127.0.0.1", 4, loaded), player.asked

    def test_a_track(self):
        words, asked = self.ask()
        self.assertEqual(words, WORDS)
        self.assertEqual(asked[0], b"\0\0\0\x0fRemoteDBServer\0")
        self.assertEqual(asked[1:], [(0, [4]), (0x2002, [0x04010301, 77]), (0x3000, [0x04010301, 0, 4, 0, 4, 0])])

    def test_a_cover(self):
        words, asked = self.ask(art=5)
        self.assertEqual(words, dict(WORDS, picture=PICTURE))
        self.assertEqual(asked[-1], (0x2003, [0x04080301, 5]))

    def test_a_track_rekordbox_never_saw(self):
        self.assertEqual(self.ask(loaded=(2, 3, 2, 9))[1][2], (0x2202, [0x04010302, 9]))

    def test_an_unknown_track(self):
        self.assertIsNone(self.ask(count=0)[0])

    def test_nonsense_is_refused(self):
        a, b = socket.socketpair()
        self.addCleanup(a.close)
        self.addCleanup(b.close)
        a.sendall(b"\x14\xff\xff\xff\xff")
        with self.assertRaises(ValueError):
            dt.Answers(b).field()


class Reader(unittest.TestCase):
    def test_hello(self):
        packet = dt.hello_packet(4, b"\1\2\3\4\5\6", "10.0.0.9", 3)
        self.assertEqual((len(packet), packet[0x22:0x26], packet[0x30:]), (0x36, b"\0\x36\4\1", b"\3\0\0\0\1\0"))
        self.assertEqual(dt.parse_hello(packet), (4, "Eidolarium", "10.0.0.9"))
        self.assertIsNone(dt.parse_hello(b"x" * 60))
        self.assertEqual(dt.parse_loaded(loaded_packet()), LOADED)
        self.assertIsNone(dt.parse_loaded(status_packet()))
        self.assertEqual((dt.broadcast_of("192.168.1.7"), dt.broadcast_of("169.254.3.4")), ("192.168.1.255", "169.254.255.255"))

    def hello(self, number):
        return dt.hello_packet(number, bytes(6), "127.0.0.1").replace(b"Eidolarium", b"CDJ-2000\0\0")

    def test_it_takes_a_free_number_and_gives_it_up(self):
        reader = dt.TitleReader()
        self.assertEqual(reader.pick(0), 0, "nothing is said while no player is there")
        reader.heard(self.hello(1), 0)
        reader.heard(dt.hello_packet(4, bytes(6), "127.0.0.1"), 0)
        self.assertEqual(reader.pick(1), 4, "its own hello does not count")
        reader.heard(self.hello(4), 1)
        self.assertEqual(reader.pick(1), 3)
        for n in (2, 3):
            reader.heard(self.hello(n), 1)
        self.assertEqual(reader.pick(1), 0)
        self.assertEqual(reader.error, dt.NO_NUMBER)

    def test_titles_reach_now_playing(self):
        calls = []

        def ask(host, me, loaded):
            calls.append((host, me, loaded))
            if len(calls) == 1:
                raise ConnectionResetError
            return dict(WORDS, picture=PICTURE)

        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.bind(("", 0))
            port = s.getsockname()[1]
        reader = dt.TitleReader(port, ask, 0)
        hub = bridge.Hub(4863)
        self.addCleanup(hub.close)
        follower = tempo_sync.ProDjLinkFollower(hub.set_tempo_report, port=0, status_port=0, titles=reader)
        self.assertTrue(reader.start(), reader.error)
        self.addCleanup(follower.stop)
        reader.heard(self.hello(2), time.monotonic())
        follower.handle_status(loaded_packet())
        self.assertTrue(until(lambda: reader.tracks.get(1)))
        self.assertEqual(calls, [("127.0.0.1", 4, LOADED)] * 2)
        for i in range(3):
            follower.handle(beat_packet(player=1, beat_in_bar=i + 1))
        cover = hub.covers.put(PICTURE)
        self.assertEqual([c for _, c in hub.commands], [dict(WORDS, type="track", source="djlink", cover=cover)])
        follower.handle_status(status_packet(1))
        self.assertEqual(reader.tracks, {}, "an unloaded track is forgotten")


if __name__ == "__main__":
    unittest.main()
