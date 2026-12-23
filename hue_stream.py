"""Philips Hue entertainment areas: every light of an area at once, 50 times a second,
over the bridge's encrypted stream (dtls_psk.py). Ordinary bulb commands are in
light_devices.py."""
import http.client
import json
import re
import ssl
import struct
import threading
import time

from dtls_psk import DtlsClient
from light_devices import pixels_of

PORT = 2100
RATE = 0.02
MAX_CHANNELS = 20  # What one stream message may hold.
AREA = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")


def stream_packet(area, sequence, colours):
    """HueStream version 2: RGB, 16 bits a colour. colours is [(channel, (r, g, b))], 0 to 255."""
    return b"HueStream\x02\x00" + bytes((sequence & 255, 0, 0, 0, 0)) + area.encode("ascii") + b"".join(
        struct.pack(">BHHH", channel, *(v * 257 for v in rgb)) for channel, rgb in colours)


def read_areas(answer):
    """[{id, name, channels: [{id, x, y, z}]}] from the bridge's list. Places run from -1 to 1:
    left to right, back to front and floor to ceiling."""
    out = []
    for item in answer.get("data") or []:
        channels = []
        for c in (item.get("channels") or [])[:MAX_CHANNELS]:
            place = c.get("position") or {}
            channels.append(dict({k: max(-1.0, min(1.0, float(place.get(k) or 0))) for k in "xyz"}, id=int(c["channel_id"]) & 255))
        if AREA.fullmatch(str(item.get("id"))) and channels:
            out.append({"id": item["id"], "name": str((item.get("metadata") or {}).get("name") or "Entertainment area")[:60], "channels": channels})
    return out


class HueStream:
    def __init__(self, request=None, connect=DtlsClient):
        self.request = request or self._request
        self.connect = connect
        self.lock = threading.Condition()
        self.target = None
        self.pixels = []
        self.heard = 0.0
        self.error = ""
        self.thread = None
        self.closed = False
        self.streaming = False

    @staticmethod
    def _request(host, method, path, key, body=None):
        """(parsed answer, headers). The bridge signs its own certificate, so it cannot be checked."""
        c = http.client.HTTPSConnection(host, 443, timeout=4, context=ssl._create_unverified_context())
        try:
            c.request(method, path, json.dumps(body) if body is not None else None, {"hue-application-key": key, "Content-Type": "application/json"})
            r = c.getresponse()
            text = r.read(4 << 20)
            if r.status in (401, 403):
                raise ValueError("the key was refused: pair again")
            if r.status >= 400:
                raise ValueError("it refused (%d)" % r.status)
            return json.loads(text or b"{}"), r.headers
        finally:
            c.close()

    def areas(self, host, key):
        try:
            found = read_areas(self.request(host, "GET", "/clip/v2/resource/entertainment_configuration", key)[0])
        except (OSError, ValueError, KeyError, TypeError, AttributeError, http.client.HTTPException) as exc:
            return {"ok": False, "areas": [], "error": "Hue Bridge: %s." % (getattr(exc, "strerror", None) or exc)}
        return {"ok": bool(found), "areas": found, "error": "" if found else "The bridge has no entertainment area. Make one in the Hue app, under Entertainment areas."}

    def send(self, host, key, client_key, area, universes):
        """Keeps the newest colours for the stream. Returns an error in words, or ""."""
        if not host or not key or not client_key:
            return "Hue needs the bridge's address in Send to address, and a new key: press Pair with the Hue Bridge."
        if not area:
            return "Choose an entertainment area under Light fixtures."
        with self.lock:
            if self.target != (host, key, client_key, area):
                self.target, self.error = (host, key, client_key, area), ""
            self.pixels = pixels_of(universes)[:MAX_CHANNELS]
            self.heard = time.monotonic()
            if not self.thread:
                self.thread = threading.Thread(target=self._loop, daemon=True)
                self.thread.start()
            self.lock.notify_all()
            return self.error

    def _wanted(self, target):
        """Whether the stream to `target` should go on. Two silent seconds end it, so the
        Hue app and other controllers get the lights back."""
        return not self.closed and self.target == target and time.monotonic() - self.heard < 2

    def _loop(self):
        while True:
            with self.lock:
                while not self.closed and not self._wanted(self.target):
                    self.lock.wait(1)
                if self.closed:
                    return
                target = self.target
            error = ""
            try:
                self._run(target)
            except (OSError, ValueError, KeyError, TypeError, AttributeError, http.client.HTTPException) as exc:
                error = "Hue Bridge: %s." % (getattr(exc, "strerror", None) or exc)
            with self.lock:
                self.streaming = False
                if self.target == target:
                    self.error = error
                if error and not self.closed:
                    self.lock.wait_for(lambda: self.closed or self.target != target, 3)

    def _run(self, target):
        host, key, client_key, area = target
        path = "/clip/v2/resource/entertainment_configuration/" + area
        found = read_areas(self.request(host, "GET", path, key)[0])
        if not found:
            raise ValueError("that entertainment area is gone, choose another")
        channels = [c["id"] for c in found[0]["channels"]]
        identity = self.request(host, "GET", "/auth/v1", key)[1].get("hue-application-id") or key
        self.request(host, "PUT", path, key, {"action": "start"})
        link = None
        try:
            link = self.connect(host, PORT, identity.encode("ascii"), bytes.fromhex(client_key))
            sequence, checked, due = 0, time.monotonic(), time.monotonic()
            while True:
                with self.lock:
                    if not self._wanted(target):
                        return
                    pixels = list(self.pixels)
                    self.streaming, self.error = True, ""
                # Every message holds every light, so a lost one does no harm.
                dark = (0, 0, 0)
                link.send(stream_packet(area, sequence, [(c, pixels[i] if i < len(pixels) else dark) for i, c in enumerate(channels)]))
                sequence += 1
                if time.monotonic() - checked > 1:
                    link.check()
                    checked = time.monotonic()
                due = max(due + RATE, time.monotonic() - RATE)
                time.sleep(max(0, due - time.monotonic()))
        finally:
            if link:
                link.close()
            try:
                self.request(host, "PUT", path, key, {"action": "stop"})
            except (OSError, ValueError, http.client.HTTPException):
                pass

    def close(self):
        with self.lock:
            self.closed = True
            self.lock.notify_all()
        if self.thread:
            self.thread.join(1.5)
