import json
import socket
import struct
import sys
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import mdns  # noqa: E402
import os2l  # noqa: E402
import tcnet  # noqa: E402
from bridge import clean_command  # noqa: E402
from tempo_sync import TempoSync  # noqa: E402


def wait(ready, seconds=4):
    end = time.monotonic() + seconds
    while time.monotonic() < end and not ready():
        time.sleep(0.01)
    return ready()


class Os2lTests(unittest.TestCase):
    def server(self):
        reports, commands = [], []
        server = os2l.Os2lServer(reports.append, commands.append, lambda: [], port=0, announce=False)
        server.start()
        self.addCleanup(server.stop)
        client = socket.create_connection(("127.0.0.1", server.port), timeout=3)
        self.addCleanup(client.close)
        return server, client, reports, commands

    def test_beats_buttons_and_faders(self):
        server, client, reports, commands = self.server()
        self.assertEqual(json.loads(client.recv(1000))["evt"], "subscribe")
        # With nothing between the objects, and cut in the middle of one.
        said = ('{"evt":"subscribed","trigger":"deck master get_title","value":"Søng {1}"}{"evt":"beat","change":false,"pos":21,"bpm":121.96,"strength":0.9}'
                '{"evt":"btn","name":"Drop","state":"on"}\n{"evt":"cmd","id":2,"param":50.0}{"evt":"beat","pos":22,"bpm":122}').encode()
        for i in range(0, len(said), 9):
            client.sendall(said[i:i + 9])
            time.sleep(0.002)
        self.assertTrue(wait(lambda: len(reports) == 2), server.error)
        self.assertEqual([(r["bpm"], r["beat"]) for r in reports], [(121.96, 4021.0), (122.0, 4022.0)])
        self.assertEqual(reports[0]["track"]["title"], "Søng {1}")
        self.assertEqual(commands, [{"type": "button", "name": "Drop", "on": True}, {"type": "macro", "index": 1, "value": 0.5}])
        self.assertEqual([clean_command(c) for c in commands], commands)
        self.assertEqual([d["name"] for d in server.devices.values()], ["127.0.0.1"])
        client.close()
        self.assertTrue(wait(lambda: not server.devices))

    def test_nonsense(self):
        server, client, reports, commands = self.server()
        for item in ({"evt": "beat", "bpm": "fast"}, {"evt": "beat", "bpm": 1e9}, {"evt": "btn"}, {"evt": "cmd", "id": 1}, {}, {"evt": ["beat"]}):
            server.handle(item, {}, 0)
        self.assertEqual((reports, commands), ([], []))
        self.assertEqual(os2l.objects('x{"a":1}{"b'), ([{"a": 1}], '{"b'))
        # Text that never ends an object is not kept for ever.
        try:
            client.sendall(b"{" + b"x" * (os2l.MAX_TEXT + 5000))
        except OSError:
            pass
        self.assertTrue(wait(lambda: not server.devices))
        self.assertIsNone(clean_command({"type": "button", "name": " "}))

    def test_a_taken_port_is_said(self):
        other = socket.create_server(("0.0.0.0", 0))
        self.addCleanup(other.close)
        server = os2l.Os2lServer(print, print, lambda: [], port=other.getsockname()[1], announce=False)
        server.start()
        self.assertIn("Close other light software", server.error)


class MdnsTests(unittest.TestCase):
    def test_answers_what_is_asked_for(self):
        a = mdns.Announcer("_os2l._tcp", "Eidolarium", 9996, lambda: ["192.168.1.20"])
        ask = lambda name, kind, flags=0: struct.pack(">6H", 0, flags, 1, 0, 0, 0) + mdns.name_bytes(name) + struct.pack(">HH", kind, 1)
        self.assertTrue(a.wanted(ask("_OS2L._tcp.local", mdns.PTR)))
        self.assertTrue(a.wanted(ask("Eidolarium._os2l._tcp.local", mdns.SRV)))
        self.assertFalse(a.wanted(ask("_http._tcp.local", mdns.PTR)))
        self.assertFalse(a.wanted(ask("_os2l._tcp.local", mdns.PTR, 0x8400)))
        packet = a.packet()
        self.assertEqual(struct.unpack(">6H", packet[:12]), (0, 0x8400, 0, 4, 0, 0))
        self.assertIn(socket.inet_aton("192.168.1.20"), packet)
        self.assertIn(struct.pack(">HHH", 0, 0, 9996), packet)
        name, at = mdns.read_name(packet, 12)
        self.assertEqual((name, struct.unpack(">H", packet[at:at + 2])[0]), ("_os2l._tcp.local", mdns.PTR))

    def test_broken_packets(self):
        # A name that points at itself would be read for ever.
        loop = struct.pack(">6H", 0, 0, 1, 0, 0, 0) + b"\xc0\x0c\0\x0c\0\1"
        for data in (b"", b"x" * 5, loop, struct.pack(">6H", 0, 0, 9, 0, 0, 0) + b"\5ab"):
            self.assertEqual(mdns.questions(data), [])


class FakeMaster:
    """A show control program with two layers that play: 1 at 120, and 2, the sync master, at 128."""

    def __init__(self):
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.bind(("127.0.0.1", 0))
        self.sock.settimeout(2)

    def head(self, kind):
        return struct.pack("<HBB3sB8sBBHI", 7, 3, 5, b"TCN", kind, b"MASTER\0\0", 1, tcnet.MASTER, 0, 0)

    def opt_in(self):
        return self.head(tcnet.OPT_IN) + struct.pack("<HHHH16s16s4B", 1, self.sock.getsockname()[1], 5, 0, b"Shop", b"Bridge", 1, 0, 0, 0)

    def time(self, markers, ms=(0, 61500), running=True):
        out = bytearray(154)
        out[:24] = self.head(tcnet.TIME)
        struct.pack_into("<2I", out, 24, *ms)
        out[88:90] = bytes(markers)
        out[96:98] = bytes((3, 3))
        out[105] = 25
        out[112:118] = bytes((0, 1 if running else 0, 1, 2, 3, 4))
        return bytes(out)

    def metrics(self, layer, bpm, master, track):
        out = bytearray(122)
        out[:24] = self.head(tcnet.DATA)
        out[24:30] = bytes((tcnet.METRICS, layer, 0, 3, 0, master))
        struct.pack_into("<I", out, 112, int(bpm * 100))
        struct.pack_into("<I", out, 118, track)
        return bytes(out)

    def meta(self, layer, artist, title, track, code="utf-16-le"):
        out = bytearray(548)
        out[:24] = self.head(tcnet.DATA)
        out[24:26] = bytes((tcnet.META, layer))
        out[29:29 + len(artist.encode(code))] = artist.encode(code)
        out[285:285 + len(title.encode(code))] = title.encode(code)
        struct.pack_into("<I", out, 543, track)
        return bytes(out)


class TcnetTests(unittest.TestCase):
    def follow(self, player=0, clock="off"):
        master, got, codes = FakeMaster(), [], []
        self.addCleanup(master.sock.close)
        f = tcnet.TcnetFollower(got.append, player, clock, codes.append, 0, 0, targets=())
        for p in (master.metrics(1, 120, 0, 10), master.metrics(2, 128, 1, 11), master.meta(2, "Somebody", "Søng", 11)):
            f.handle(tcnet.parse(p), "127.0.0.1", 1.0)
        for i, markers in enumerate(((1, 3), (1, 4), (2, 4), (2, 1), (2, 1), (2, 2))):
            f.handle(tcnet.parse(master.time(markers)), "127.0.0.1", 1.1 + i / 10)
        return master, f, got, codes

    def test_follows_the_sync_master(self):
        _, f, got, codes = self.follow()
        self.assertEqual({(g["bpm"], g["player"], g["master"]) for g in got}, {(128, 2, 2)})
        self.assertEqual([g["beat"] % 4 for g in got], [2, 3, 0, 1])
        self.assertEqual([b["beat"] - a["beat"] for a, b in zip(got, got[1:])], [1, 1, 1])
        self.assertEqual(got[0]["track"], {"title": "Søng", "artist": "Somebody"})
        self.assertEqual(codes, [])

    def test_a_chosen_layer_and_its_clock(self):
        _, _, got, codes = self.follow(1)
        self.assertEqual({(g["bpm"], g["player"]) for g in got}, {(120, 1)})
        self.assertEqual(self.follow(2, "layer")[3], [(1, 2, 3, 4, 1)])
        self.assertEqual(self.follow(2, "track")[3], [(0, 1, 1, 15, 3)])
        master, f, _, codes = self.follow(2, "layer")
        f.handle(tcnet.parse(master.time((1, 1), running=False)), "127.0.0.1", 2.0)
        self.assertEqual(len(codes), 1)

    def test_joins_and_asks_over_the_network(self):
        master, got = FakeMaster(), []
        self.addCleanup(master.sock.close)
        f = tcnet.TcnetFollower(got.append, 0, port=0, time_port=0, targets=())
        # Two free ports in place of the fixed ones.
        f.start()
        self.addCleanup(f.stop)
        self.assertEqual(f.error, "")
        master.sock.sendto(master.opt_in(), ("127.0.0.1", f.socks[0].getsockname()[1]))
        asked = set()
        end = time.monotonic() + 4
        while time.monotonic() < end and not (tcnet.META, 2) in asked:
            data, back = master.sock.recvfrom(2000)
            self.assertEqual(data[4:7], b"TCN")
            if data[7] == tcnet.OPT_IN:
                self.assertEqual((len(data), struct.unpack_from("<H", data, 26)[0], data[17]), (68, f.own_port, tcnet.SLAVE))
            if data[7] == tcnet.REQUEST:
                asked.add(tuple(data[24:26]))
                if tuple(data[24:26]) == (tcnet.METRICS, 2):
                    master.sock.sendto(master.metrics(2, 128, 1, 11), back)
        self.assertIn((tcnet.META, 2), asked)
        for marker in (1, 2):
            master.sock.sendto(master.time((0, marker)), ("127.0.0.1", f.socks[1].getsockname()[1]))
            time.sleep(0.02)
        self.assertTrue(wait(lambda: len(got) == 2))
        self.assertEqual(got[1]["bpm"], 128)

    def test_noise(self):
        for data in (b"", b"x" * 200, b"\0\0\3\5TCN\xfe" + bytes(40), b"\0\0\3\5TCN\xc8" + bytes(130)):
            self.assertIsNone(tcnet.parse(data))
        self.assertEqual(tcnet.words("Søng".encode() + bytes(9)), "Søng")
        self.assertEqual(tcnet.words(b""), "")

    def test_the_bridge_can_choose_both(self):
        sync = TempoSync(lambda r: None, link_module=False, os2l_port=0, tcnet_ports=(0, 0))
        self.addCleanup(sync.stop)
        self.assertTrue(sync.configure("os2l"))
        self.assertEqual((sync.info()["error"], sync.info()["devices"], sync.info()["port"] > 0), ("", [], True))
        self.assertTrue(sync.configure("tcnet", 8, clock="track"))
        self.assertFalse(sync.configure("tcnet", 8, clock="track"))
        self.assertTrue(sync.configure("tcnet", 8, clock="layer"))
        self.assertEqual((sync.info()["error"], sync.info()["devices"]), ("", []))


if __name__ == "__main__":
    unittest.main()
