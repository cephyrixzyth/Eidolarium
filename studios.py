"""Several studios as one: a lead studio sends what it is doing to the phone
remote port of other Eidolariums, which follow it or stand by as a backup.

The lead sends its state, not its commands. A studio that was away for a moment
is right again with the next message, and nothing toggles the wrong way.
"""
import http.client
import json
import platform
import socket
import ssl
import threading
import time
import urllib.parse

ROLES = ("off", "lead", "follow", "backup")
# What followers copy. `controls` are the sliders, each 0 to 1.
SHARED = ("show", "scene", "sceneId", "cueIndex", "playing", "blackout", "frozen", "bpm", "controls", "macros", "colors")
MAX_PEERS = 16
HEARTBEAT = 1.0
# At most this many messages a second while a fader moves.
FASTEST = 0.05
PIN_AGAIN = 10.0
FIND_PORT = 4865
FIND_WORD = b"EIDOLARIUM?1"


def read_addresses(text):
    """[(secure, host, port)] from '10.0.0.5, https://stage-left:4864'."""
    out = []
    for word in (text if isinstance(text, str) else "").replace(",", " ").split()[:MAX_PEERS]:
        parts = urllib.parse.urlsplit(word if "://" in word else "http://" + word)
        try:
            host, port = parts.hostname, parts.port or 4864
        except ValueError:
            continue
        if parts.scheme not in ("http", "https") or not host or not all(c.isalnum() or c in "-.:" for c in host):
            continue
        entry = (parts.scheme == "https", host, port)
        if entry not in out:
            out.append(entry)
    return out


class Peer:
    """One studio the lead sends to, on its own thread: a slow one never holds up the rest."""

    def __init__(self, studios, address):
        self.studios = studios
        self.secure, self.host, self.port = address
        self.name = self.host
        self.status = {"ok": False, "error": "Not reached yet."}
        self.closed = False
        self.connection = None
        self.show = None
        self.refused = (None, 0.0)  # the PIN it did not accept, and when
        threading.Thread(target=self.run, daemon=True).start()

    def connect(self):
        if self.secure:
            # The other studio made its own certificate; the PIN decides who may talk.
            context = ssl._create_unverified_context()
            return http.client.HTTPSConnection(self.host, self.port, timeout=4, context=context)
        return http.client.HTTPConnection(self.host, self.port, timeout=4)

    def ask(self, path, body, kind="application/json", timeout=4):
        pin = self.studios.pin
        connection = self.connection = self.connect()
        try:
            connection.timeout = timeout
            connection.request("POST", path, body, {"Content-Type": kind, "X-Eidolarium-Pin": pin})
            answer = connection.getresponse()
            data = answer.read(65536)
        finally:
            connection.close()
        try:
            data = json.loads(data)
        except ValueError:
            data = {}
        if answer.status == 401:
            self.refused = (pin, time.monotonic())
            return {"ok": False, "error": "It did not accept the PIN."}
        if answer.status != 200 or not isinstance(data, dict):
            return {"ok": False, "error": data.get("error") if isinstance(data, dict) and data.get("error") else "It is not an Eidolarium remote."}
        return dict(data, ok=True)

    def run(self):
        sent = -1
        while not self.closed:
            state, version = self.studios.wait(sent, self)
            if self.closed:
                return
            show, self.show = self.show, None
            # Eight wrong PINs lock this computer out for a minute, so a
            # refused PIN waits until another one is typed, or some seconds in
            # case it was changed over there.
            pin, when = self.refused
            if not self.studios.pin or (pin == self.studios.pin and time.monotonic() - when < PIN_AGAIN):
                if not self.studios.pin:
                    self.status = {"ok": False, "error": "Enter its PIN."}
                sent = version
                continue
            try:
                if show is not None:
                    self.status = dict(self.status, sending=True)
                    got = self.ask("/api/follow-show", show, "application/zip", 120)
                    self.status = dict(self.status, sending=False, sentShow=got["ok"], error=got.get("error", ""))
                self.status = dict(self.ask("/api/follow", json.dumps(state)), sentShow=self.status.get("sentShow"))
                self.name = str(self.status.get("name") or self.host)[:64]
            except (OSError, http.client.HTTPException) as exc:
                self.status = {"ok": False, "error": "No answer (%s)." % (getattr(exc, "strerror", None) or exc or "timed out")}
                self.studios.rest(1.0, self)
            sent = version

    def info(self):
        s = self.status
        return {"address": "%s:%d" % (self.host, self.port), "name": self.name, "ok": bool(s.get("ok")), "error": s.get("error") or "",
                "role": s.get("role") or "", "show": str(s.get("show") or "")[:200], "scene": str(s.get("scene") or "")[:200],
                "cueIndex": s.get("cueIndex"), "live": s.get("live") is not False, "sending": bool(s.get("sending")), "sentShow": s.get("sentShow")}


class Studios:
    def __init__(self, remote, push):
        self.remote, self.push = remote, push
        self.cond = threading.Condition()
        self.role, self.pin = "off", ""
        self.addresses = []
        self.peers = []
        self.state = {}
        self.version = 0
        self.heard = 0.0
        self.lead_name = ""
        self.finder = None
        self.closed = False

    def configure(self, cfg):
        if not isinstance(cfg, dict):
            return
        role = cfg.get("role") if cfg.get("role") in ROLES else "off"
        pin = cfg.get("pin") if isinstance(cfg.get("pin"), str) else ""
        addresses = read_addresses(cfg.get("addresses")) if role == "lead" else []
        with self.cond:
            if role != self.role:
                self.heard, self.lead_name = 0.0, ""
            self.role, self.pin = role, pin
            if addresses != self.addresses:
                for peer in self.peers:
                    peer.closed = True
                self.addresses = addresses
                self.peers = [Peer(self, a) for a in addresses]
            self.version += 1
            self.cond.notify_all()
        self.answer_searches(role in ("follow", "backup"))

    # ── The lead ──
    def changed(self, state):
        shared = {k: state[k] for k in SHARED if k in state}
        with self.cond:
            if shared != self.state:
                self.state = shared
                self.version += 1
                self.cond.notify_all()

    def wait(self, sent, peer):
        """The next state for a peer: at once when it changed, else a heartbeat."""
        start = time.monotonic()
        with self.cond:
            self.cond.wait_for(lambda: peer.closed or peer.show is not None or self.version != sent, HEARTBEAT)
        left = FASTEST - (time.monotonic() - start)
        if left > 0:
            time.sleep(left)
        with self.cond:
            return dict(self.state, lead=platform.node()[:64]), self.version

    def rest(self, seconds, peer):
        with self.cond:
            self.cond.wait_for(lambda: peer.closed, seconds)

    def send_show(self, data):
        with self.cond:
            for peer in self.peers:
                peer.show = data
            self.cond.notify_all()
            return len(self.peers)

    # ── A follower ──
    def follow(self, data, own):
        """The lead's state arrived. Returns what the lead may know about this studio."""
        if self.role not in ("follow", "backup"):
            return None
        data = data if isinstance(data, dict) else {}
        self.heard = time.monotonic()
        self.lead_name = str(data.get("lead") or "")[:64]
        self.push({"type": "follow", "state": {k: data[k] for k in SHARED if k in data}, "lead": self.lead_name})
        return {"name": platform.node()[:64], "role": self.role, "show": own.get("show"), "scene": own.get("scene"),
                "cueIndex": own.get("cueIndex"), "live": own.get("standby") is not True}

    def info(self):
        ago = time.monotonic() - self.heard
        return {"role": self.role, "peers": [p.info() for p in self.peers],
                "lead": self.lead_name, "leading": bool(self.heard) and ago < 4}

    # ── Finding each other ──
    def answer_searches(self, on):
        if not on and self.finder:
            self.finder.close()
            self.finder = None
        if not on or self.finder:
            return
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind(("", FIND_PORT))
        except OSError:
            sock.close()
            return  # Finding is a convenience; typing the address always works.
        self.finder = sock
        threading.Thread(target=self._answer, args=(sock,), daemon=True).start()

    def _answer(self, sock):
        while True:
            try:
                data, who = sock.recvfrom(64)
                if data == FIND_WORD and self.remote["enabled"]:
                    sock.sendto(json.dumps({"eidolarium": 1, "name": platform.node()[:64], "port": self.remote["port"],
                                            "secure": self.remote["secure"], "role": self.role}).encode("utf-8"), who)
            except OSError:
                if self.finder is not sock:
                    return
                time.sleep(0.2)

    @staticmethod
    def find(targets, seconds=1.0, port=FIND_PORT):
        """Ask the network which studios are ready to follow."""
        found = {}
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
            for target in targets:
                try:
                    sock.sendto(FIND_WORD, (target, port))
                except OSError:
                    continue
            end = time.monotonic() + seconds
            while time.monotonic() < end and len(found) < 64:
                sock.settimeout(max(0.01, end - time.monotonic()))
                try:
                    data, who = sock.recvfrom(1024)
                    item = json.loads(data)
                    if item.get("eidolarium") == 1 and isinstance(item.get("port"), int):
                        found[who[0], item["port"]] = {
                            "name": str(item.get("name") or who[0])[:64], "role": item.get("role") if item.get("role") in ROLES else "",
                            "address": ("https://" if item.get("secure") is True else "") + "%s:%d" % (who[0], item["port"])}
                except (OSError, ValueError, AttributeError):
                    continue
        return sorted(found.values(), key=lambda f: f["name"])

    def close(self):
        with self.cond:
            self.closed = True
            for peer in self.peers:
                peer.closed = True
            self.peers = []
            self.cond.notify_all()
        self.answer_searches(False)
