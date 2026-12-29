"""Beats, buttons and faders from DJ software that speaks OS2L (Open Sound to Light).

The DJ program connects to this TCP port and sends small JSON objects one after the
other: {"evt":"beat","pos":21,"bpm":128.0,"change":false}, {"evt":"btn","name":"Drop",
"state":"on"} and {"evt":"cmd","id":2,"param":50}. It finds the port by itself through
multicast DNS (mdns.py), or somebody types this computer's address there."""
import json
import socket
import threading
import time

from mdns import Announcer

PORT = 9996
MAX_TEXT = 1 << 16
STALE = 3.0
TITLE, ARTIST = "deck master get_title", "deck master get_artist"
# Programs that know this answer with the title and artist as they change; others ignore it.
SUBSCRIBE = json.dumps({"evt": "subscribe", "trigger": [TITLE, ARTIST]}).encode()


def objects(text):
    """([objects], what is left over) of JSON objects with nothing between them."""
    out, decoder, at = [], json.JSONDecoder(), 0
    while True:
        start = text.find("{", at)
        if start < 0:
            return out, ""
        try:
            value, at = decoder.raw_decode(text, start)
        except ValueError:
            return out, text[start:]
        except RecursionError:
            return out, ""
        out.append(value)


def number(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and x == x and abs(x) < 1e9


class Os2lServer:
    """The same shape as the other followers: start, stop, devices, current_master, error."""

    def __init__(self, report, command, addresses, port=PORT, announce=True):
        self.report, self.command, self.addresses, self.port, self.announce = report, command, addresses, port, announce
        self.error = ""
        self.note = ""
        self.server = None
        self.announcer = None
        self.clients = {}
        self.track = {"title": "", "artist": ""}
        self.beat = 0

    def start(self):
        server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                server.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            else:
                server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            server.bind(("", self.port))
            server.listen(8)
        except OSError as exc:
            server.close()
            self.error = "Cannot listen on port %d (%s). Close other light software that takes OS2L on this computer." % (self.port, exc.strerror or exc)
            return
        self.server = server
        self.port = server.getsockname()[1]
        threading.Thread(target=self._accept, args=(server,), daemon=True).start()
        if self.announce:
            self.announcer = Announcer("_os2l._tcp", "Eidolarium", self.port, self.addresses)
            self.note = self.announcer.start()

    def stop(self):
        server, self.server = self.server, None
        if self.announcer:
            self.announcer.stop()
            self.announcer = None
        for sock in [server, *list(self.clients)]:
            if not sock:
                continue
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            sock.close()

    def _accept(self, server):
        while self.server is server:
            try:
                sock, (host, _) = server.accept()
            except OSError:
                return
            if len(self.clients) >= 8:
                sock.close()
                continue
            self.clients[sock] = {"name": host, "bpm": 0.0, "seen": time.monotonic()}
            threading.Thread(target=self._read, args=(sock,), daemon=True).start()

    def _read(self, sock):
        text = ""
        try:
            sock.sendall(SUBSCRIBE)
            while self.server:
                data = sock.recv(4096)
                if not data:
                    break
                found, text = objects(text + data.decode("utf-8", "replace"))
                now = time.monotonic()
                for item in found:
                    self.handle(item, self.clients[sock], now)
                if len(text) > MAX_TEXT:
                    break
        except OSError:
            pass
        finally:
            self.clients.pop(sock, None)
            sock.close()

    def handle(self, item, client, now):
        kind = item.get("evt")
        client["seen"] = now
        if kind == "beat":
            bpm, pos = item.get("bpm"), item.get("pos")
            if not number(bpm) or not 20 <= bpm <= 400:
                return
            # Without a position beats are only counted.
            self.beat = int(pos) % 1000000 if number(pos) else self.beat + 1
            client["bpm"] = round(float(bpm), 2)
            self.report({"source": "os2l", "bpm": client["bpm"], "beat": 4000.0 + self.beat, "at": now, "peers": len(self.clients),
                         "player": None, "playing": True, "track": dict(self.track)})
        elif kind == "btn" and isinstance(item.get("name"), str):
            self.command({"type": "button", "name": item["name"][:80], "on": item.get("state") == "on"})
        elif kind == "cmd" and number(item.get("id")) and number(item.get("param")):
            self.command({"type": "macro", "index": int(item["id"]) - 1, "value": min(1.0, max(0.0, item["param"] / 100))})
        elif kind == "subscribed" and item.get("trigger") in (TITLE, ARTIST):
            self.track["title" if item["trigger"] == TITLE else "artist"] = str(item.get("value") or "")[:200]

    @property
    def devices(self):
        return {i: dict(c, player=i) for i, c in enumerate(list(self.clients.values()), 1)}

    def current_master(self, now):
        return None
