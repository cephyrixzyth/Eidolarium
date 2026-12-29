"""Hands and eyes from other programs. Run with  python3 -m unittest tests/test_near_sensors.py"""
import base64
import hashlib
import json
import pathlib
import socket
import sys
import threading
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import near_sensors  # noqa: E402

HAND = {"type": "left", "palmPosition": [100, 265, -75], "palmNormal": [0, -1, 0], "grabStrength": 0.25, "pinchStrength": 1}


def serve(talk):
    """A program on this computer: talk(connection) for each one that comes."""
    server = socket.create_server(("127.0.0.1", 0))

    def run():
        while True:
            try:
                conn, _ = server.accept()
            except OSError:
                return
            with conn:
                try:
                    talk(conn)
                except OSError:
                    pass
    threading.Thread(target=run, daemon=True).start()
    return server


def wait_for(check, seconds=5):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if check():
            return True
        time.sleep(0.02)
    return False


class ReadTest(unittest.TestCase):
    def test_hands(self):
        got = near_sensors.read_hands({"hands": [HAND]})
        self.assertEqual(got, {"Left hand: there": 1.0, "Left hand: across": 0.75, "Left hand: height": 0.5, "Left hand: near": 0.75,
                               "Left hand: fist": 0.25, "Left hand: pinch": 1.0, "Left hand: turned": 0.5})
        self.assertEqual(near_sensors.read_hands({"hands": []}, {"Left hand"}), {"Left hand: there": 0.0})
        self.assertIsNone(near_sensors.read_hands({"version": 6}))
        self.assertEqual(near_sensors.read_hands({"hands": [{"palmPosition": [None, 1, 2]}, 5]}), {})

    def test_eyes(self):
        self.assertEqual(near_sensors.read_eyes('<REC BPOGX="0.25" BPOGY="0.10" BPOGV="1" />\r\n'), {"Eyes: there": 1.0, "Eyes: across": 0.25, "Eyes: height": 0.9})
        self.assertEqual(near_sensors.read_eyes('<REC BPOGX="0.25" BPOGY="0.10" BPOGV="0" />'), {"Eyes: there": 0.0})
        self.assertIsNone(near_sensors.read_eyes('<ACK ID="ENABLE_SEND_DATA" STATE="1" />'))
        self.assertIsNone(near_sensors.read_eyes('<REC BPOGX="x" BPOGY="0.10" BPOGV="1" />'))


class LinkTest(unittest.TestCase):
    def setUp(self):
        self.retry, near_sensors.RETRY = near_sensors.RETRY, 0.05

    def tearDown(self):
        near_sensors.RETRY = self.retry

    def test_hands_over_a_websocket(self):
        asked = []

        def talk(conn):
            head = b""
            while b"\r\n\r\n" not in head:
                head += conn.recv(4096)
            asked.append(head.split(b"\r\n")[0])
            key = [x for x in head.split(b"\r\n") if x.lower().startswith(b"sec-websocket-key")][0].split(b": ")[1]
            accept = base64.b64encode(hashlib.sha1(key + b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest())
            conn.sendall(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + b"\r\n\r\n")
            for frame in ({"version": 6}, {"hands": [HAND]}, {"hands": []}):
                body = json.dumps(frame).encode()
                conn.sendall(bytes([0x81]) + (bytes([len(body)]) if len(body) < 126 else bytes([126]) + len(body).to_bytes(2, "big")) + body)
                time.sleep(0.1)
            conn.recv(4096)
            time.sleep(5)

        server = serve(talk)
        near = near_sensors.NearSensors(hands_port=server.getsockname()[1])
        try:
            near.configure({"hands": True})
            self.assertTrue(near.active)
            self.assertTrue(wait_for(lambda: near.event().get("Left hand: across") == 0.75))
            self.assertEqual(near.info()["hands"], "ready")
            self.assertTrue(wait_for(lambda: near.event().get("Left hand: there") == 0.0), "the hand left")
            self.assertEqual(near.event()["Left hand: across"], 0.75, "and its place stays")
            self.assertEqual(asked[0], b"GET /v6.json HTTP/1.1")
            near.configure({"hands": False})
            self.assertEqual(near.event(), {})
            self.assertFalse(near.active)
        finally:
            near.close()
            server.close()

    def test_eyes_come_back_after_their_program_restarts(self):
        orders, rounds = [], []

        def talk(conn):
            rounds.append(1)
            orders.append(conn.recv(4096))
            conn.sendall(b'<ACK ID="ENABLE_SEND_DATA" STATE="1" />\r\n<REC BPOGX="0.%d" BPOGY="0.5" BPOGV="1" />\r\n' % len(rounds))
            time.sleep(0.2 if len(rounds) == 1 else 5)

        server = serve(talk)
        near = near_sensors.NearSensors(eyes_port=server.getsockname()[1])
        try:
            near.configure({"eyes": True})
            self.assertTrue(wait_for(lambda: near.event().get("Eyes: across") == 0.1))
            self.assertTrue(wait_for(lambda: near.event().get("Eyes: across") == 0.2), "found again")
            self.assertIn(b'<SET ID="ENABLE_SEND_POG_BEST" STATE="1" />\r\n', orders[0])
        finally:
            near.close()
            server.close()

    def test_nothing_there(self):
        near = near_sensors.NearSensors(hands_port=1, eyes_port=1)
        near.configure({"hands": True, "eyes": True})
        time.sleep(0.2)
        self.assertEqual(near.info(), {"hands": "waiting", "eyes": "waiting"})
        self.assertEqual(near.event(), {})
        near.close()


if __name__ == "__main__":
    unittest.main()
