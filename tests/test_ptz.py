"""PTZ cameras over VISCA. Run with  python3 -m unittest tests/test_ptz.py"""
import pathlib
import socket
import sys
import threading
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import ptz  # noqa: E402


class PtzTest(unittest.TestCase):
    def test_commands(self):
        c = lambda *a: ptz.visca_command(*a).hex()
        self.assertEqual(c("recall", {"preset": 3}), "8101043f0202ff")
        self.assertEqual(c("store", {"preset": 1}), "8101043f0100ff")
        self.assertEqual(c("move", {"pan": -1, "tilt": 0.5}), "81010601180a0101ff")
        self.assertEqual(c("move", {}), "8101060101010303ff")
        self.assertEqual(c("zoom", {"speed": -1}), "8101040737ff")
        self.assertEqual(c("zoom", {"speed": 0}), "8101040700ff")
        self.assertIsNone(ptz.visca_command("recall", {"preset": 500}))
        self.assertIsNone(ptz.visca_command("explode", {}))

    def test_over_udp(self):
        camera = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.addCleanup(camera.close)
        camera.bind(("127.0.0.1", 0))
        got = []

        def answer():
            while len(got) < 4:
                try:
                    data, sender = camera.recvfrom(64)
                except OSError:
                    return
                got.append(data)
                if data[:2] == b"\x01\x00":
                    refuse = len(got) > 3
                    camera.sendto(b"\x01\x11\x00\x03" + data[4:8] + (b"\x90\x61\x41\xff" if refuse else b"\x90\x41\xff"), sender)

        threading.Thread(target=answer, daemon=True).start()
        port = camera.getsockname()[1]
        for _ in range(2):
            self.assertEqual(ptz.send("127.0.0.1", "home", {}, "udp", port), {"ok": True, "message": "Done."})
        self.assertIn("cannot do that", ptz.send("127.0.0.1", "home", {}, "udp", port)["message"])
        self.assertEqual([d[:8].hex() for d in got], ["0200000100000000", "0100000500000001", "0100000500000002", "0100000500000003"])

    def test_over_tcp(self):
        server = socket.create_server(("127.0.0.1", 0))
        self.addCleanup(server.close)

        def answer():
            conn, _ = server.accept()
            with conn:
                conn.recv(64)
                conn.sendall(b"\x90\x41\xff\x90\x51\xff")

        threading.Thread(target=answer, daemon=True).start()
        self.assertTrue(ptz.send("127.0.0.1", "recall", {"preset": 2}, "tcp", server.getsockname()[1])["ok"])
        server.close()
        self.assertFalse(ptz.send("127.0.0.1", "home", {}, "tcp", 9)["ok"])


if __name__ == "__main__":
    unittest.main()
