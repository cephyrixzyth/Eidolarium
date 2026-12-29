import pathlib
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import session_bus as sb  # noqa: E402


class SessionBusTest(unittest.TestCase):
    def test_addresses(self):
        env = {"DBUS_SESSION_BUS_ADDRESS": "tcp:host=x;unix:path=/tmp/a%20b,guid=1;unix:abstract=/tmp/c"}
        self.assertEqual(sb.bus_addresses(env), [b"/tmp/a b", b"\0/tmp/c"])
        self.assertEqual(sb.bus_addresses({"XDG_RUNTIME_DIR": "/nowhere"}), [])
        with self.assertRaisesRegex(OSError, "no desktop session"):
            sb.SessionBus([])

    def test_values_in_both_byte_orders(self):
        for order in "<>":
            data = struct.pack(order + "I", 5) + b"hello\0" + b"\1s\0" + b"\0" * 3 + struct.pack(order + "I", 2) + b"ok\0" + b"\0" + struct.pack(order + "Ih", 2, -3)
            self.assertEqual(sb.Reader(data, order).values("svan"), ["hello", "ok", [-3]])
        self.assertEqual(sb.whole_type("a{sv}as", 0), 5)

    def test_damaged_answers(self):
        r = lambda data, kind: sb.Reader(data, "<").values(kind)
        with self.assertRaises(ValueError):
            r(b"\xff\xff\xff\xff", "s")
        with self.assertRaises(ValueError):
            r(b"\xff\xff\x00\x00", "as")
        with self.assertRaises(ValueError):
            r(b"\1v\0" * 100, "v")
        with self.assertRaises(ValueError):
            r(b"\0" * 8, "z")

    def test_a_bus_that_hangs_up(self):
        with tempfile.TemporaryDirectory() as folder:
            path = folder + "/bus"
            server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            self.addCleanup(server.close)
            server.bind(path)
            server.listen()
            threading.Thread(target=lambda: server.accept()[0].close(), daemon=True).start()
            with self.assertRaises(OSError):
                sb.SessionBus([path.encode()])

    @unittest.skipUnless(shutil.which("dbus-daemon"), "needs dbus-daemon")
    def test_with_a_real_bus(self):
        daemon = subprocess.Popen(["dbus-daemon", "--session", "--nofork", "--print-address=1"], stdout=subprocess.PIPE, text=True)
        self.addCleanup(lambda: (daemon.kill(), daemon.wait(), daemon.stdout.close()))
        env = {"DBUS_SESSION_BUS_ADDRESS": daemon.stdout.readline().strip()}
        with sb.SessionBus(sb.bus_addresses(env)) as bus:
            ask = lambda member, *args: bus.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", member, *args)
            self.assertIn("org.freedesktop.DBus", ask("ListNames")[0])
            self.assertEqual(ask("NameHasOwner", "org.example.nobody"), [False])
            about = bus.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus.Properties", "GetAll", "org.freedesktop.DBus")[0]
            self.assertIsInstance(about["Features"], list)
            with self.assertRaisesRegex(OSError, "nobody"):
                bus.call("org.example.nobody", "/", "org.example", "Hi")
            self.assertTrue(ask("GetId")[0], "the connection goes on after an error")


if __name__ == "__main__":
    unittest.main()
