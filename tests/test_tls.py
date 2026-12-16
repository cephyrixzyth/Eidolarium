"""Built-in HTTPS: the self-signed certificates verify, and the launcher serves them."""
import http.client
import pathlib
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import tls_cert  # noqa: E402


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class SelfSignedTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = pathlib.Path(self.tmp.name) / "tls"

    def tearDown(self):
        self.tmp.cleanup()

    def client(self, ca):
        context = ssl.create_default_context(cafile=str(ca))
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        return context

    def test_certificate_verifies_against_its_ca(self):
        cert, key, ca = tls_cert.ensure_self_signed(self.folder, ["show.example", "10.1.2.3"], log=lambda m: None)
        server = tls_cert.server_context(cert, key)
        for name in ("show.example", "10.1.2.3", "localhost", "127.0.0.1"):
            with self.subTest(name=name):
                # Client and server talk through memory buffers: (incoming, outgoing) each.
                c_bio, s_bio = (ssl.MemoryBIO(), ssl.MemoryBIO()), (ssl.MemoryBIO(), ssl.MemoryBIO())
                client = self.client(ca).wrap_bio(*c_bio, server_hostname=name)
                srv = server.wrap_bio(*s_bio, server_side=True)
                for _ in range(10):
                    for side, mine, theirs in ((client, c_bio, s_bio), (srv, s_bio, c_bio)):
                        try:
                            side.do_handshake()
                        except ssl.SSLWantReadError:
                            pass
                        data = mine[1].read()
                        if data:
                            theirs[0].write(data)
                self.assertIsNotNone(client.version())
                self.assertIn(("DNS", "show.example"), client.getpeercert()["subjectAltName"])

    def test_ca_is_kept_and_server_cert_follows_names(self):
        quiet = lambda m: None  # noqa: E731
        _, _, ca = tls_cert.ensure_self_signed(self.folder, ["a.example"], log=quiet)
        ca_before = ca.read_bytes()
        cert = self.folder / tls_cert.CERT_FILE
        first = cert.read_bytes()
        tls_cert.ensure_self_signed(self.folder, ["a.example"], log=quiet)
        self.assertEqual(cert.read_bytes(), first)
        tls_cert.ensure_self_signed(self.folder, ["b.example"], log=quiet)
        self.assertNotEqual(cert.read_bytes(), first)
        self.assertEqual(ca.read_bytes(), ca_before)
        if sys.platform != "win32":
            self.assertEqual((self.folder / tls_cert.CA_KEY_FILE).stat().st_mode & 0o077, 0)
            self.assertEqual((self.folder / tls_cert.KEY_FILE).stat().st_mode & 0o077, 0)


class LauncherTest(unittest.TestCase):
    def test_launcher_serves_https_and_redirects_http(self):
        with tempfile.TemporaryDirectory() as tmp:
            port = free_port()
            proc = subprocess.Popen(
                [sys.executable, "-B", "launch.py", "--web-only", "--no-browser", "--port", str(port),
                 "--tls", "self-signed", "--tls-dir", tmp],
                cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            try:
                deadline = time.time() + 60
                while time.time() < deadline:
                    line = proc.stdout.readline()
                    if not line or "ready at https://" in line:
                        break
                self.assertIn("ready at https://", line)
                context = ssl.create_default_context(cafile=str(pathlib.Path(tmp) / tls_cert.CA_FILE))
                for path, status in (("/", 200), ("/app.js", 200), ("/launch.py", 404), ("/" + tls_cert.CA_FILE, 200)):
                    conn = http.client.HTTPSConnection("localhost", port, timeout=5, context=context)
                    conn.request("GET", path)
                    response = conn.getresponse()
                    response.read()
                    conn.close()
                    self.assertEqual(response.status, status, path)
                # A slow client that never sends a TLS hello must not block others.
                with socket.create_connection(("127.0.0.1", port)):
                    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
                    conn.request("GET", "/index.html?x=1", headers={"Host": "studio.example:%d" % port})
                    response = conn.getresponse()
                    conn.close()
                self.assertEqual(response.status, 301)
                self.assertEqual(response.getheader("Location"), "https://studio.example:%d/index.html?x=1" % port)
            finally:
                proc.terminate()
                proc.wait(10)
                proc.stdout.close()


if __name__ == "__main__":
    unittest.main()
