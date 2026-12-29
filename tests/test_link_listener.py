"""The built-in Ableton Link follower (tempo_sync.LinkListener).

Packets here follow the layout Link peers send. When the LinkPython module is
installed, the last test also follows a real Link peer on this machine.

Run with  python3 -m unittest tests/test_link_listener.py
"""
import pathlib
import socket
import struct
import sys
import threading
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import tempo_sync  # noqa: E402


def entry(key, value):
    return key + struct.pack(">I", len(value)) + value


def alive(node=b"NODE0001", session=b"SESSION1", bpm=120.0, beat_origin=0.0, time_origin=0,
          endpoint=("127.0.0.1", 5000), kind=tempo_sync.LINK_ALIVE, ttl=5):
    payload = entry(b"tmln", struct.pack(">qqq", round(60e6 / bpm), round(beat_origin * 1e6), time_origin))
    payload += entry(b"sess", session)
    payload += entry(b"stst", bytes(17))
    if endpoint:
        payload += entry(b"mep4", socket.inet_aton(endpoint[0]) + struct.pack(">H", endpoint[1]))
    return tempo_sync.LINK_DISCOVERY + bytes([kind, ttl, 0, 0]) + node + payload


def free_udp_port():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


class LinkPacketTests(unittest.TestCase):
    def test_discovery_packet_gives_tempo_timeline_and_endpoint(self):
        peer = tempo_sync.parse_link_discovery(alive(bpm=123.0, beat_origin=1.026952, time_origin=0,
                                                     endpoint=("192.168.1.20", 50105)))
        self.assertEqual(peer["type"], tempo_sync.LINK_ALIVE)
        self.assertEqual(peer["session"], b"SESSION1")
        self.assertAlmostEqual(60e6 / peer["micros_per_beat"], 123.0, places=2)
        self.assertAlmostEqual(peer["beat_origin"], 1.026952)
        self.assertEqual(peer["endpoint"], ("192.168.1.20", 50105))

    def test_other_packets_are_ignored(self):
        self.assertIsNone(tempo_sync.parse_link_discovery(b"Qspt1WmJOL" + bytes(40)))
        with self.assertRaises(ValueError):  # The listener drops truncated packets.
            tempo_sync.parse_link_discovery(alive()[:30])
        with self.assertRaises(ValueError):
            tempo_sync.parse_link_entries(b"tmln\x00\x00\x00\x18" + bytes(4))
        bye = tempo_sync.parse_link_discovery(alive(kind=tempo_sync.LINK_BYEBYE)[:20])
        self.assertEqual(bye["type"], tempo_sync.LINK_BYEBYE)

    def test_ping_and_pong(self):
        ping = tempo_sync.link_ping(123456789)
        self.assertEqual(ping[:9], tempo_sync.LINK_MEASURE + b"\x01")
        pong = (tempo_sync.LINK_MEASURE + b"\x02" + entry(b"sess", b"SESSION1")
                + entry(b"__gt", struct.pack(">q", 1868899)) + entry(b"__ht", struct.pack(">q", 123456789)))
        self.assertEqual(tempo_sync.parse_link_pong(pong), (b"SESSION1", 1868899, 123456789))
        self.assertIsNone(tempo_sync.parse_link_pong(ping))


class LinkListenerTests(unittest.TestCase):
    def test_reports_the_largest_session_on_the_measured_clock(self):
        listener = tempo_sync.LinkListener(lambda r: None)
        now = 100.0
        listener.handle(alive(node=b"A0000001", session=b"BIG00001", bpm=128.0, beat_origin=10.0, time_origin=0), now)
        listener.handle(alive(node=b"A0000002", session=b"BIG00001", bpm=128.0, beat_origin=10.0, time_origin=0), now)
        listener.handle(alive(node=b"B0000001", session=b"SMALL001", bpm=90.0), now)
        self.assertIsNone(listener.sample(now))  # No clock measurement yet.
        # Ghost time is host time plus 5 s; a ping sent at 99.99 s came back at 100.01 s.
        listener.add_measurement(b"BIG00001", 105_000_000, 99_990_000, 100_010_000)
        report = listener.sample(now)
        self.assertEqual((report["bpm"], report["peers"], report["via"]), (128.0, 2, "built-in"))
        self.assertAlmostEqual(report["beat"], 10.0 + 105_000_000 / (60e6 / 128.0), places=3)
        self.assertFalse(listener.set_tempo(140))

    def test_peers_leave_and_expire(self):
        listener = tempo_sync.LinkListener(lambda r: None)
        listener.handle(alive(node=b"A0000001", ttl=5), 0.0)
        listener.handle(alive(node=b"A0000002", ttl=5), 0.0)
        self.assertEqual(listener.session(1.0)[1], 2)
        listener.handle(alive(node=b"A0000001", kind=tempo_sync.LINK_BYEBYE)[:20], 1.0)
        self.assertEqual(listener.session(1.0)[1], 1)
        self.assertEqual(listener.session(10.0), (None, 0))

    def test_measures_a_peer_over_udp(self):
        # A stand-in peer: announces itself and answers pings with ghost = host + 7 s.
        measure = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        measure.bind(("127.0.0.1", 0))
        measure.settimeout(0.2)
        stop = threading.Event()

        def answer():
            while not stop.is_set():
                try:
                    data, addr = measure.recvfrom(2048)
                except socket.timeout:
                    continue
                except OSError:
                    return
                host = struct.unpack(">q", data[17:25])[0]
                measure.sendto(tempo_sync.LINK_MEASURE + b"\x02" + entry(b"sess", b"SESSION1")
                               + entry(b"__gt", struct.pack(">q", host + 7_000_000))
                               + entry(b"__ht", struct.pack(">q", host)), addr)

        threading.Thread(target=answer, daemon=True).start()
        port = free_udp_port()
        got = []
        listener = tempo_sync.LinkListener(got.append, port=port, rate=0.02)
        self.assertTrue(listener.start(), listener.error)
        try:
            sender = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            packet = alive(bpm=100.0, beat_origin=0.0, time_origin=0, endpoint=measure.getsockname())
            deadline = time.time() + 3
            while not got and time.time() < deadline:
                sender.sendto(packet, ("127.0.0.1", port))
                time.sleep(0.05)
            sender.close()
            self.assertTrue(got, listener.error)
            report = got[-1]
            expected = (report["at"] * 1e6 + 7_000_000) / 600_000
            self.assertEqual(report["bpm"], 100.0)
            self.assertAlmostEqual(report["beat"], expected, delta=0.02)
        finally:
            listener.stop()
            stop.set()
            measure.close()

    def test_joins_the_link_group_on_every_adapter(self):
        calls = []

        class Recorder:
            def setsockopt(self, level, option, value):
                calls.append(socket.inet_ntoa(value[4:8]))
                if value[4:8] == socket.inet_aton("10.0.0.5"):
                    raise OSError("already joined")

        joined = tempo_sync.join_link_group(Recorder(), tempo_sync.LINK_GROUP, ["192.168.50.10", "10.0.0.5"])
        self.assertEqual(calls, ["0.0.0.0", "192.168.50.10", "10.0.0.5"])
        self.assertEqual(joined, ["192.168.50.10"])
        for address in tempo_sync.local_ipv4_addresses():
            self.assertFalse(address.startswith("127."))
            socket.inet_aton(address)

    def test_tempo_sync_uses_the_built_in_follower_without_linkpython_or_carabiner(self):
        closed = socket.socket()
        closed.bind(("127.0.0.1", 0))
        carabiner_port = closed.getsockname()[1]
        closed.close()
        sync = tempo_sync.TempoSync(lambda r: None, link_module=False, carabiner_port=carabiner_port,
                                    link_port=free_udp_port())
        try:
            sync.configure("link")
            self.assertIsInstance(sync.follower, tempo_sync.LinkPeer)
            self.assertEqual(sync.info()["via"], "built-in")
            self.assertTrue(sync.set_tempo(130))
        finally:
            sync.stop()


class LinkPeerTests(unittest.TestCase):
    def peer(self, port=None, **options):
        got = []
        peer = tempo_sync.LinkPeer(got.append, port=port or free_udp_port(), rate=0.02, **options)
        self.assertTrue(peer.start(), peer.error)
        self.addCleanup(peer.stop)
        return peer, got

    def test_a_tempo_goes_on_from_the_beat_of_the_session(self):
        peer, _ = self.peer(addresses=[])
        peer.handle(alive(bpm=120.0, beat_origin=8.0, time_origin=1_000_000, endpoint=None))
        self.assertFalse(peer.set_tempo(100), "the clock of the session is not known yet")
        peer.add_measurement(b"SESSION1", 0, 0, 0)
        before = peer.sample()
        self.assertTrue(peer.set_tempo(90))
        after = peer.sample()
        self.assertEqual((peer.joined, after["bpm"], after["peers"]), (b"SESSION1", 90.0, 1))
        self.assertAlmostEqual(after["beat"], before["beat"], delta=0.1)
        # A tempo that began earlier is old news; one that began later counts.
        peer.handle(alive(bpm=70.0, beat_origin=8.0, endpoint=None))
        self.assertEqual(peer.sample()["bpm"], 90.0)
        peer.handle(alive(bpm=70.0, beat_origin=after["beat"] + 9, endpoint=None))
        self.assertAlmostEqual(peer.sample()["bpm"], 70.0, places=2)

    def test_the_older_of_two_sessions_stays(self):
        peer, _ = self.peer(addresses=[])
        self.assertTrue(peer.set_tempo(100))
        own, here = peer.joined, peer.offset(peer.joined)
        self.assertEqual(own, peer.node)
        peer.handle(alive(node=b"NODE0002", session=b"YOUNGER1", bpm=80.0, endpoint=None))
        peer.offsets[b"YOUNGER1"] = [here - 2_000_000]
        self.assertEqual((peer.sample()["bpm"], peer.joined), (100.0, own))
        peer.handle(alive(node=b"NODE0003", session=b"OLDER001", bpm=125.0, endpoint=None))
        peer.offsets[b"OLDER001"] = [here + 2_000_000]
        self.assertEqual((peer.sample()["bpm"], peer.joined), (125.0, b"OLDER001"))

    def test_two_peers_on_the_network(self):
        port = free_udp_port()
        (one, _), (two, heard) = self.peer(port), self.peer(port)
        self.assertTrue(one.set_tempo(128))
        end = time.time() + 3
        while not heard and time.time() < end:
            time.sleep(0.02)
        if not two.peers:
            self.skipTest("this computer passes on no multicast")
        self.assertEqual((heard[-1]["bpm"], heard[-1]["peers"]), (128.0, 1))
        self.assertTrue(two.set_tempo(99))
        while one.sample()["bpm"] != 99.0 and time.time() < end + 2:
            time.sleep(0.02)
        self.assertEqual(one.sample()["bpm"], 99.0)
        self.assertAlmostEqual(one.sample()["beat"], two.sample()["beat"], delta=0.05)
        two.stop()
        while one.sample()["peers"] and time.time() < end + 4:
            time.sleep(0.02)
        self.assertEqual(one.sample()["peers"], 0)


try:
    import link as linkpython  # type: ignore
except Exception:
    linkpython = None


@unittest.skipUnless(linkpython is not None and hasattr(linkpython, "Link"), "LinkPython is not installed")
class RealLinkPeerTests(unittest.TestCase):
    def test_follows_a_real_link_peer(self):
        peer = linkpython.Link(123.0)
        peer.enabled = True
        got = []
        listener = tempo_sync.LinkListener(got.append, rate=0.02)
        self.assertTrue(listener.start(), listener.error)
        try:
            deadline = time.time() + 6
            while not got and time.time() < deadline:
                time.sleep(0.05)
            self.assertTrue(got, listener.error or "no report from the built-in follower")
            time.sleep(0.3)
            report = got[-1]
            state = peer.captureSessionState()
            # Both clocks are monotonic; compare phase at the report time.
            elapsed = time.monotonic() - report["at"]
            theirs = state.beatAtTime(peer.clock().micros(), 4)
            ours = report["beat"] + elapsed * report["bpm"] / 60
            self.assertAlmostEqual(report["bpm"], 123.0, places=1)
            self.assertLess(abs(((ours - theirs) + 2) % 4 - 2), 0.05)
        finally:
            listener.stop()
            peer.enabled = False

    def test_changes_the_tempo_of_a_real_link_peer(self):
        peer = linkpython.Link(123.0)
        peer.enabled = True
        ours = tempo_sync.LinkPeer(lambda _report: None)
        self.assertTrue(ours.start(), ours.error)
        try:
            deadline = time.time() + 6
            # Before the other is found this would begin a session of its own.
            while not ours.session()[0] and time.time() < deadline:
                time.sleep(0.05)
            while not ours.set_tempo(141) and time.time() < deadline:
                time.sleep(0.05)
            while round(peer.captureSessionState().tempo()) != 141 and time.time() < deadline:
                time.sleep(0.05)
            state = peer.captureSessionState()
            self.assertAlmostEqual(state.tempo(), 141, places=2)
            self.assertLess(abs((ours.sample()["beat"] - state.beatAtTime(peer.clock().micros(), 4) + 2) % 4 - 2), 0.05)
        finally:
            ours.stop()
            peer.enabled = False


if __name__ == "__main__":
    unittest.main()
