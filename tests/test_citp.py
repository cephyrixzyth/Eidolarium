import base64
import socket
import struct
import sys
import time
import threading
import unittest
from unittest import mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import citp  # noqa: E402

LIBRARIES = [{"name": "Cues", "dmx": "ArtNet/0/0/8", "items": [{"n": 1, "name": "Intro"}, {"n": 2, "name": "Drop é"}]}, {"name": "Clips 1", "dmx": "", "items": [{"n": 3, "name": "Fog"}]}]
JPEG = b"\xff\xd8\xff\xe0\0\x04ab\xff\xc0\0\x11\x08\0\x90\x01\0\x03" + bytes(20)


def ask(question):
    if question["kind"] == "library":
        return {"libraries": LIBRARIES}
    data = bytes((1, 2, 3)) * 8 if question["format"] == "RGB8" else b"jpeg"
    return {"width": 4, "height": 2, "data": base64.b64encode(data).decode()}


class Desk:
    """The side of the lighting desk."""

    def __init__(self, unit):
        self.sock = socket.create_connection(("127.0.0.1", unit.server.getsockname()[1]), timeout=3)
        self.file = self.sock.makefile("rb")

    def send(self, kind, body=b"", version=(1, 0), index=7):
        self.sock.sendall(citp.msex(kind, body, version, index))

    def read(self, kind):
        """The body after the content type of the next message of this kind."""
        while True:
            head = self.file.read(20)
            size, layer = struct.unpack("<8xIHH4s", head)[0], head[16:]
            body = self.file.read(size - 20)
            if layer == b"MSEX" and body[2:6] == kind:
                self.version, self.index = tuple(body[:2]), struct.unpack("<H", head[6:8])[0]
                return body[6:]
            if layer == b"PINF" and body[:4] == kind:
                return body[4:]


class CitpTests(unittest.TestCase):
    def setUp(self):
        self.heard = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.heard.bind(("127.0.0.1", 0))
        self.heard.settimeout(3)
        self.unit = citp.Citp(ask, lambda: JPEG, groups=("127.0.0.1",), port=self.heard.getsockname()[1])
        self.unit.configure(True)
        self.addCleanup(self.heard.close)
        self.addCleanup(self.unit.close)

    def desk(self):
        desk = Desk(self.unit)
        self.addCleanup(desk.sock.close)
        self.addCleanup(desk.file.close)
        return desk

    def test_it_says_where_it_is(self):
        data = self.heard.recv(2000)
        self.assertEqual(struct.unpack("<I", data[8:12])[0], len(data))
        self.assertEqual(data[16:24], b"PINFPLoc")
        self.assertEqual(struct.unpack("<H", data[24:26])[0], self.unit.server.getsockname()[1])
        self.assertEqual(data[26:], b"MediaServer\0Eidolarium\0Running\0")

    def test_an_old_desk_gets_version_1_0(self):
        desk = self.desk()
        self.assertEqual(desk.read(b"PNam"), b"Eidolarium\0")
        self.assertEqual(desk.read(b"SInf"), citp.wide("Eidolarium") + b"\1\0\2ArtNet/0/0/8\0\0")
        desk.send(b"GELI", b"\1\0")
        self.assertEqual(desk.read(b"ELIn"), b"\1\2" + b"\1\1\1" + citp.wide("Cues") + b"\2" + b"\2\2\2" + citp.wide("Clips 1") + b"\1")
        self.assertEqual((desk.version, desk.index), ((1, 0), 7))
        desk.send(b"GEIn", b"\1\1\1\2")
        self.assertEqual(desk.read(b"MEIn"), b"\1\1\2\2\2" + citp.wide("Drop é") + struct.pack("<QHHIB", 0, 1280, 720, 0, 30))
        desk.send(b"GETh", b"RGB8" + struct.pack("<HHB", 64, 64, 1) + b"\1\2\0")
        self.assertEqual(desk.read(b"EThn"), b"\1\2\3RGB8" + struct.pack("<HHH", 4, 2, 24) + bytes((3, 2, 1)) * 8)

    def test_a_new_desk_gets_version_1_2(self):
        desk = self.desk()
        desk.sock.sendall(citp.packet(b"PINF", b"PNamgrandMA\0"))
        desk.send(b"CInf", b"\2" + struct.pack("<HH", 0x100, 0x102), (1, 2))
        body = desk.read(b"SInf")
        self.assertEqual(desk.version, (1, 2))
        self.assertEqual(body[:36].decode(), self.unit.uuid)
        self.assertEqual(body[36:], citp.wide("Eidolarium") + b"\1\0\0\3\0\1\1\1\2\1" + b"\1\0" + b"\2RGB8JPEG" * 2 + b"\2ArtNet/0/0/8\0\0")
        self.assertEqual(self.unit.info()["desks"], ["grandMA"])
        desk.send(b"GELI", b"\1\0\0\0\0\0\0", (1, 2))
        self.assertTrue(desk.read(b"ELIn").startswith(b"\1\2\0" + b"\1\1\0\0" + bytes(4) + b"\1\1" + citp.wide("Cues") + b"\0\0\2\0"))
        desk.send(b"GETh", b"JPEG" + struct.pack("<HHB", 64, 64, 1) + b"\1\1\2\0\0\1\0\3", (1, 2))
        self.assertEqual(desk.read(b"EThn"), b"\1\1\2\0\0\3JPEG" + struct.pack("<HHH", 4, 2, 4) + b"jpeg")
        desk.send(b"GELT", b"JPEG" + struct.pack("<HHB", 64, 64, 1) + b"\1\0\0", (1, 2))
        self.assertEqual(desk.read(b"ELTh")[:5], b"\1\1\1\0\0")
        self.unit.update({"cueIndex": 1, "clipsOn": [2]})
        time.sleep(0.3)
        desk.read(b"LSta")
        rest = struct.pack("<IIBI", 0, 0, 30, 1)
        self.assertEqual(desk.read(b"LSta"), b"\2" + b"\0\0\1\1\1\0\0\2" + citp.wide("Drop é") + rest + b"\1\0\1\1\2\0\0\3" + citp.wide("Fog") + rest)
        desk.send(b"XXXX", b"", (1, 2), 9)
        self.assertEqual((desk.read(b"Nack"), desk.index), (b"XXXX", 9))

    def test_the_program_as_a_stream(self):
        desk = self.desk()
        desk.send(b"GVSr")
        self.assertTrue(desk.read(b"VSrc").startswith(b"\1\0\1\0" + citp.wide("Program")))
        for form, want in ((b"JPEG", struct.pack("<HHH", 256, 144, len(JPEG)) + JPEG), (b"RGB8", struct.pack("<HHH", 4, 2, 24) + bytes((3, 2, 1)) * 8)):
            desk.send(b"RqSt", struct.pack("<H4sHHBB", 1, form, 320, 180, 5, 1))
            while True:
                data = self.heard.recv(65535)
                if data[16:20] == b"MSEX" and data[28:32] == form:
                    break
            self.assertEqual(data[22:28], b"StFr\1\0")
            self.assertEqual(data[32:], want)

    def test_nonsense_does_not_stop_it(self):
        desk = self.desk()
        desk.send(b"GETh", b"\1")
        desk.send(b"GEIn", b"\1\x63\0")
        self.assertEqual(desk.read(b"MEIn"), b"\x63\0")
        desk.sock.sendall(b"nonsense" * 5)
        self.assertEqual(self.desk().read(b"PNam"), b"Eidolarium\0")
        self.unit.configure(False)
        self.assertEqual(self.unit.info()["desks"], [])

    def test_off_hangs_up(self):
        desk = self.desk()
        desk.read(b"PNam")
        port = self.unit.server.getsockname()[1]
        self.unit.configure(False)
        desk.sock.settimeout(2)
        while desk.file.read(1):
            pass
        with self.assertRaises(OSError):
            socket.create_connection(("127.0.0.1", port), timeout=1).makefile("rb").read(1) or self.fail("answered")
            raise OSError("closed without a word")

    def test_a_cue_past_one_byte_and_a_desk_that_stops_reading(self):
        self.unit.update({"cueIndex": 255, "clipsOn": [300]})
        self.assertEqual(self.unit.playing(), [0, 0])
        with mock.patch.object(citp, "SEND_MS", 200):
            stuck = self.desk()
            stuck.read(b"SInf")
        peer = self.unit.peers[0]
        done = threading.Thread(target=lambda: [peer.send(bytes(1 << 20)) for _ in range(20)])
        done.start()
        done.join(5)
        self.assertFalse(done.is_alive())
        self.assertNotIn(peer, self.unit.peers)


if __name__ == "__main__":
    unittest.main()
