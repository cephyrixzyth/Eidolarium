"""A faulty packet, another site's page or a restarted launcher must not disturb the show."""
import http.client
import pathlib
import socket
import struct
import sys
import threading
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

import bridge  # noqa: E402
import launch  # noqa: E402
import prism_mcp  # noqa: E402
import tempo_sync  # noqa: E402


def free_port(kind=socket.SOCK_DGRAM):
    with socket.socket(socket.AF_INET, kind) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def nested_bundle(depth, inner):
    data = inner
    for _ in range(depth):
        data = b"#bundle\0" + bytes(8) + struct.pack(">i", len(data)) + data
    return data


class OscListenerTests(unittest.TestCase):
    def test_non_finite_numbers_are_ignored(self):
        for value in (float("inf"), float("-inf"), float("nan")):
            for address in ("/prism/cue", "/prism/macro/1", "/prism/set/look.dimmer", "/prism/bpm", "/prism/beat", "/prism/go"):
                self.assertIsNone(bridge.osc_to_command(address, [value]), (address, value))

    def test_deep_bundles_stop_at_a_fixed_depth(self):
        message = bridge.osc_message("/prism/go")
        self.assertEqual(list(bridge.osc_parse(nested_bundle(2, message))), [("/prism/go", [])])
        self.assertEqual(list(bridge.osc_parse(nested_bundle(3000, message))), [])

    def test_listener_survives_packets_that_used_to_end_it(self):
        hub = bridge.Hub(4863)
        port = free_port()
        try:
            hub.configure({"osc": {"enabled": True, "port": port}})
            self.assertEqual(hub.osc["error"], "")
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as out:
                infinity = b"/prism/cue\0\0" + b",f\0\0" + struct.pack(">f", float("inf"))
                out.sendto(infinity, ("127.0.0.1", port))
                out.sendto(nested_bundle(3000, bridge.osc_message("/prism/go")), ("127.0.0.1", port))
                out.sendto(bridge.osc_message("/prism/blackout", 1), ("127.0.0.1", port))
            deadline = time.monotonic() + 3
            while time.monotonic() < deadline and not hub.commands:
                time.sleep(0.02)
            self.assertEqual([c["id"] for _, c in hub.commands], ["blackout"])
            self.assertTrue(hub.osc_thread.is_alive())
        finally:
            hub.close()


class FakeReceiver:
    audio = False
    error = ""
    seq = 7

    def latest(self, source, after, preview, wait):
        return None

    def close(self):
        pass


class StudioRequestTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.hub = bridge.Hub(0)
        cls.hub.video_in = FakeReceiver()

        class Handler(launch.StudioHandler):
            hub = cls.hub

            def log_message(self, fmt, *args):
                pass

        cls.server = launch.LocalServer(("127.0.0.1", 0), Handler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.hub.close()

    def request(self, method, path, headers=None, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.request(method, path, body=body, headers=headers or {})
            response = conn.getresponse()
            response.read()
            return response
        finally:
            conn.close()

    def test_other_sites_are_refused_and_the_studio_is_not(self):
        self.assertEqual(self.request("GET", "/api/info").status, 200)
        for site in ("same-origin", "none"):
            self.assertEqual(self.request("GET", "/api/info", {"Sec-Fetch-Site": site}).status, 200)
        for site in ("cross-site", "same-site"):
            self.assertEqual(self.request("GET", "/api/info", {"Sec-Fetch-Site": site}).status, 403)
            self.assertEqual(self.request("GET", "/api/video-in/frame?source=x", {"Sec-Fetch-Site": site}).status, 403)

    def test_empty_frame_answer_carries_the_newest_sequence_number(self):
        response = self.request("GET", "/api/video-in/frame?source=x&after=900")
        self.assertEqual(response.status, 204)
        self.assertEqual(response.getheader("X-Frame-Seq"), "7")

    def test_json_that_is_not_an_object_is_answered_not_crashed(self):
        headers = {"Content-Type": "application/json", "X-Prism-Bridge": "1"}
        self.assertEqual(self.request("POST", "/api/tempo", headers, b"[1]").status, 200)
        self.assertEqual(self.request("POST", "/api/pjlink", headers, b"[1]").status, 200)


class SmallRobustnessTests(unittest.TestCase):
    def test_mcp_call_with_malformed_params(self):
        reply = prism_mcp.handle(None, {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": ["x"]})
        self.assertEqual(reply["error"]["code"], -32602)

    def test_garbled_carabiner_status_is_skipped(self):
        seen = []
        client = tempo_sync.CarabinerClient(seen.append)
        self.assertIsNone(client.handle_line("status { :peers inf :bpm 120.0 :beat 1.0 }"))
        self.assertIsNone(client.handle_line("status { :peers 1 :bpm nan :beat 1.0 }"))
        self.assertIsNone(client.handle_line("status { :peers many :bpm 120.0 :beat 1.0 }"))
        self.assertEqual(client.handle_line("status { :bpm 120.0 :beat 2.5 }")["peers"], 0)
        self.assertEqual(len(seen), 1)

    def test_link_listener_threads_end_quietly_on_stop(self):
        failures = []
        previous = threading.excepthook
        threading.excepthook = lambda args: failures.append(args.exc_value)
        try:
            listener = tempo_sync.LinkListener(lambda report: None, port=free_port())
            if not listener.start():
                self.skipTest(listener.error)
            time.sleep(0.1)
            listener.stop()
            time.sleep(0.6)
        finally:
            threading.excepthook = previous
        self.assertEqual(failures, [])


if __name__ == "__main__":
    unittest.main()
