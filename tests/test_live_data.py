"""MQTT and OSC live data. Run with  python3 -m unittest tests/test_live_data.py"""
import pathlib
import socket
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import bridge  # noqa: E402
import live_data as ld  # noqa: E402
import tls_cert  # noqa: E402
import web_guard  # noqa: E402


def until(ok, seconds=5):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if ok():
            return True
        time.sleep(0.01)
    return False


class Broker:
    """Enough of an MQTT broker for one client."""

    def __init__(self, code=0, context=None):
        self.server = socket.create_server(("127.0.0.1", 0))
        self.context = context
        self.port = self.server.getsockname()[1]
        self.code, self.packets, self.client = code, [], None
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        reader = ld.LiveData()
        while True:
            try:
                client, _ = self.server.accept()
                if self.context:
                    client = self.context.wrap_socket(client, server_side=True)
                while True:
                    first, body = reader._read(client)
                    self.packets.append((first, body))
                    if first == 0x10:
                        client.sendall(ld.packet(0x20, bytes((0, self.code))))
                        self.client = client
                    if first == 0x82:
                        client.sendall(ld.packet(0x90, body[:2] + b"\0"))
            except (OSError, ValueError):
                if self.server.fileno() < 0:
                    return

    def kinds(self):
        return [p[0] for p in self.packets]

    def close(self):
        self.server.close()
        if self.client:
            self.client.close()


class LiveDataTest(unittest.TestCase):
    def test_topics(self):
        self.assertTrue(ld.valid_topic("a/+/c/#"))
        for bad in ("", "a+", "#/a", "a/b#", 5, "a\0"):
            self.assertFalse(ld.valid_topic(bad), bad)
        self.assertFalse(ld.valid_topic("a/#", watching=False))
        self.assertTrue(ld.topic_matches("home/+/state", "home/door/state"))
        self.assertTrue(ld.topic_matches("home/#", "home"))
        self.assertTrue(ld.topic_matches("home/#", "home/a/b"))
        self.assertFalse(ld.topic_matches("home/+", "home/a/b"))
        self.assertFalse(ld.topic_matches("#", "$SYS/x"))
        self.assertEqual(ld._length(321), b"\xc1\x02")

    def test_connect_subscribe_receive_publish(self):
        broker, told = Broker(), []
        data = ld.LiveData(lambda: told.append(1))
        self.addCleanup(broker.close)
        self.addCleanup(data.close)
        cfg = {"host": "127.0.0.1", "port": broker.port, "user": "u", "password": "p", "topics": ["home/+", "bad+"]}
        data.configure(cfg)
        self.assertTrue(until(lambda: 0x82 in broker.kinds()))
        self.assertIn(b"\0\x01u\0\x01p", broker.packets[0][1])
        broker.client.sendall(ld.publish_packet("home/door", "open") + ld.publish_packet("other", "x"))
        self.assertTrue(until(lambda: data.values))
        self.assertEqual(data.event(0), {"kind": "data", "values": {"mqtt:home/+": ["open", 1]}})
        self.assertIsNone(data.event(data.version))
        # The very next value is told a little later, not lost.
        broker.client.sendall(ld.publish_packet("home/door", "a") + ld.publish_packet("home/door", "b"))
        self.assertTrue(until(lambda: (data.event(1) or {}).get("values") == {"mqtt:home/+": ["b", 3]}))
        self.assertTrue(told)
        # New topics are asked for without a new connection.
        data.configure(dict(cfg, topics=["home/+", "x"]))
        self.assertTrue(until(lambda: broker.kinds().count(0x82) == 2))
        self.assertEqual(broker.kinds().count(0x10), 1)
        self.assertEqual(data.publish({"topic": "lamp", "value": {"on": True}}), {"ok": True})
        self.assertTrue(until(lambda: 0x30 in broker.kinds()))
        self.assertEqual(ld.parse_publish(0x30, broker.packets[-1][1]), ("lamp", '{"on": true}'))
        self.assertFalse(data.publish({"topic": "a/#", "value": "x"})["ok"])
        # Watching something else forgets the old value.
        data.configure(dict(cfg, topics=["x"]))
        self.assertIsNone(data.event(0))

    def test_a_busy_topic_does_not_keep_the_broker_waiting_for_a_ping(self):
        with mock.patch.object(ld, "KEEPALIVE", 1):
            broker, data = Broker(), ld.LiveData()
            self.addCleanup(broker.close)
            self.addCleanup(data.close)
            data.configure({"host": "127.0.0.1", "port": broker.port, "topics": ["x"]})
            self.assertTrue(until(lambda: 0x82 in broker.kinds()))
            for _ in range(36):
                broker.client.sendall(ld.publish_packet("x", "1"))
                time.sleep(0.05)
        self.assertGreaterEqual(broker.kinds().count(0xC0), 2)

    def test_refusals_and_unreachable(self):
        broker = Broker(code=4)
        data = ld.LiveData()
        self.addCleanup(broker.close)
        self.addCleanup(data.close)
        self.assertIn("No MQTT broker", data.publish({"topic": "a", "value": "x"})["error"])
        data.configure({"host": "127.0.0.1", "port": broker.port})
        self.assertTrue(until(lambda: "password is wrong" in data.info()["error"]))
        data.configure({"host": "127.0.0.1", "port": 1})
        self.assertTrue(until(lambda: "Cannot reach" in data.info()["error"]))
        data.configure({})
        self.assertEqual(data.info(), {"mqtt": "off", "error": ""})

    def test_encryption(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        cert, key, ca = tls_cert.ensure_self_signed(folder.name, [], log=lambda m: None)
        broker, plain = Broker(context=tls_cert.server_context(cert, key)), socket.create_server(("127.0.0.1", 0))
        threading.Thread(target=lambda: plain.accept()[0].sendall(b"no secrets here"), daemon=True).start()
        data = ld.LiveData()
        for thing in (broker, plain, data):
            self.addCleanup(thing.close)
        cfg = {"host": "127.0.0.1", "port": broker.port, "topics": ["a"], "tls": "on"}
        data.configure(cfg)
        self.assertTrue(until(lambda: "certificate is not trusted" in data.info()["error"]), data.info())
        with mock.patch.dict("os.environ", {"SSL_CERT_FILE": str(ca)}):
            data.configure(dict(cfg, user="u"))
            self.assertTrue(until(lambda: data.info()["mqtt"] == "connected"), data.info())
        data.configure(dict(cfg, tls="unchecked"))
        self.assertTrue(until(lambda: broker.kinds().count(0x82) == 2), data.info())
        # Many messages both ways at once, some larger than one TLS record.
        big = "x" * 40000
        def send():
            for i in range(200):
                broker.client.sendall(ld.publish_packet("a", big + str(i)))
        thread = threading.Thread(target=send)
        thread.start()
        for i in range(200):
            self.assertEqual(data.publish({"topic": "b", "value": str(i)}), {"ok": True})
        thread.join(10)
        self.assertTrue(until(lambda: data.event(0) and data.event(0)["values"]["mqtt:a"][1] == 200), data.info())
        self.assertTrue(until(lambda: broker.kinds().count(0x30) == 200))
        self.assertEqual(data.info(), {"mqtt": "connected", "error": ""})
        data.configure(dict(cfg, port=plain.getsockname()[1]))
        self.assertTrue(until(lambda: "does not answer with encryption" in data.info()["error"]), data.info())

    def test_osc_through_the_hub(self):
        hub = bridge.Hub(4863)
        self.addCleanup(hub.close)
        hub.configure({"data": {"osc": ["/sensor/1", "nope"]}})
        hub.live_data.heard_osc("/other", [1])
        self.assertIsNone(hub.live_data.event(0))
        hub.live_data.heard_osc("/sensor/1", [0.5])
        self.assertEqual(hub.live_data.event(0)["values"], {"osc:/sensor/1": [0.5, 1]})
        self.assertEqual(hub.info()["data"]["mqtt"], "off")

    def test_scripts_page_has_no_network(self):
        policy = web_guard.page_policy("/script-sandbox.html?x")
        self.assertIn("default-src 'none'", policy)
        self.assertNotIn("connect-src", policy)
        self.assertEqual(web_guard.page_policy("/index.html"), web_guard.STUDIO_POLICY)


if __name__ == "__main__":
    unittest.main()
