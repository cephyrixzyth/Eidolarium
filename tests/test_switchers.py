"""Orders to switchers, recorders and media servers, against stand-ins on this computer."""

import socket
import struct
import threading
import unittest

import switchers
from switchers import Order, atem_command, casparcg_command, control, hyperdeck_command, vmix_command


class FakeAtem(threading.Thread):
    """Answers the hello, sends a first report in two packets, and confirms what comes."""

    def __init__(self, deaf=0):
        super().__init__(daemon=True)
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.bind(("127.0.0.1", 0))
        self.port = self.sock.getsockname()[1]
        self.deaf = deaf  # how many orders go unheard
        self.commands, self.acks, self.hellos, self.repeats = [], [], 0, 0

    def run(self):
        while True:
            try:
                packet, who = self.sock.recvfrom(2048)
            except OSError:
                return
            head, session, ack, _, _, number = struct.unpack(">HHHHHH", packet[:12])
            flags = head >> 11
            assert head & 0x7FF == len(packet)
            if flags & 2:
                self.hellos += 1
                self.sock.sendto(struct.pack(">HHHHHH", 0x1014, session, 0, 0, 0, 0) + bytes((2, 0, 0, 0, 0, 0, 0, 0)), who)
                name = struct.pack(">H20s4sxxxxxxxxxx", 4, b"Stage camera", b"CAM4")
                self.report(who, 1, b"InPr", name)
                self.report(who, 2, b"InCm", b"\0\0\0\0")
            elif flags & 16 and not flags & 1:
                self.acks.append(ack)
            elif flags & 1:
                assert session == 0x8001
                if self.deaf:
                    self.deaf -= 1
                    continue
                self.repeats += flags >> 2 & 1
                size, order = struct.unpack(">Hxx4s", packet[12:20])
                assert size == len(packet) - 12
                self.commands.append((order.decode(), packet[20:]))
                self.sock.sendto(struct.pack(">HHHHHH", 0x800C, 0x8001, number, 0, 0, 0), who)

    def report(self, who, number, name, data):
        body = struct.pack(">Hxx4s", len(data) + 8, name) + data
        self.sock.sendto(struct.pack(">HHHHHH", 0x0800 | len(body) + 12, 0x8001, 0, 0, 0, number) + body, who)


class FakeLines(threading.Thread):
    """A device that greets, then gives one answer to each line."""

    def __init__(self, greeting, answer):
        super().__init__(daemon=True)
        self.server = socket.create_server(("127.0.0.1", 0))
        self.port = self.server.getsockname()[1]
        self.greeting, self.answer, self.lines = greeting, answer, []

    def run(self):
        while True:
            try:
                sock, _ = self.server.accept()
            except OSError:
                return
            with sock:
                sock.sendall(self.greeting)
                self.lines.append(sock.makefile("rb").readline())
                sock.sendall(self.answer)


class Commands(unittest.TestCase):
    def test_atem_commands_are_the_bytes_of_the_protocol(self):
        for text, name, data in (
            ("program 2", "CPgI", "00000002"), ("preview Camera 3 me 2", "CPvI", "01000007"), ("cut", "DCut", "00000000"), ("AUTO me 2", "DAut", "01000000"),
            ("black", "FtbA", "00000000"), ("key 2 on", "CKOn", "00010100"), ("dsk 1 off", "CDsL", "00000000"), ("dsk 2 auto", "DDsA", "00010000"),
            ("aux 2 bars", "CAuS", "010103e8"), ("macro 5", "MAct", "00040000"), ("macro stop", "MAct", "ffff0100"), ("rate 25", "CTMx", "00190000"),
            ("still 4 player 2", "MPSS", "0301010300000000"), ("record start", "RcTM", "01000000"), ("stream stop", "StrR", "00000000"),
        ):
            with self.subTest(text):
                self.assertEqual(atem_command(text, {"camera 3": 7}), (name, bytes.fromhex(data)))
        for text in ("program", "program Nowhere", "key 9 on", "dsk 1", "explode", "macro", "cut 3"):
            with self.subTest(text), self.assertRaises(Order):
                atem_command(text)

    def test_vmix_words_and_functions(self):
        for text, line in (
            ("program Camera 1", "CutDirect Input=Camera%201"), ("fade", "Fade Duration=1000"), ("overlay 1 4", "OverlayInput1In Input=4"), ("overlay 2 off", "OverlayInput2Out"),
            ("text 3 / Headline.Text: Tom & Ann: live", "SetText Input=3&SelectedName=Headline.Text&Value=Tom%20%26%20Ann%3A%20live"),
            ("SetText Input=3&Value=Hello world", "SetText Input=3&Value=Hello+world"), ("record stop", "StopRecording"), ("StartCountdown Input=2", "StartCountdown Input=2"),
        ):
            with self.subTest(text):
                self.assertEqual(vmix_command(text), line)
        self.assertRaises(Order, vmix_command, "make it nice")

    def test_hyperdeck_and_casparcg(self):
        for text, line in (("loop", "play: loop: true"), ("record Show 1", "record: name: Show 1"), ("clip 3", "goto: clip id: 3"), ("speed -50", "play: speed: -50"),
                           ("play: single clip: true", "play: single clip: true")):
            with self.subTest(text):
                self.assertEqual(hyperdeck_command(text), line)
        self.assertRaises(Order, hyperdeck_command, "fly")
        self.assertEqual(casparcg_command(' play 1-10 "A B"'), 'play 1-10 "A B"')
        self.assertRaises(Order, casparcg_command, "KILL")


class Devices(unittest.TestCase):
    def test_an_atem_takes_orders_over_one_connection(self):
        fake = FakeAtem()
        fake.start()
        self.addCleanup(fake.sock.close)
        atem = switchers.Atem("127.0.0.1", fake.port)
        self.addCleanup(atem.close)
        self.assertEqual(atem.order("program stage camera"), {"ok": True, "message": "Done."})
        self.assertEqual(atem.order("cut"), {"ok": True, "message": "Done."})
        self.assertEqual(fake.commands, [("CPgI", b"\0\0\0\x04"), ("DCut", bytes(4))])
        self.assertEqual(fake.hellos, 1)
        self.assertIn(2, fake.acks)
        self.assertRaises(Order, atem.order, "program nowhere")

    def test_a_lost_order_is_sent_again(self):
        fake = FakeAtem(deaf=1)
        fake.start()
        self.addCleanup(fake.sock.close)
        atem = switchers.Atem("127.0.0.1", fake.port)
        self.addCleanup(atem.close)
        self.assertTrue(atem.order("auto")["ok"])
        self.assertEqual((fake.commands, fake.repeats), ([("DAut", bytes(4))], 1))

    def test_no_switcher(self):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as quiet:
            quiet.bind(("127.0.0.1", 0))
            self.assertIn("No ATEM switcher answers", control("atem", "127.0.0.1", quiet.getsockname()[1], "cut", 0.3)["message"])
        self.assertIn("An ATEM knows", control("atem", "127.0.0.1", 9, "explode")["message"])

    def test_devices_that_take_lines(self):
        for kind, greeting, answer, text, line, result in (
            ("vmix", b"VERSION OK 27.0.0.49\r\n", b"FUNCTION OK Cut\r\n", "cut", b"FUNCTION Cut\r\n", {"ok": True, "message": "Done."}),
            ("vmix", b"", b"FUNCTION ER No such input\r\n", "play 99", b"FUNCTION Play Input=99\r\n", {"ok": False, "message": "vMix answered: ER No such input"}),
            ("hyperdeck", b"500 connection info:\r\nprotocol version: 1.11\r\n\r\n", b"508 transport info:\r\n\r\n200 ok\r\n", "play", b"play\r\n", {"ok": True, "message": "Done."}),
            ("hyperdeck", b"500 connection info:\r\n\r\n", b"111 remote control disabled\r\n", "stop", b"stop\r\n", {"ok": False, "message": "HyperDeck answered: remote control disabled"}),
            ("casparcg", b"", b"404 PLAY ERROR\r\n", "PLAY 1-1 X", b"PLAY 1-1 X\r\n", {"ok": False, "message": "CasparCG server answered: PLAY ERROR"}),
            ("casparcg", b"", b"202 STOP OK\r\n", "STOP 1-1", b"STOP 1-1\r\n", {"ok": True, "message": "Done."}),
        ):
            with self.subTest(kind=kind, text=text):
                fake = FakeLines(greeting, answer)
                fake.start()
                self.addCleanup(fake.server.close)
                self.assertEqual(control(kind, "127.0.0.1", fake.port, text), result)
                self.assertEqual(fake.lines, [line])

    def test_an_order_is_one_line(self):
        self.assertFalse(control("vmix", "127.0.0.1", 1, "cut\r\nFUNCTION Quit")["ok"])
        self.assertFalse(control("other", "127.0.0.1", 1, "cut")["ok"])


if __name__ == "__main__":
    unittest.main()
