import base64
import hashlib
import json
import pathlib
import socket
import struct
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import web_page  # noqa: E402

PICTURE = b"\xff\xd8 a picture"


class FakeBrowser:
    """Speaks just enough of the DevTools protocol for one connection at a time."""

    def __init__(self):
        self.asked, self.sessions, self.refuse_cast, self.navigation = [], 0, 1, {}
        self.server = socket.create_server(("127.0.0.1", 0))
        self.port = self.server.getsockname()[1]
        threading.Thread(target=self.serve, daemon=True).start()

    def serve(self):
        while True:
            try:
                self.link, _ = self.server.accept()
            except OSError:
                return
            file = self.link.makefile("rb")
            key = next(line.split(b": ")[1].strip() for line in iter(file.readline, b"\r\n") if line.lower().startswith(b"sec-websocket-key")) if file.readline() else b""
            for _ in iter(file.readline, b"\r\n"):
                pass
            accept = base64.b64encode(hashlib.sha1(key + b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest()).decode()
            self.link.sendall(("HTTP/1.1 101 Switching Protocols\r\nSec-WebSocket-Accept: %s\r\n\r\n" % accept).encode())
            try:
                self.talk(file)
            except (OSError, struct.error, IndexError):
                pass

    def send(self, message, pieces=1):
        data = json.dumps(message).encode()
        size = len(data) // pieces + 1
        for i in range(pieces):
            part = data[i * size:(i + 1) * size]
            head = bytes([(0x80 if i == pieces - 1 else 0) | (0 if i else 1)])
            head += bytes([len(part)]) if len(part) < 126 else struct.pack("!BH", 126, len(part)) if len(part) < 65536 else struct.pack("!BQ", 127, len(part))
            self.link.sendall(head + part)

    def frame(self, session, data=PICTURE):
        self.send({"method": "Page.screencastFrame", "sessionId": session, "params": {"sessionId": 1, "data": base64.b64encode(data).decode()}}, pieces=3)

    def talk(self, file):
        while True:
            head = file.read(2)
            n = head[1] & 127
            if n > 125:
                n = struct.unpack("!H" if n == 126 else "!Q", file.read(2 if n == 126 else 8))[0]
            mask, data = file.read(4), file.read(n)
            message = json.loads(bytes(b ^ mask[i % 4] for i, b in enumerate(data)))
            method, session = message["method"], message.get("sessionId")
            self.asked.append((method, message.get("params"), session))
            answer = {"id": message["id"], "result": {}}
            if method == "Target.createTarget":
                answer["result"] = {"targetId": "T%d" % (self.sessions + 1)}
            elif method == "Target.createBrowserContext":
                answer["result"] = {"browserContextId": "C"}
            elif method == "Target.attachToTarget":
                self.sessions += 1
                answer["result"] = {"sessionId": "S%d" % self.sessions}
            elif method == "Page.navigate":
                answer["result"] = self.navigation
            elif method == "Page.startScreencast" and self.refuse_cast:
                self.refuse_cast -= 1
                answer = {"id": message["id"], "error": {"message": "Not attached to an active page"}}
            self.send(answer)
            if method == "Page.startScreencast" and "result" in answer:
                self.frame(session)
            if method == "Browser.close":
                self.link.shutdown(socket.SHUT_RDWR)
                return

    def close(self):
        self.server.close()

    def params(self, method):
        return [p for m, p, _ in self.asked if m == method]


class Stopped:
    """A started browser, as subprocess sees it."""

    def poll(self):
        return None

    def wait(self, timeout=None):
        return 0


class WebPageTests(unittest.TestCase):
    def setUp(self):
        self.browser = FakeBrowser()
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.addCleanup(self.browser.close)
        self.started = []

        def run(command, **_):
            self.started.append(command)
            (pathlib.Path(self.folder.name) / "DevToolsActivePort").write_text("%d\n/devtools/browser/x" % self.browser.port)
            return Stopped()

        make = lambda profile, on_event, url="": web_page.Browser(profile, on_event, find=lambda: "/bin/browser", run=run)
        self.pages = web_page.WebPages(self.folder.name, make=make, idle=0.6)
        self.addCleanup(self.pages.close)

    def picture(self, page, owner=None, after=0):
        end = time.monotonic() + 5
        while time.monotonic() < end:
            got, error = self.pages.latest(page, after, owner)
            if got or error:
                return got, error
        self.fail("no picture")

    def test_checks_addresses_and_settings(self):
        for bad in (None, "", "file:///etc/passwd", "chrome://version", "javascript:alert(1)", "https://", "https://a:port/", "https://" + "a" * 5000):
            with self.assertRaises(web_page.PageError):
                web_page.clean_page({"url": bad})
        page = web_page.clean_page({"url": " https://example.com/a?b=c#d ", "width": 1e9, "height": "x", "zoom": float("nan"), "clear": 1, "css": 5, "refresh": -4})
        self.assertEqual(page, {"url": "https://example.com/a?b=c#d", "width": 3840, "height": 1080, "zoom": 1, "clear": False, "css": "", "refresh": 0})

    def test_people_on_other_computers_cannot_open_the_server_itself(self):
        for host in ("127.0.0.1", "localhost", "169.254.169.254", "0.0.0.0", "::1", "a.localhost", "LOCALHOST.", "no-such-name.invalid", None):
            self.assertTrue(web_page.private_to_server(host), host)
        self.assertFalse(web_page.private_to_server("192.168.1.20"))
        with self.assertRaises(web_page.PageError):
            self.pages.latest({"url": "http://127.0.0.1:9222/"}, owner="dana")
        self.assertEqual(self.started, [])

    def test_links_and_redirects_to_the_server_itself_are_refused(self):
        page = {"url": "http://192.168.1.20/"}
        self.picture(page, owner="dana")
        self.assertEqual(self.browser.params("Fetch.enable"), [{"patterns": [{"urlPattern": "*", "resourceType": "Document"}]}])
        for number, url in (("1", "http://127.0.0.1:9222/"), ("2", "http://192.168.1.20/next")):
            self.browser.send({"method": "Fetch.requestPaused", "sessionId": "S1", "params": {"requestId": number, "request": {"url": url}}})
        end = time.monotonic() + 5
        while time.monotonic() < end and not (self.browser.params("Fetch.failRequest") and self.browser.params("Fetch.continueRequest")):
            time.sleep(0.02)
        self.assertEqual(self.browser.params("Fetch.failRequest"), [{"requestId": "1", "errorReason": "AccessDenied"}])
        self.assertEqual(self.browser.params("Fetch.continueRequest"), [{"requestId": "2"}])

    def test_opens_a_page_shares_it_and_closes_it_when_unused(self):
        page = {"url": "https://example.com/", "width": 1280, "height": 720, "zoom": 2, "css": "p{}"}
        got, error = self.picture(page)
        self.assertEqual((got[1], got[2], error), ("image/jpeg", PICTURE, ""))
        self.assertEqual(self.picture(dict(page))[0], got)
        self.assertEqual(self.browser.sessions, 1)
        self.assertIn("--headless=new", self.started[0])
        size = self.browser.params("Emulation.setDeviceMetricsOverride")[0]
        self.assertEqual((size["width"], size["height"], size["deviceScaleFactor"]), (640, 360, 2))
        self.assertIsNone(self.pages.latest(page, got[0], wait=0.05)[0])
        self.browser.frame("S1", b"\xff\xd8 next")
        self.assertEqual(self.picture(page, after=got[0])[0][2], b"\xff\xd8 next")
        time.sleep(1.2)
        self.assertEqual(self.browser.params("Target.closeTarget"), [{"targetId": "T1"}])
        self.assertEqual(self.pages.pages, {})

    def test_clear_pages_and_separate_sign_ins(self):
        got, _ = self.picture({"url": "http://192.168.1.20/", "clear": True}, owner="dana")
        self.assertEqual(got[1], "image/png")
        self.assertEqual(self.browser.params("Page.startScreencast")[-1]["format"], "png")
        self.assertEqual(self.browser.params("Target.createTarget")[0]["browserContextId"], "C")

    def test_passes_on_clicks_keys_and_music(self):
        page = {"url": "https://example.com/", "width": 1000, "height": 500, "zoom": 2}
        self.assertFalse(self.pages.act(page, {"type": "down"}))
        self.picture(page)
        act = lambda **event: self.pages.act(page, event)
        self.assertTrue(act(type="down", x=0.5, y=1, button="left"))
        self.assertTrue(act(type="key", key="Enter"))
        self.assertTrue(act(type="text", text="hi"))
        self.assertTrue(act(type="music", sound={"bass": 0.5, "level": "x"}))
        for bad in ({"type": "key", "key": "F12"}, {"type": "text"}, {"type": "eval", "text": "1"}, {}):
            self.assertFalse(act(**bad))
        self.pages.latest(page)
        time.sleep(0.1)
        down = self.browser.params("Input.dispatchMouseEvent")[0]
        self.assertEqual((down["type"], down["x"], down["y"], down["buttons"]), ("mousePressed", 250, 250, 1))
        self.assertEqual([k["type"] for k in self.browser.params("Input.dispatchKeyEvent")], ["keyDown", "keyUp"])
        self.assertIn('"bass": 0.5', self.browser.params("Runtime.evaluate")[0]["expression"])

    def test_says_why_a_page_does_not_open(self):
        self.browser.navigation = {"errorText": "net::ERR_NAME_NOT_RESOLVED"}
        self.assertEqual(self.picture({"url": "https://nowhere.example/"}), (None, "That page could not be opened (ERR_NAME_NOT_RESOLVED)."))
        without = web_page.WebPages(self.folder.name, make=lambda *a, url="": web_page.Browser(*a, find=lambda: None))
        self.addCleanup(without.close)
        end = time.monotonic() + 3
        error = ""
        while not error and time.monotonic() < end:
            _, error = without.latest({"url": "https://example.com/"})
        self.assertIn("Chrome, Edge or Chromium", error)

    def test_closes_a_browser_left_by_a_crash(self):
        told = pathlib.Path(self.folder.name) / "DevToolsActivePort"
        told.write_text("%d\n/devtools/browser/x" % self.browser.port)
        web_page.Browser._close_leftover(told)
        self.assertEqual([m for m, *_ in self.browser.asked], ["Browser.close"])
        self.assertFalse(told.exists())


if __name__ == "__main__":
    unittest.main()
