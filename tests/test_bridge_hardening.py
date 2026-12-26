"""A faulty packet, another site's page or a restarted launcher must not disturb the show."""
import http.client
import json
import pathlib
import socket
import struct
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

import accounts  # noqa: E402
import bridge  # noqa: E402
import launch  # noqa: E402
import eidolarium_mcp  # noqa: E402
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
            for address in ("/eidolarium/cue", "/eidolarium/macro/1", "/eidolarium/set/look.dimmer", "/eidolarium/bpm", "/eidolarium/beat", "/eidolarium/go"):
                self.assertIsNone(bridge.osc_to_command(address, [value]), (address, value))

    def test_deep_bundles_stop_at_a_fixed_depth(self):
        message = bridge.osc_message("/eidolarium/go")
        self.assertEqual(list(bridge.osc_parse(nested_bundle(2, message))), [("/eidolarium/go", [])])
        self.assertEqual(list(bridge.osc_parse(nested_bundle(3000, message))), [])

    def test_listener_survives_packets_that_used_to_end_it(self):
        hub = bridge.Hub(4863)
        port = free_port()
        try:
            hub.configure({"osc": {"enabled": True, "port": port}})
            self.assertEqual(hub.osc["error"], "")
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as out:
                infinity = b"/eidolarium/cue\0\0" + b",f\0\0" + struct.pack(">f", float("inf"))
                out.sendto(infinity, ("127.0.0.1", port))
                out.sendto(nested_bundle(3000, bridge.osc_message("/eidolarium/go")), ("127.0.0.1", port))
                out.sendto(bridge.osc_message("/eidolarium/blackout", 1), ("127.0.0.1", port))
            deadline = time.monotonic() + 3
            while time.monotonic() < deadline and not hub.commands:
                time.sleep(0.02)
            self.assertEqual([c["id"] for _, c in hub.commands], ["blackout"])
            self.assertTrue(hub.osc_thread.is_alive())
        finally:
            hub.close()

    def test_osc_patterns_reach_values_and_clips_but_never_buttons(self):
        tree = bridge.build_tree({"actions": [{"id": "nextCue", "label": "Go"}]})
        expand = lambda address: bridge.osc_expand(address, tree)
        self.assertEqual(expand("/eidolarium/go"), ["/eidolarium/go"])
        self.assertEqual(expand("/eidolarium/clip/*/stop"), ["/eidolarium/clip/%d/stop" % n for n in (1, 2, 3)])
        self.assertEqual(expand("/eidolarium/macro/[1-3]"), ["/eidolarium/macro/%d" % n for n in (1, 2, 3)])
        self.assertEqual(expand("/eidolarium/macro/[!1-6]"), ["/eidolarium/macro/7", "/eidolarium/macro/8"])
        self.assertEqual(expand("/eidolarium/clip/{1,3}/?")[:2], ["/eidolarium/clip/1/1", "/eidolarium/clip/1/2"])
        self.assertEqual(expand("/eidolarium/set/look.{hue,blur}"), ["/eidolarium/set/look.hue", "/eidolarium/set/look.blur"])
        # A column launch and a slot share numbers: a star never means both.
        self.assertEqual(expand("/eidolarium/clip/*/2"), ["/eidolarium/clip/%d/2" % n for n in (1, 2, 3)])
        for address in ("/eidolarium/*", "/eidolarium/action/*", "/eidolarium/cue/*", "/*/macro/1", "/other/macro/*",
                        "/eidolarium/macro/[9-1]", "/eidolarium/macro/[", "/eidolarium/macro/[]", "/eidolarium/macro/" + "*" * 40):
            self.assertEqual(expand(address), [], address)

    def test_osc_is_taken_only_from_the_senders_named(self):
        self.assertEqual(bridge.osc_senders("10.0.0.5, 192.168.1.0/24 nope")[1], ["nope"])
        hub = bridge.Hub(4863)
        port = free_port()
        try:
            hub.configure({"osc": {"enabled": True, "port": port, "allow": "10.0.0.5, 192.168.1.0/24"}})
            self.assertEqual(hub.osc["error"], "")
            self.assertEqual([hub.osc_welcome(a) for a in ("127.0.0.1", "10.0.0.5", "192.168.1.77", "10.0.0.6")], [True, True, True, False])
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as out:
                out.sendto(bridge.osc_message("/eidolarium/macro/*", 0.5), ("127.0.0.1", port))
                deadline = time.monotonic() + 3
                while time.monotonic() < deadline and len(hub.commands) < 8:
                    time.sleep(0.02)
                self.assertEqual([c["index"] for _, c in hub.commands], list(range(8)))
                hub.osc_welcome = lambda host: False
                out.sendto(bridge.osc_message("/eidolarium/go", 1), ("127.0.0.1", port))
                while time.monotonic() < deadline and "refused" not in hub.osc_log[-1]:
                    time.sleep(0.02)
            self.assertEqual(hub.osc_log[-1]["refused"], "127.0.0.1")
            self.assertEqual(len(hub.commands), 8)
            del hub.osc_welcome
            hub.configure({"osc": {"enabled": True, "port": port, "allow": "desk"}})
            self.assertIn("desk", hub.osc["error"])
            self.assertFalse(hub.osc_welcome("10.0.0.5"), "a list with nothing usable in it lets nobody in")
            hub.configure({"osc": {"enabled": True, "port": port}})
            self.assertTrue(hub.osc_welcome("10.0.0.6"))
        finally:
            hub.close()

    def test_monitor_logs_matched_and_unmatched_messages(self):
        hub = bridge.Hub(4863)
        try:
            for i in range(bridge.OSC_LOG_SIZE + 3):
                hub.log_osc("/other/%d" % i, ["x" * 60, 1.23456789, b"\0\0"], None)
            hub.log_osc("/eidolarium/macro/1", [0.5], {"type": "macro"})
            recent = hub.info()["osc"]["recent"]
            self.assertEqual(len(recent), bridge.OSC_LOG_SIZE)
            self.assertEqual(recent[-1]["address"], "/eidolarium/macro/1")
            self.assertEqual(recent[-1]["command"], "macro")
            self.assertEqual(recent[0]["args"], ["x" * 39 + "…", "1.235", "<2 bytes>"])
            self.assertIsNone(recent[0]["command"])
            self.assertEqual([r["seq"] for r in recent], sorted(r["seq"] for r in recent))
            json.dumps(hub.info())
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

    def test_program_snapshot_round_trip(self):
        jpeg = b"\xff\xd8still\xff\xd9"
        got = {}

        def ask():
            conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
            conn.request("GET", "/api/snapshot.jpg?width=640")
            response = conn.getresponse()
            got["status"], got["type"], got["body"] = response.status, response.getheader("Content-Type"), response.read()
            conn.close()

        asker = threading.Thread(target=ask)
        asker.start()
        command = None
        for _ in range(100):
            with self.hub.cond:
                command = next((c for _, c in self.hub.commands if c.get("type") == "snapshot" and c["id"] in self.hub.snapshots), None)
            if command:
                break
            time.sleep(0.02)
        self.assertEqual(command["width"], 640)
        path = "/api/snapshot?id=%d" % command["id"]
        self.assertEqual(self.request("POST", path, {"Content-Type": "image/jpeg"}, jpeg).status, 403)
        headers = {"Content-Type": "image/jpeg", "X-Eidolarium-Bridge": "1"}
        self.assertEqual(self.request("POST", path, headers, b"not a jpeg").status, 415)
        self.assertEqual(self.request("POST", path, headers, jpeg).status, 200)
        asker.join(5)
        self.assertEqual((got["status"], got["type"], got["body"]), (200, "image/jpeg", jpeg))
        self.assertEqual(self.hub.snapshots, {})
        self.assertFalse(self.hub.set_snapshot(command["id"], jpeg))

    def test_program_snapshot_needs_a_studio_and_a_sane_width(self):
        self.assertEqual(self.request("GET", "/api/snapshot.jpg?width=10").status, 400)
        self.assertEqual(self.request("GET", "/api/snapshot.jpg?width=x").status, 400)
        self.assertIsNone(self.hub.request_snapshot(320, timeout=0.05))
        self.assertEqual(self.hub.snapshots, {})

    def test_json_that_is_not_an_object_is_answered_not_crashed(self):
        headers = {"Content-Type": "application/json", "X-Eidolarium-Bridge": "1"}
        self.assertEqual(self.request("POST", "/api/tempo", headers, b"[1]").status, 200)
        self.assertEqual(self.request("POST", "/api/pjlink", headers, b"[1]").status, 200)


class SmallRobustnessTests(unittest.TestCase):
    def test_audio_levels_and_beat_are_sent_as_osc_feedback(self):
        before = {"scene": "A", "audio": {"level": 0.2, "bass": 0.5}, "beat": 7}
        after = {"scene": "A", "audio": {"level": 0.2, "bass": 0.75, "hit": True}, "beat": 8}
        sent = bridge.state_messages(after, before)
        self.assertEqual(sent, [bridge.osc_message("/eidolarium/audio/bass", 0.75), bridge.osc_message("/eidolarium/beat", 8)])
        # With the bar length known: bar and beat-in-bar too, and the fixed bands.
        after = dict(after, beatsPerBar=4, audio={"level": 0.2, "bass": 0.75, "air": 0.3})
        sent = bridge.state_messages(after, before)
        self.assertIn(bridge.osc_message("/eidolarium/audio/air", 0.3), sent)
        self.assertIn(bridge.osc_message("/eidolarium/bar", 3), sent)
        self.assertIn(bridge.osc_message("/eidolarium/beatInBar", 1), sent)

    def test_audio_only_changes_do_not_wake_state_readers(self):
        hub = bridge.Hub(0)
        hub.set_state({"scene": "A", "audio": {"level": 0.1}, "beat": 1})
        version = hub.state_version
        hub.set_state({"scene": "A", "audio": {"level": 0.9}, "beat": 2})
        self.assertEqual(hub.state_version, version)
        self.assertEqual(hub.state["audio"]["level"], 0.9)
        hub.set_state({"scene": "B", "audio": {"level": 0.9}, "beat": 2})
        self.assertEqual(hub.state_version, version + 1)

    def test_mcp_call_with_malformed_params(self):
        reply = eidolarium_mcp.handle(None, {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": ["x"]})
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


class RemoteSignInTests(unittest.TestCase):
    """With sign-in on, the phone remote takes a name and password, not the PIN."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.hub = bridge.Hub(0)
        self.store = accounts.AccountStore(pathlib.Path(self.tmp.name) / "accounts.db")
        self.store.create_user("operator", "correct horse 1")
        self.server = None

    def tearDown(self):
        if self.server:
            self.server.shutdown()
            self.server.server_close()
        self.hub.close()
        self.store.close()
        self.tmp.cleanup()

    def start(self, with_accounts):
        self.hub.accounts = self.store if with_accounts else None
        self.server = bridge.RemoteServer(("127.0.0.1", 0), bridge.RemoteHandler, self.hub)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def request(self, method, path, headers=None, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            data = json.dumps(body).encode() if body is not None else None
            hdrs = dict(headers or {})
            if data is not None:
                hdrs["Content-Type"] = "application/json"
            conn.request(method, path, body=data, headers=hdrs)
            response = conn.getresponse()
            raw = response.read()
            return response.status, json.loads(raw) if raw.startswith(b"{") else raw
        finally:
            conn.close()

    def test_account_sign_in_replaces_the_pin(self):
        self.start(True)
        self.assertEqual(self.request("GET", "/api/sign-in-kind"), (200, {"signIn": "account"}))
        self.assertEqual(self.request("GET", "/api/state", {"X-Eidolarium-Pin": self.hub.pin})[0], 401)
        self.assertEqual(self.request("GET", "/api/state", {"X-Eidolarium-Token": "made-up"})[0], 401)
        status, body = self.request("POST", "/api/sign-in", body={"username": "operator", "password": "wrong password"})
        self.assertEqual((status, body["error"]), (403, "Wrong name or password."))
        self.assertEqual(self.request("POST", "/api/sign-in", body={"username": "operator"})[0], 400)
        status, body = self.request("POST", "/api/sign-in", body={"username": "operator", "password": "correct horse 1"})
        self.assertEqual((status, body["name"]), (200, "operator"))
        token = body["token"]
        self.assertEqual(self.request("GET", "/api/state", {"X-Eidolarium-Token": token})[0], 200)
        self.assertEqual(self.request("GET", "/api/state?token=" + token)[0], 200)
        status, _ = self.request("POST", "/api/command", {"X-Eidolarium-Token": token}, {"type": "action", "id": "tap"})
        self.assertEqual(status, 200)
        self.assertEqual(self.hub.commands[-1][1]["source"], "remote")
        self.assertIsNone(self.hub.info()["pin"])
        self.assertEqual(self.hub.info()["remoteSignIn"], "account")
        self.assertEqual(self.request("POST", "/api/sign-out", {"X-Eidolarium-Token": token})[0], 200)
        self.assertEqual(self.request("GET", "/api/state", {"X-Eidolarium-Token": token})[0], 401)

    def test_too_many_wrong_passwords_are_slowed_down(self):
        self.start(True)
        for _ in range(accounts.FAIL_LIMIT):
            self.request("POST", "/api/sign-in", body={"username": "operator", "password": "nope nope"})
        status, _ = self.request("POST", "/api/sign-in", body={"username": "operator", "password": "correct horse 1"})
        self.assertEqual(status, 429)

    def test_pin_still_works_without_sign_in(self):
        self.start(False)
        self.assertEqual(self.request("GET", "/api/sign-in-kind"), (200, {"signIn": "pin"}))
        self.assertEqual(self.request("GET", "/api/state", {"X-Eidolarium-Pin": self.hub.pin})[0], 200)
        self.assertEqual(self.request("POST", "/api/sign-in", body={"username": "operator", "password": "correct horse 1"})[0], 404)
        self.assertEqual(self.hub.info()["pin"], self.hub.pin)


class RecheckTests(unittest.TestCase):
    def test_a_no_stays_a_no_between_checks(self):
        answers = [True, False, True]
        alive = bridge.recheck(lambda: answers.pop(0), every=0.05)
        self.assertTrue(alive())
        time.sleep(0.06)
        self.assertTrue(alive())
        time.sleep(0.06)
        self.assertFalse(alive())
        # stream() asks again at once, and must still hear no.
        self.assertFalse(alive())
        time.sleep(0.06)
        self.assertFalse(alive())


if __name__ == "__main__":
    unittest.main()


class PhoneMediaTests(unittest.TestCase):
    """Phone media drop: the remote posts a file, the studio collects it once."""

    def setUp(self):
        self.hub = bridge.Hub(0)
        self.hub.accounts = None
        self.server = bridge.RemoteServer(("127.0.0.1", 0), bridge.RemoteHandler, self.hub)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.hub.close()

    def post(self, path, body, kind, pin=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.request("POST", path, body=body, headers={"Content-Type": kind, "X-Eidolarium-Pin": pin or self.hub.pin})
            r = conn.getresponse()
            return r.status, json.loads(r.read())
        finally:
            conn.close()

    def test_media_is_queued_for_the_studio(self):
        jpeg = b"\xff\xd8\xff" + b"x" * 100
        self.assertEqual(self.post("/api/media?name=wall.heic&layer=2&show=1", jpeg, "image/jpeg")[0], 200)
        seq, cmd = self.hub.commands[-1]
        self.assertEqual(cmd["type"], "media")
        self.assertEqual((cmd["name"], cmd["mime"], cmd["layer"], cmd["show"], cmd["source"]), ("wall.heic", "image/jpeg", 1, True, "remote"))
        self.assertEqual(self.hub.take_phone_media(cmd["id"]), ("image/jpeg", jpeg))
        self.assertIsNone(self.hub.take_phone_media(cmd["id"]), "collected once")

    def test_media_is_checked(self):
        self.assertEqual(self.post("/api/media", b"x", "image/jpeg", pin="nope")[0], 401)
        self.assertEqual(self.post("/api/media", b"x", "text/html")[0], 415)
        self.assertEqual(self.post("/api/media", b"", "video/mp4")[0], 413)
        for _ in range(5):
            self.post("/api/media?layer=99", b"v", "video/mp4")
        self.assertEqual(len(self.hub.phone_media), bridge.PHONE_MEDIA_KEEP)
        self.assertIsNone(self.hub.commands[-1][1]["layer"])
        self.assertIsNone(bridge.clean_command({"type": "media", "id": "../../etc", "name": "x", "mime": "image/jpeg"}))


class LanBridgeTests(unittest.TestCase):
    """LAN bridge mode: signed-in pages on other computers may use the bridge, nobody else."""

    @classmethod
    def setUpClass(cls):
        import accounts
        import subprocess
        import tempfile
        cls.subprocess = subprocess
        cls.folder = tempfile.TemporaryDirectory()
        cls.store = accounts.open_store(pathlib.Path(cls.folder.name) / "accounts.db", "admin", "admin password",
                                        log=lambda m: None)
        cls.token = cls.store.start_session(cls.store.user("admin"))
        cls.cookie = accounts.SESSION_COOKIE + "=" + cls.token
        cls.hub = bridge.Hub(0)
        cls.servers = {}
        for lan in (False, True):
            handler = type("StudioHandler", (launch.StudioHandler,),
                           {"hub": cls.hub, "accounts": cls.store, "lan": lan, "log_message": lambda *a: None})
            server = launch.LocalServer(("127.0.0.1", 0), handler)
            threading.Thread(target=server.serve_forever, daemon=True).start()
            cls.servers[lan] = server

    @classmethod
    def tearDownClass(cls):
        for server in cls.servers.values():
            server.shutdown()
            server.server_close()
        cls.hub.close()
        cls.store.close()
        cls.folder.cleanup()

    def request(self, lan, method, path, headers=None, body=None):
        port = self.servers[lan].server_address[1]
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        try:
            # A Host other than loopback is what a page on another computer sends.
            conn.request(method, path, body=body, headers={"Host": "studio.lan:%d" % port, **(headers or {})})
            response = conn.getresponse()
            response.read()
            return response
        finally:
            conn.close()

    def test_other_computers_are_refused_without_lan_mode(self):
        self.assertEqual(self.request(False, "GET", "/api/info", {"Cookie": self.cookie}).status, 403)

    def test_lan_mode_needs_a_signed_in_page(self):
        self.assertEqual(self.request(True, "GET", "/api/info").status, 403)
        self.assertEqual(self.request(True, "GET", "/api/info", {"Cookie": "eidolarium_session=forged"}).status, 403)
        self.assertEqual(self.request(True, "GET", "/api/info", {"Cookie": self.cookie}).status, 200)

    def test_lan_mode_keeps_the_same_site_checks(self):
        port = self.servers[True].server_address[1]
        signed = {"Cookie": self.cookie}
        self.assertEqual(self.request(True, "GET", "/api/info", {**signed, "Sec-Fetch-Site": "cross-site"}).status, 403)
        self.assertEqual(self.request(True, "GET", "/api/info", {**signed, "Origin": "http://evil.example"}).status, 403)
        self.assertEqual(self.request(True, "GET", "/api/info", {**signed, "Origin": "http://studio.lan:%d" % port}).status, 200)
        write = {**signed, "Content-Type": "application/json"}
        self.assertEqual(self.request(True, "POST", "/api/tempo", write, b"{}").status, 403, "writes need X-Eidolarium-Bridge")
        self.assertEqual(self.request(True, "POST", "/api/tempo", {**write, "X-Eidolarium-Bridge": "1"}, b"{}").status, 200)

    def test_requests_through_a_local_proxy_must_sign_in(self):
        port = self.servers[True].server_address[1]
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        try:
            conn.request("GET", "/api/info", headers={"X-Forwarded-For": "192.0.2.7"})
            self.assertEqual(conn.getresponse().status, 403)
        finally:
            conn.close()

    def test_launcher_refuses_lan_mode_without_sign_in(self):
        script = pathlib.Path(launch.__file__)
        env = {k: v for k, v in __import__("os").environ.items() if not k.startswith("EIDOLARIUM_")}
        result = self.subprocess.run([sys.executable, str(script), "--bridge-lan", "--no-browser", "--host", "0.0.0.0"],
                                     capture_output=True, text=True, timeout=20, env=env)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("needs sign-in", result.stderr)
