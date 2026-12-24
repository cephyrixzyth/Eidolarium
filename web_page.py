"""Web pages as pictures for the studio's web page layers.

A browser that is already on this computer (Chrome, Edge or Chromium) opens the
pages without a window and sends each new picture over the DevTools protocol.
In a container, EIDOLARIUM_BROWSER_URL names a browser running elsewhere, for
example http://browser:9222.

A page opens when the studio asks for its picture and closes a few seconds after
the studio stops asking. Layers with the same page and settings share one.
"""
import base64
import ipaddress
import itertools
import json
import os
import pathlib
import secrets
import socket
import struct
import subprocess
import threading
import time
import urllib.parse
import urllib.request

import legacy
from autostart import find_browser

IDLE_SECONDS = 8.0
BROWSER_IDLE_SECONDS = 60.0
MAX_PAGES = 12
MAX_MESSAGE = 64 << 20
KEYS = {"Enter": (13, "\r"), "Tab": (9, ""), "Backspace": (8, ""), "Delete": (46, ""), "Escape": (27, ""), "ArrowLeft": (37, ""), "ArrowUp": (38, ""),
        "ArrowRight": (39, ""), "ArrowDown": (40, ""), "Home": (36, ""), "End": (35, ""), "PageUp": (33, ""), "PageDown": (34, "")}
BUTTONS = {"left": 1, "right": 2, "middle": 4}


class PageError(Exception):
    """A problem to show to the person, in plain words."""


# ── WebSocket client (only what the DevTools protocol needs) ───────────────

class Socket:
    def __init__(self, host, port, path, timeout=10):
        self.sock = socket.create_connection((host, port), timeout)
        self.send_lock = threading.Lock()
        key = base64.b64encode(secrets.token_bytes(16)).decode()
        self.sock.sendall(("GET %s HTTP/1.1\r\nHost: %s:%d\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                           "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % (path, host, port, key)).encode())
        self.file = self.sock.makefile("rb")
        status = self.file.readline(4096)
        while self.file.readline(4096) not in (b"\r\n", b"\n", b""):
            pass
        if b" 101 " not in status:
            self.close()
            raise OSError("the browser refused the connection")
        self.sock.settimeout(None)

    def send(self, data, opcode=1):
        n, mask = len(data), secrets.token_bytes(4)
        head = bytes([0x80 | opcode]) + (bytes([0x80 | n]) if n < 126 else struct.pack("!BH", 254, n) if n < 65536 else struct.pack("!BQ", 255, n))
        # XOR of the whole message at once.
        mixed = (int.from_bytes(data, "big") ^ int.from_bytes((mask * (n // 4 + 1))[:n], "big")).to_bytes(n, "big") if n else b""
        with self.send_lock:
            self.sock.sendall(head + mask + mixed)

    def _read(self, n):
        data = self.file.read(n)
        if len(data) != n:
            raise OSError("the browser closed the connection")
        return data

    def receive(self):
        """The next whole message."""
        parts, size = [], 0
        while True:
            first, second = self._read(2)
            n = second & 127
            if n > 125:
                n = struct.unpack("!H" if n == 126 else "!Q", self._read(2 if n == 126 else 8))[0]
            size += n
            if size > MAX_MESSAGE:
                raise OSError("the browser sent too much at once")
            data, opcode = self._read(n), first & 15
            if opcode == 8:
                raise OSError("the browser closed the connection")
            if opcode == 9:
                self.send(data, 10)
            if opcode < 8:
                parts.append(data)
                if first & 128:
                    return b"".join(parts)

    def close(self):
        try:
            self.sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        self.sock.close()


# ── The browser ────────────────────────────────────────────────────────────

def browser_command(browser, profile):
    return [browser, "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + str(profile), "--no-first-run", "--no-default-browser-check",
            "--disable-background-networking", "--disable-component-update", "--mute-audio", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling",
            "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--disable-features=Translate", "about:blank"]


def remote_address(url):
    """(host as a number, port, path) of a browser running elsewhere."""
    parts = urllib.parse.urlsplit(url)
    if parts.scheme != "http" or not parts.hostname:
        raise PageError("EIDOLARIUM_BROWSER_URL should look like http://browser:9222.")
    port = parts.port or 9222
    try:
        # Chrome answers only to a number or localhost, not to a container's name.
        host = socket.gethostbyname(parts.hostname)
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open("http://%s:%d/json/version" % (host, port), timeout=5) as res:
            answer = json.loads(res.read(65536))
        return host, port, urllib.parse.urlsplit(answer["webSocketDebuggerUrl"]).path
    except (OSError, ValueError, KeyError, TypeError) as e:
        raise PageError("The browser at EIDOLARIUM_BROWSER_URL did not answer.") from e


class Browser:
    """One connection to one browser. on_event(session, method, params) runs on the reading thread."""

    def __init__(self, profile, on_event, url="", find=find_browser, run=subprocess.Popen):
        self.process, self.remote = None, bool(url)
        self.on_event, self.waiting, self.lock, self.ids, self.alive = on_event, {}, threading.Lock(), itertools.count(1), True
        if url:
            address = remote_address(url)
        else:
            browser = find()
            if not browser:
                raise PageError("Web pages need Chrome, Edge or Chromium on the computer that runs Eidolarium.")
            address = self._start(browser, pathlib.Path(profile), run)
        try:
            self.socket = Socket(*address)
        except OSError as e:
            self._end_process()
            raise PageError("The browser for web pages did not answer.") from e
        threading.Thread(target=self._read, daemon=True).start()
        try:
            self.call("Browser.setDownloadBehavior", {"behavior": "deny"})
            self.call("Target.setDiscoverTargets", {"discover": True})
        except PageError:
            self.close()
            raise

    def _start(self, browser, profile, run):
        profile.mkdir(parents=True, exist_ok=True)
        told = profile / "DevToolsActivePort"
        self._close_leftover(told)
        try:
            self.process = run(browser_command(browser, profile), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError as e:
            raise PageError("The browser for web pages could not be started.") from e
        end = time.monotonic() + 20
        while time.monotonic() < end:
            try:
                port, path = told.read_text().split()
                return "127.0.0.1", int(port), path
            except (OSError, ValueError):
                pass
            if self.process.poll() is not None:
                raise PageError("The browser for web pages closed as soon as it started.")
            time.sleep(0.05)
        self._end_process()
        raise PageError("The browser for web pages took too long to start.")

    @staticmethod
    def _close_leftover(told):
        """Closes the browser that a launcher which was ended by force left behind."""
        try:
            port, path = told.read_text().split()
            old = Socket("127.0.0.1", int(port), path, timeout=2)
        except (OSError, ValueError):
            pass
        else:
            try:
                old.sock.settimeout(5)
                old.send(b'{"id":1,"method":"Browser.close"}')
                while True:
                    old.receive()
            except (OSError, struct.error):
                pass
            old.close()
            time.sleep(0.3)  # it lets go of the profile
        told.unlink(missing_ok=True)

    def _read(self):
        try:
            while self.alive:
                message = json.loads(self.socket.receive())
                if "id" in message:
                    with self.lock:
                        slot = self.waiting.pop(message["id"], None)
                    if slot:
                        slot[1] = message
                        slot[0].set()
                else:
                    self.on_event(self, message.get("sessionId"), message.get("method"), message.get("params") or {})
        except (OSError, ValueError):
            pass
        self.alive = False
        with self.lock:
            left, self.waiting = list(self.waiting.values()), {}
        for slot in left:
            slot[0].set()

    def tell(self, method, params=None, session=None):
        """Sends without waiting for an answer."""
        message = {"id": next(self.ids), "method": method, "params": params or {}}
        if session:
            message["sessionId"] = session
        try:
            self.socket.send(json.dumps(message).encode())
        except OSError:
            self.alive = False
        return message["id"]

    def call(self, method, params=None, session=None, timeout=15):
        slot = [threading.Event(), None]
        number = next(self.ids)
        with self.lock:
            self.waiting[number] = slot
        message = {"id": number, "method": method, "params": params or {}}
        if session:
            message["sessionId"] = session
        try:
            if not self.alive:
                raise OSError
            self.socket.send(json.dumps(message).encode())
        except OSError as e:
            with self.lock:
                self.waiting.pop(number, None)
            raise PageError("The browser for web pages closed.") from e
        slot[0].wait(timeout)
        with self.lock:
            self.waiting.pop(number, None)
        answer = slot[1]
        if answer is None:
            raise PageError("The browser for web pages did not answer." if self.alive else "The browser for web pages closed.")
        if "error" in answer:
            raise PageError("The browser refused: " + str(answer["error"].get("message", ""))[:200])
        return answer.get("result") or {}

    def _end_process(self):
        if self.process and self.process.poll() is None:
            try:
                self.process.wait(3)
            except subprocess.TimeoutExpired:
                self.process.terminate()
                try:
                    self.process.wait(3)
                except subprocess.TimeoutExpired:
                    self.process.kill()

    def close(self):
        # Asked nicely first, so sign-ins are written to the profile. A browser
        # running elsewhere belongs to someone else and stays open.
        if self.alive and not self.remote:
            self.tell("Browser.close")
        self._end_process()
        self.alive = False
        self.socket.close()


# ── Pages ──────────────────────────────────────────────────────────────────

def _number(value, low, high, default):
    ok = isinstance(value, (int, float)) and not isinstance(value, bool) and value == value
    return min(high, max(low, value)) if ok else default


def clean_page(data):
    """The settings of a page, checked. Raises PageError."""
    data = data if isinstance(data, dict) else {}
    url = data.get("url")
    try:
        parts = urllib.parse.urlsplit(url.strip() if isinstance(url, str) else "")
        good = parts.scheme in ("http", "https") and parts.hostname and len(url) <= 4000
        parts.port  # raises for a port that is not a number
    except ValueError:
        good = False
    if not good:
        raise PageError("Type the address of a web page, starting with https://.")
    css = data.get("css")
    return {
        "url": urllib.parse.urlunsplit(parts), "width": int(_number(data.get("width"), 64, 3840, 1920)), "height": int(_number(data.get("height"), 64, 3840, 1080)),
        "zoom": round(_number(data.get("zoom"), 0.25, 4, 1), 2), "clear": data.get("clear") is True, "css": css[:20000] if isinstance(css, str) else "",
        "refresh": int(_number(data.get("refresh"), 0, 1440, 0)),
    }


def private_to_server(host):
    """True for addresses that mean the server itself, which its guests should not reach."""
    # Browsers take every name under localhost as this computer, without asking anybody.
    if not host or host.rstrip(".").lower().rpartition(".")[2] == "localhost":
        return True
    try:
        found = {ipaddress.ip_address(info[4][0].split("%")[0]) for info in socket.getaddrinfo(host, None)}
    except (OSError, ValueError):
        return True  # the browser may know a name that this program does not
    return any(ip.is_loopback or ip.is_link_local or ip.is_unspecified for ip in found)


def style_script(css):
    # A constructed sheet also works on pages whose own rules forbid added styles.
    return "(()=>{const s=new CSSStyleSheet();s.replaceSync(%s);document.adoptedStyleSheets=[...document.adoptedStyleSheets,s]})()" % json.dumps(css)


# Links and scripts that want a new window use the layer's own page.
ONE_WINDOW = ("addEventListener('click',e=>{const a=e.composedPath().find(n=>n.tagName==='A');if(a?.target)a.target='_self'},true);"
              "window.open=u=>{if(u)location.href=u;return null}")


class Page:
    def __init__(self, spec, owner):
        self.spec, self.owner = spec, owner
        self.wanted = self.loaded = time.monotonic()
        self.browser = self.target = self.session = None
        self.frame, self.seq, self.error = None, 0, ""


class WebPages:
    def __init__(self, profile=None, make=Browser, idle=IDLE_SECONDS):
        self.profile = profile or pathlib.Path(legacy.env("DATA", "") or pathlib.Path.home() / ".eidolarium") / "page-browser"
        self.make, self.idle = make, idle
        self.pages, self.contexts, self.browser = {}, {}, None
        self.cond, self.start_lock = threading.Condition(), threading.Lock()
        # Starts at the clock, so numbers keep growing when the launcher restarts.
        self.numbers = itertools.count(int(time.time() * 1000))
        self.closed, self.tending = False, False

    # -- asked by the studio --

    def page(self, data, owner=None):
        spec = clean_page(data)
        key = (owner, json.dumps(spec, sort_keys=True))
        with self.cond:
            page = self.pages.get(key)
            if page:
                page.wanted = time.monotonic()
                return page
        if owner is not None and private_to_server(urllib.parse.urlsplit(spec["url"]).hostname):
            raise PageError("That address is on the server itself and cannot be shown.")
        with self.cond:
            if self.closed:
                raise PageError("Eidolarium is closing.")
            page = self.pages.get(key)
            if not page:
                if len(self.pages) >= MAX_PAGES:
                    raise PageError("%d web pages are open already. Close one first." % MAX_PAGES)
                page = self.pages[key] = Page(spec, owner)
                threading.Thread(target=self._open, args=(page,), daemon=True).start()
                if not self.tending:
                    self.tending = True
                    threading.Thread(target=self._tend, daemon=True).start()
            page.wanted = time.monotonic()
            return page

    def latest(self, data, after=0, owner=None, wait=0.25):
        """((number, mime, bytes) or None, error text)."""
        page = self.page(data, owner)
        with self.cond:
            self.cond.wait_for(lambda: self.closed or page.seq > after or page.error, wait)
            return ((page.seq, "image/png" if page.spec["clear"] else "image/jpeg", page.frame) if page.seq > after else None), page.error

    def act(self, data, event, owner=None):
        """A click, key or other wish for an open page. False when the page is not up."""
        page = self.page(data, owner)
        if not page.session or not isinstance(event, dict):
            return False
        tell = lambda method, params=None: page.browser.tell(method, params, page.session)
        kind, spec = event.get("type"), page.spec
        x = _number(event.get("x"), 0, 1, 0) * spec["width"] / spec["zoom"]
        y = _number(event.get("y"), 0, 1, 0) * spec["height"] / spec["zoom"]
        if kind in ("down", "up", "move"):
            button = event.get("button") if event.get("button") in BUTTONS else "none"
            tell("Input.dispatchMouseEvent", {"type": {"down": "mousePressed", "up": "mouseReleased", "move": "mouseMoved"}[kind], "x": x, "y": y, "button": button,
                                              "buttons": 0 if kind == "up" else BUTTONS.get(button, 0), "clickCount": 0 if kind == "move" else int(_number(event.get("clicks"), 1, 3, 1))})
        elif kind == "wheel":
            tell("Input.dispatchMouseEvent", {"type": "mouseWheel", "x": x, "y": y, "deltaX": _number(event.get("dx"), -5000, 5000, 0), "deltaY": _number(event.get("dy"), -5000, 5000, 0)})
        elif kind == "text" and isinstance(event.get("text"), str):
            tell("Input.insertText", {"text": event["text"][:2000]})
        elif kind == "key" and event.get("key") in KEYS:
            code, text = KEYS[event["key"]]
            key = {"key": event["key"], "code": event["key"], "windowsVirtualKeyCode": code}
            tell("Input.dispatchKeyEvent", dict(key, type="keyDown", **({"text": text} if text else {})))
            tell("Input.dispatchKeyEvent", dict(key, type="keyUp"))
        elif kind == "scroll":
            tell("Runtime.evaluate", {"expression": "scrollTo({top:(document.documentElement.scrollHeight-innerHeight)*%f,behavior:'instant'})" % _number(event.get("y"), 0, 1, 0)})
        elif kind == "music" and isinstance(event.get("sound"), dict):
            sound = {k: round(_number(event["sound"].get(k), 0, 1e6, 0), 3) for k in ("level", "bass", "mid", "treble", "hit", "beat", "bpm")}
            tell("Runtime.evaluate", {"expression": "dispatchEvent(new CustomEvent('eidolarium',{detail:%s}))" % json.dumps(sound)})
        elif kind == "reload":
            page.loaded = time.monotonic()
            tell("Page.navigate", {"url": spec["url"]})
        elif kind == "back":
            tell("Runtime.evaluate", {"expression": "history.back()"})
        else:
            return False
        return True

    # -- behind the scenes --

    def _ready(self):
        with self.start_lock:
            if not self.browser or not self.browser.alive:
                self.contexts = {}
                self.browser = self.make(self.profile, self._event, url=os.environ.get("EIDOLARIUM_BROWSER_URL", ""))
            return self.browser

    def _open(self, page):
        try:
            browser = page.browser = self._ready()
            spec, where = page.spec, {}
            # People who share a launcher, or a browser elsewhere, do not share sign-ins.
            if page.owner is not None or browser.remote:
                with self.start_lock:
                    if page.owner not in self.contexts:
                        self.contexts[page.owner] = browser.call("Target.createBrowserContext", {"disposeOnDetach": True})["browserContextId"]
                    where = {"browserContextId": self.contexts[page.owner]}
            page.target = browser.call("Target.createTarget", dict(where, url="about:blank"))["targetId"]
            session = browser.call("Target.attachToTarget", {"targetId": page.target, "flatten": True})["sessionId"]
            with self.cond:
                page.session = session
            call = lambda method, params=None: browser.call(method, params, session)
            call("Page.enable")
            call("Inspector.enable")
            call("Emulation.setFocusEmulationEnabled", {"enabled": True})
            call("Emulation.setDeviceMetricsOverride", {"width": round(spec["width"] / spec["zoom"]), "height": round(spec["height"] / spec["zoom"]),
                                                        "deviceScaleFactor": spec["zoom"], "mobile": False})
            if spec["clear"]:
                call("Emulation.setDefaultBackgroundColorOverride", {"color": {"r": 0, "g": 0, "b": 0, "a": 0}})
            if page.owner is not None:
                # Links and redirects are checked like the typed address was.
                call("Fetch.enable", {"patterns": [{"urlPattern": "*", "resourceType": "Document"}]})
            call("Page.addScriptToEvaluateOnNewDocument", {"source": ONE_WINDOW})
            if spec["css"].strip():
                call("Page.addScriptToEvaluateOnNewDocument", {"source": style_script(spec["css"])})
            told = browser.call("Page.navigate", {"url": spec["url"]}, session, 45)
            if told.get("errorText"):
                raise PageError("That page could not be opened (%s)." % told["errorText"].replace("net::", ""))
            cast = dict({"format": "png"} if spec["clear"] else {"format": "jpeg", "quality": 90},
                        maxWidth=spec["width"], maxHeight=spec["height"])
            # Refused for a moment while the browser changes over to the new page.
            for left in range(40, -1, -1):
                try:
                    call("Page.startScreencast", cast)
                    break
                except PageError:
                    if not left or not browser.alive:
                        raise
                    time.sleep(0.05)
        except PageError as e:
            self._fail(page, str(e))
        # Nobody may want it any more by now.
        with self.cond:
            unwanted = page not in self.pages.values()
        if unwanted and page.target:
            page.browser.tell("Target.closeTarget", {"targetId": page.target})

    def _fail(self, page, error):
        with self.cond:
            page.error = error
            self.cond.notify_all()

    def _event(self, browser, session, method, params):
        if method == "Target.targetCreated":
            info = params.get("targetInfo") or {}
            # Whatever still opens a window of its own.
            page = next((p for p in list(self.pages.values()) if p.target and p.target == info.get("openerId")), None)
            if page and info.get("type") == "page":
                browser.tell("Target.closeTarget", {"targetId": info["targetId"]})
                if urllib.parse.urlsplit(info.get("url") or "").scheme in ("http", "https"):
                    browser.tell("Page.navigate", {"url": info["url"]}, page.session)
            return
        if not session:
            return
        page = next((p for p in list(self.pages.values()) if p.session == session), None)
        if method == "Page.screencastFrame":
            browser.tell("Page.screencastFrameAck", {"sessionId": params.get("sessionId")}, session)
            if page:
                data = base64.b64decode(params.get("data") or "")
                with self.cond:
                    page.frame, page.seq, page.error = data, next(self.numbers), ""
                    self.cond.notify_all()
        elif method == "Fetch.requestPaused":
            # Looking up a name can take a while, and this thread reads for every page.
            threading.Thread(target=self._allow, args=(browser, session, params), daemon=True).start()
        elif method == "Page.javascriptDialogOpening":
            browser.tell("Page.handleJavaScriptDialog", {"accept": params.get("type") == "beforeunload"}, session)
        elif method == "Inspector.targetCrashed" and page:
            self._fail(page, "That page crashed. It opens again in a moment.")

    @staticmethod
    def _allow(browser, session, params):
        parts, number = urllib.parse.urlsplit((params.get("request") or {}).get("url") or ""), params.get("requestId")
        if parts.scheme in ("http", "https") and private_to_server(parts.hostname):
            browser.tell("Fetch.failRequest", {"requestId": number, "errorReason": "AccessDenied"}, session)
        else:
            browser.tell("Fetch.continueRequest", {"requestId": number}, session)

    def _drop(self, key):
        page = self.pages.pop(key)
        if page.target and page.browser.alive:
            page.browser.tell("Target.closeTarget", {"targetId": page.target})

    def _tend(self):
        """Closes what nobody asks for, reloads what should be fresh, reopens what failed."""
        unused = time.monotonic()
        while not self.closed:
            time.sleep(min(0.5, self.idle / 4))
            now, stale = time.monotonic(), None
            with self.cond:
                for key, page in list(self.pages.items()):
                    if now - page.wanted > self.idle:
                        self._drop(key)
                    elif page.error or (page.session and not page.browser.alive):
                        # Tried again after a pause; the last error stays readable until then.
                        if now - page.loaded > 5:
                            self._drop(key)
                    elif page.spec["refresh"] and page.session and now - page.loaded > page.spec["refresh"] * 60:
                        page.loaded = now
                        page.browser.tell("Page.navigate", {"url": page.spec["url"]}, page.session)
                if self.pages:
                    unused = now
                elif now - unused > min(BROWSER_IDLE_SECONDS, self.idle * 8):
                    stale, self.browser, self.tending = self.browser, None, False
            if not self.tending:
                if stale:
                    stale.close()
                return

    def close(self):
        with self.cond:
            self.closed = True
            self.pages.clear()
            browser, self.browser = self.browser, None
            self.cond.notify_all()
        if browser:
            browser.close()
