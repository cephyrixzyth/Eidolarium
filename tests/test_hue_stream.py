import pathlib
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import dtls_psk
import hue_stream

AREA = "01234567-89ab-cdef-0123-456789abcdef"
KEY = "00112233445566778899aabbccddeeff"


def openssl_with_dtls():
    exe = shutil.which("openssl")
    if not exe:
        return None
    text = subprocess.run([exe, "s_server", "-help"], capture_output=True, text=True)
    return exe if "-dtls1_2" in text.stdout + text.stderr else None


class GcmTests(unittest.TestCase):
    def test_a_published_vector(self):
        # Test case 4 of the GCM specification.
        cipher = dtls_psk.AesGcm(bytes.fromhex("feffe9928665731c6d6a8f9467308308"))
        nonce, extra = bytes.fromhex("cafebabefacedbaddecaf888"), bytes.fromhex("feedfacedeadbeeffeedfacedeadbeefabaddad2")
        text = bytes.fromhex("d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39")
        sealed = cipher.seal(nonce, text, extra)
        self.assertEqual(sealed[-16:].hex(), "5bc94fbc3221a5db94fae95ae7121a47")
        self.assertEqual(cipher.open(nonce, sealed, extra), text)
        self.assertIsNone(cipher.open(nonce, sealed[:-1] + b"\0", extra))


class PacketTests(unittest.TestCase):
    def test_a_message_holds_every_channel(self):
        packet = hue_stream.stream_packet(AREA, 258, [(0, (255, 0, 128)), (7, (0, 1, 0))])
        self.assertEqual(packet[:16], b"HueStream\x02\x00\x02\0\0\0\0")
        self.assertEqual(packet[16:52], AREA.encode())
        self.assertEqual(packet[52:], struct.pack(">BHHHBHHH", 0, 65535, 0, 32896, 7, 0, 257, 0))

    def test_areas_from_the_bridge(self):
        found = hue_stream.read_areas({"data": [
            {"id": AREA, "metadata": {"name": "Stage"}, "channels": [{"channel_id": 3, "position": {"x": -1, "y": 0.5, "z": 4}}]},
            {"id": "../lights", "channels": [{"channel_id": 0}]}, {"id": AREA, "channels": []}]})
        self.assertEqual(found, [{"id": AREA, "name": "Stage", "channels": [{"id": 3, "x": -1.0, "y": 0.5, "z": 1.0}]}])


@unittest.skipUnless(openssl_with_dtls(), "needs openssl with DTLS")
class StreamTests(unittest.TestCase):
    """The stream port of a Hue Bridge, played by OpenSSL."""

    def serve(self, *options):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        out = tempfile.TemporaryFile()
        server = subprocess.Popen([openssl_with_dtls(), "s_server", "-4", "-dtls1_2", "-accept", str(port), "-psk", KEY, "-psk_identity", "app-id", "-nocert",
                                   "-cipher", "PSK-AES128-GCM-SHA256", "-quiet", *options], stdin=subprocess.PIPE, stdout=out, stderr=subprocess.DEVNULL)

        def type_on():
            # On Windows s_server answers nothing while its input is a silent pipe.
            try:
                while server.poll() is None:
                    server.stdin.write(b"\n")
                    server.stdin.flush()
                    time.sleep(0.01)  # It reads once for each line typed
            except (OSError, ValueError):
                pass
        typing = threading.Thread(target=type_on, daemon=True) if sys.platform == "win32" else None
        if typing:
            typing.start()

        def stop():
            server.kill()
            server.wait()
            if typing:
                typing.join()
            try:
                server.stdin.close()
            except OSError:  # Windows, with a line still on its way
                pass
            out.close()
        self.addCleanup(stop)
        time.sleep(0.4)

        def text():
            out.seek(0)
            return out.read()
        return port, text

    def wait(self, check):
        for _ in range(300):
            if check():
                return True
            time.sleep(0.02)
        return False

    def test_handshakes_whole_in_pieces_and_with_a_cookie(self):
        for options in ([], ["-mtu", "300"], ["-listen"]):
            with self.subTest(options=options):
                port, text = self.serve(*options)
                link = dtls_psk.DtlsClient("127.0.0.1", port, b"app-id", bytes.fromhex(KEY))
                link.send(b"one\n")
                link.send(b"two\n")
                link.check()
                self.assertTrue(self.wait(lambda: b"two\n" in text()))
                link.close()

    def test_a_wrong_key_is_an_error(self):
        port, _ = self.serve()
        with self.assertRaises(OSError):
            dtls_psk.DtlsClient("127.0.0.1", port, b"app-id", bytes(16), timeout=1.5)

    def test_colours_reach_the_area_and_silence_hands_the_lights_back(self):
        port, text = self.serve()
        calls = []

        def request(host, method, path, key, body=None):
            calls.append((method, path, body))
            if path == "/auth/v1":
                return {}, {"hue-application-id": "app-id"}
            return {"data": [{"id": AREA, "channels": [{"channel_id": 4}, {"channel_id": 9}]}]}, {}

        stream = hue_stream.HueStream(request, lambda host, _, identity, key: dtls_psk.DtlsClient(host, port, identity, key))
        self.addCleanup(stream.close)
        self.assertIn("Pair", stream.send("127.0.0.1", "key", "", AREA, []))
        self.assertIn("Choose", stream.send("127.0.0.1", "key", KEY, "", []))
        wanted = AREA.encode() + struct.pack(">BHHHBHHH", 4, 257, 514, 771, 9, 0, 0, 0)

        def heard():
            self.assertEqual(stream.send("127.0.0.1", "key", KEY, AREA, [(0, b"\1\2\3")]), "")
            return wanted in text()
        self.assertTrue(self.wait(heard))
        path = "/clip/v2/resource/entertainment_configuration/" + AREA
        self.assertIn(("PUT", path, {"action": "start"}), calls)
        self.assertTrue(self.wait(lambda: ("PUT", path, {"action": "stop"}) in calls))
        self.assertGreater(text().count(b"HueStream"), 50, "the stream goes on between new colours")


if __name__ == "__main__":
    unittest.main()
