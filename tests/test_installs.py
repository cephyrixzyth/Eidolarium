"""Starting on a show, kiosks, alerts, metrics and the command line.
Run with  python3 -m unittest tests/test_installs.py"""
import http.server
import json
import pathlib
import plistlib
import sys
import tempfile
import threading
import time
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import autostart  # noqa: E402
import eidolarium_cli  # noqa: E402
import video_out  # noqa: E402
import watch  # noqa: E402


class Start(unittest.TestCase):
    def test_finds_a_browser(self):
        have = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
        env = {"ProgramFiles": r"C:\Program Files", "ProgramFiles(x86)": r"C:\Program Files (x86)"}
        self.assertEqual(autostart.find_browser("win32", env, exists=lambda p: p == have), have)
        self.assertIsNone(autostart.find_browser("win32", env, exists=lambda p: False))
        self.assertEqual(autostart.find_browser("linux", {}, which=lambda n: "/usr/bin/chromium" if n == "chromium" else None), "/usr/bin/chromium")
        self.assertEqual(autostart.find_browser("linux", {"EIDOLARIUM_BROWSER": "/x"}), "/x")

    def test_addresses(self):
        self.assertEqual(autostart.start_url("http://a/", True, True), "http://a/?show=boot&cue=1&play=1&exhibit=1")
        self.assertEqual(autostart.start_url("http://a/", None, False), "http://a/")

    def test_entries_keep_awkward_paths(self):
        command = ["/usr/bin/python3", "/home/a b/launch.py", "--show", '/x/100% "live" $HOME.zip']
        self.assertEqual(plistlib.loads(autostart.entry_text(command, "/f", "darwin"))["ProgramArguments"], command)
        text = autostart.entry_text(command, "/f", "linux").decode()
        self.assertIn(r'"/x/100%% \\"live\\" \\$HOME.zip"', text)
        self.assertIn("100%%", autostart.entry_text(["py", "C:\\a b\\100%.zip"], "C:\\f", "win32").decode())
        with self.assertRaises(ValueError):
            autostart.entry_text(["a\nb"], "/f", "linux")

    def test_install_and_remove(self):
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / "deep" / "entry"
            autostart.install(["a"], "/f", path)
            self.assertTrue(path.is_file())
            self.assertEqual(autostart.remove(path), path)
            self.assertIsNone(autostart.remove(path))

    def test_rerun_makes_the_show_path_whole(self):
        got = autostart.rerun_command(["--kiosk", "--start-at-login", "--show", "x.zip", "--port", "5000"], "/app/launch.py")
        self.assertEqual(got[1:], ["/app/launch.py", "--kiosk", "--show", str(pathlib.Path("x.zip").resolve()), "--port", "5000"])

    def test_every_path_is_whole_at_login(self):
        got = autostart.rerun_command(["--accounts-db", "data/a.db", "--tls-cert=c.pem", "--log", "x.log", "--port=5000"], "/app/launch.py")
        whole = lambda name: str(pathlib.Path(name).resolve())
        self.assertEqual(got[2:], ["--accounts-db", whole("data/a.db"), "--tls-cert=" + whole("c.pem"), "--log", whole("x.log"), "--port=5000"])

    def test_the_kiosk_opens_again(self):
        runs, log = [], []
        again = threading.Event()

        class Browser:
            def wait(self):
                if len(runs) > 2:
                    again.set()
                    time.sleep(0.05)

            def poll(self):
                return 0

        kiosk = autostart.Kiosk(["b"], log=log.append, run=lambda *a, **k: runs.append(a) or Browser(), pause=0.01)
        kiosk.start()
        self.assertTrue(again.wait(5))
        kiosk.stop()
        kiosk.thread.join(5)
        self.assertFalse(kiosk.thread.is_alive())
        self.assertIn("Opening it again", log[0])


class Alerts(unittest.TestCase):
    def setUp(self):
        self.t, self.sent = 0, []
        self.w = watch.Watch(send=lambda kind, url, text, chat: self.sent.append(text) or "", now=lambda: self.t)
        self.w.configure({"url": "https://x", "name": "Lobby", "fps": 20, "silence": 2})
        self.good = {"playing": True, "audio": {"level": 0.5}, "health": {"fps": 60, "outputs": 2}}

    def run_for(self, seconds, state=None, connected=True, quiet=0):
        for _ in range(0, seconds, 5):
            self.w.tick(state or self.good, connected, quiet)
            self.t += 5

    def test_a_closed_page_is_told_once_and_again_when_back(self):
        self.run_for(60, connected=False)
        self.assertEqual(self.sent, [])  # It was never open.
        self.run_for(10)
        self.run_for(200, connected=False)
        self.run_for(10)
        self.assertEqual(self.sent, ["Lobby: The studio page was closed.", "Lobby: The studio page is back."])
        self.run_for(60, quiet=95)
        self.assertIn("stopped responding", self.sent[2])

    def test_short_trouble_is_not_told(self):
        self.run_for(10)
        self.run_for(20, dict(self.good, health={"fps": 5, "outputs": 2}))
        self.run_for(10)
        self.assertEqual(self.sent, [])

    def test_windows_speed_and_silence(self):
        self.run_for(10)
        self.run_for(40, dict(self.good, health={"fps": 5, "outputs": 1}))
        self.assertEqual(sorted(self.sent), ["Lobby: An output window closed. 1 of 2 still open.", "Lobby: The picture runs at only 5 frames a second."])
        self.run_for(10)
        self.sent.clear()
        self.run_for(130, dict(self.good, audio={"level": 0}))
        self.assertEqual(self.sent, ["Lobby: No sound has come in for 2 minutes."])

    def test_off_without_an_address(self):
        self.w.configure({"url": ""})
        self.run_for(10)
        self.run_for(100, connected=False)
        self.assertEqual(self.sent, [])

    def test_what_each_service_gets(self):
        seen = []

        class Hook(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                seen.append((self.headers["Content-Type"], self.rfile.read(int(self.headers["Content-Length"]))))
                self.send_response(500 if self.path.startswith("/bad") else 204)
                self.end_headers()

            def log_message(self, *args):
                pass

        server = http.server.HTTPServer(("127.0.0.1", 0), Hook)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = "http://127.0.0.1:%d" % server.server_port
        for kind in watch.KINDS:
            self.assertEqual(watch.send_alert(kind, base + "/ok", "Hé", "42"), "")
        self.assertEqual(json.loads(seen[0][1]), {"source": "eidolarium", "text": "Hé"})
        self.assertEqual(json.loads(seen[1][1]), {"content": "Hé"})
        self.assertEqual(json.loads(seen[2][1]), {"text": "Hé"})
        self.assertEqual(seen[3][1].decode(), "Hé")
        self.assertEqual(json.loads(seen[4][1]), {"chat_id": "42", "text": "Hé"})
        why = watch.send_alert("json", base + "/bad?secret", "x")
        self.assertIn("500", why)
        self.assertNotIn("secret", why)
        self.assertIn("whole alert address", watch.send_alert("json", "ftp://x", "x"))
        server.shutdown()
        server.server_close()


class Figures(unittest.TestCase):
    def test_computer_and_metrics(self):
        c = watch.Computer().read()
        self.assertGreater(c["disk"]["total"], 0)
        if sys.platform.startswith("linux"):
            self.assertGreater(c["memory"]["total"], c["memory"]["used"])
        c["graphics"] = [{"name": "A", "load": 50.0, "used": 5, "total": 10, "celsius": None}]
        text = watch.metrics({"playing": True, "cueIndex": 2, "health": {"fps": 60, "worstMs": 20}, "bpm": 128.5}, {"studioConnected": True, "remoteClients": 0}, c)
        for line in ("eidolarium_playing 1", "eidolarium_cue 3", "eidolarium_worst_frame_seconds 0.02", "eidolarium_tempo_bpm 128.5", 'eidolarium_gpu_percent{gpu="0"} 50.0'):
            self.assertIn(line + "\n", text)
        self.assertNotIn("celsius", text)
        self.assertNotIn("None", watch.metrics({}, {}, dict(c, cpu=None, memory=None)))


class CommandLine(unittest.TestCase):
    class Studio:
        def __init__(self):
            self.sent = []

        def state(self):
            return {"state": {"scenes": [{"id": "s1", "name": "Night City"}]}}

        def send(self, command):
            self.sent.append(command)
            return "Done."

        def connected(self):
            return False

    def run_line(self, *line):
        studio, out = self.Studio(), []
        eidolarium_cli.run(studio, eidolarium_cli.parser().parse_args(line), out=out.append, sleep=lambda s: None)
        return studio.sent or out

    def test_commands(self):
        for line, command in (
            (("go",), {"type": "action", "id": "nextCue"}),
            (("cue", "4"), {"type": "cue", "index": 3}),
            (("scene", "night city"), {"type": "scene", "id": "s1"}),
            (("set", "look.hue", "-90"), {"type": "set", "target": "look.hue", "value": -90, "normalized": False}),
            (("macro", "1", "0.5"), {"type": "macro", "index": 0, "value": 0.5}),
            (("send", '{"type":"clip"}'), {"type": "clip"}),
        ):
            self.assertEqual(self.run_line(*line), [command])
        self.assertIn("blackout", self.run_line("actions")[0])
        for bad in (("cue", "0"), ("send", "{"), ("action", "nope"), ("wait", "--seconds", "0")):
            with self.assertRaises(eidolarium_cli.ToolError):
                self.run_line(*bad)


class Discovery(unittest.TestCase):
    def test_keeps_the_other_ndi_settings(self):
        with tempfile.TemporaryDirectory() as folder:
            home = pathlib.Path(folder) / "home"
            (home / ".ndi").mkdir(parents=True)
            (home / ".ndi" / "ndi-config.v1.json").write_text('{"ndi": {"networks": {"ips": "10.0.0.9"}, "machinename": "A"}}')
            env = {}
            path = video_out.use_discovery_server(" 10.0.0.5:5959, ndi.local ", pathlib.Path(folder) / "ndi", env, home)
            self.assertEqual(json.loads(path.read_text()), {"ndi": {"networks": {"ips": "10.0.0.9", "discovery": "10.0.0.5:5959,ndi.local"}, "machinename": "A"}})
            self.assertEqual(env["NDI_CONFIG_DIR"], str(path.parent))
            with self.assertRaises(ValueError):
                video_out.use_discovery_server("a b", folder, env, home)


if __name__ == "__main__":
    unittest.main()
