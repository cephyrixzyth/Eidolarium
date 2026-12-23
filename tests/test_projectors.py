import hashlib
import json
import pathlib
import socket
import sys
import threading
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import projectors


class FakeProjector:
    """Accepts connections one after the other; talk(sock) plays the projector."""

    def __init__(self, test, talk):
        self.server = socket.create_server(("127.0.0.1", 0))
        self.port = self.server.getsockname()[1]
        test.addCleanup(self.server.close)

        def run():
            while True:
                try:
                    sock, _ = self.server.accept()
                except OSError:
                    return
                with sock:
                    try:
                        talk(sock)
                    except OSError:
                        pass
        threading.Thread(target=run, daemon=True).start()


def read(sock, end):
    data = b""
    while not data.endswith(end):
        part = sock.recv(1)
        if not part:
            break
        data += part
    return data


class ProjectorTests(unittest.TestCase):
    def ask(self, kind, fake, command, value=None, password=""):
        return projectors.control(kind, "127.0.0.1", command, password, fake.port, value)

    def test_epson(self):
        got = []

        def talk(sock):
            hello = sock.recv(100)
            if hello[15] != 1 or hello[18:22] != b"pass":
                return sock.sendall(b"ESC/VP.net\x10\x03\0\0\x43\0")
            sock.sendall(b"ESC/VP.net\x10\x03\0\0\x20\0")
            text = read(sock, b"\r")
            got.append(text)
            sock.sendall({b"PWR?\r": b"PWR=02\r:", b"MUTE ON\r": b"ERR\r:"}.get(text, b":"))
        fake = FakeProjector(self, talk)
        self.assertEqual(self.ask("epson", fake, "power")["message"], "The password is wrong.")
        self.assertEqual(self.ask("epson", fake, "power", password="pass"), {"ok": True, "reply": "3", "message": "Warming up"})
        self.assertIn("Is it on?", self.ask("epson", fake, "shutterClose", password="pass")["message"])
        self.assertTrue(self.ask("epson", fake, "light", 50, "pass")["ok"])
        self.assertTrue(self.ask("epson", fake, "setInput", "A0", "pass")["ok"])
        self.assertEqual(got[-2:], [b"LUMLEVEL 128\r", b"SOURCE A0\r"])
        self.assertFalse(self.ask("epson", fake, "setInput", "30\rPWR OFF", "pass")["ok"])

    def test_panasonic(self):
        def talk(sock):
            sock.sendall(b"NTCONTROL 1 1a2b3c4d\r")
            text = read(sock, b"\r").decode()
            if text[:32] != hashlib.md5(b"admin1:secret:1a2b3c4d").hexdigest():
                return sock.sendall(b"ERRA\r")
            sock.sendall({"00Q$S\r": b"002\r", "00OSH:1\r": b"00OSH:1\r"}.get(text[32:], b"00ER401\r"))
        fake = FakeProjector(self, talk)
        self.assertEqual(self.ask("panasonic", fake, "power", password="secret")["reply"], "1")
        self.assertTrue(self.ask("panasonic", fake, "shutterClose", password="admin1:secret")["ok"])
        self.assertIn("password", self.ask("panasonic", fake, "power", password="other")["message"])
        self.assertIn("Is it on?", self.ask("panasonic", fake, "powerOn", password="secret")["message"])
        self.assertEqual(self.ask("panasonic", fake, "light", 10)["message"], projectors.UNSUPPORTED)

    def test_sony(self):
        got = []

        def talk(sock):
            sock.sendall(b"a1b2c3d4\r\n")
            if read(sock, b"\n").decode().strip() != hashlib.sha256(b"a1b2c3d4Projector").hexdigest():
                return sock.sendall(b"err_auth\r\n")
            sock.sendall(b"ok\r\n")
            text = read(sock, b"\n").decode().strip()
            got.append(text)
            sock.sendall({"power_status ?": b'"cooling1"\r\n', "error ?": b'["no_err"]\r\n', 'blank "on"': b"err_inactive\r\n"}.get(text, b"ok\r\n"))
        fake = FakeProjector(self, talk)
        self.assertEqual(self.ask("sony", fake, "power", password="Projector")["message"], "Cooling down")
        self.assertEqual(self.ask("sony", fake, "errors", password="Projector")["message"], "No errors")
        self.assertIn("Is it on?", self.ask("sony", fake, "shutterClose", password="Projector")["message"])
        self.assertTrue(self.ask("sony", fake, "setInput", "hdmi1", "Projector")["ok"])
        self.assertEqual(got[-1], 'input "hdmi1"')
        self.assertIn("password", self.ask("sony", fake, "power")["message"])

    def test_nec(self):
        got = []

        def reply(sock, *data):
            sock.sendall(bytes(data) + bytes((sum(data) & 255,)))

        def talk(sock):
            head = sock.recv(5, socket.MSG_WAITALL)
            text = head + sock.recv(head[4] + 1, socket.MSG_WAITALL)
            got.append(text)
            if sum(text[:-1]) & 255 != text[-1]:
                return
            if text[1] == 0xBF:
                reply(sock, 0x20, 0xBF, 1, 0x60, 3, 2, 4, 0)
            elif text[1] == 0x03:
                reply(sock, 0x22, 3, 1, 0x60, 1, 0 if text[6] == 0x1A else 0xFF)
            elif text[1] == 0x16:
                reply(sock, 0xA2, 0x16, 1, 0x60, 2, 2, 0x0D)
            else:
                reply(sock, 0x22, text[1], 1, 0x60, 0)
        fake = FakeProjector(self, talk)
        self.assertEqual(self.ask("nec", fake, "power")["message"], "On")
        self.assertTrue(self.ask("nec", fake, "powerOn")["ok"])
        self.assertEqual(got[-1], bytes.fromhex("020000000002"))
        self.assertTrue(self.ask("nec", fake, "setInput", "1A")["ok"])
        self.assertFalse(self.ask("nec", fake, "setInput", "06")["ok"])
        self.assertFalse(self.ask("nec", fake, "shutterClose")["ok"])

    def test_christie(self):
        got = []

        def talk(sock):
            text = read(sock, b")").decode()
            got.append(text)
            sock.sendall({"(PWR?)": b'(PWR!011 "Warm")', "(#SHU1)": b"(#SHU1)"}.get(text, b'(65535 00000 ERR00005 "Too Few")'))
        fake = FakeProjector(self, talk)
        self.assertEqual(self.ask("christie", fake, "power")["message"], "Warming up")
        self.assertTrue(self.ask("christie", fake, "shutterClose")["ok"])
        self.assertFalse(self.ask("christie", fake, "light", 60)["ok"])
        self.assertEqual(got[-1], "(#LPP60)")

    def test_barco(self):
        got = []

        def talk(sock):
            while True:
                data = sock.recv(4096)
                if not data:
                    return
                asked = json.loads(data)
                got.append(asked)
                if asked["method"] == "authenticate" and asked["params"]["code"] != 1234:
                    answer = {"error": {"code": -1, "message": "Wrong code."}}
                else:
                    answer = {"result": "conditioning" if asked["method"] == "property.get" else True}
                # News about something else, then the answer in two pieces.
                text = json.dumps({"jsonrpc": "2.0", "method": "property.changed"}) + json.dumps(dict(answer, id=asked["id"]))
                sock.sendall(text[:-9].encode())
                sock.sendall(text[-9:].encode())
        fake = FakeProjector(self, talk)
        self.assertEqual(self.ask("barco", fake, "power", password="1234")["message"], "Warming up")
        self.assertTrue(self.ask("barco", fake, "shutterClose")["ok"])
        self.assertEqual(got[-1]["params"], {"property": "optics.shutter.target", "value": "Closed"})
        self.assertIn("Wrong code", self.ask("barco", fake, "powerOn", password="99")["message"])

    def test_silent_and_foreign_devices(self):
        fake = FakeProjector(self, lambda sock: sock.sendall(b"SSH-2.0-other\r\n"))
        for kind in projectors.KINDS:
            with self.subTest(kind=kind):
                self.assertFalse(projectors.control(kind, "127.0.0.1", "power", "", fake.port, timeout=0.5)["ok"])
        self.assertFalse(projectors.control("other", "127.0.0.1", "power")["ok"])

    def test_any_device(self):
        got = []

        def talk(sock):
            got.append(sock.recv(100))
            sock.sendall(b"\x02OK\r")
        fake = FakeProjector(self, talk)
        self.assertEqual(projectors.send_raw("127.0.0.1", fake.port, "IN\\x31\\\\\\r"), {"ok": True, "message": "Sent. It answered: OK"})
        self.assertEqual(got, [b"IN1\\\r"])
        self.assertFalse(projectors.send_raw("127.0.0.1", fake.port, "bad \\q")["ok"])
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.bind(("127.0.0.1", 0))
            s.settimeout(2)
            self.assertTrue(projectors.send_raw("127.0.0.1", s.getsockname()[1], "go", "udp")["ok"])
            self.assertEqual(s.recv(10), b"go")


if __name__ == "__main__":
    unittest.main()
