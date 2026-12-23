"""Tells tally lights and multiviewers whether the studio is live: TSL UMD 3.1 over UDP."""
import time


def umd(address, text, live, preview=False):
    """One display: 18 bytes. Tally 1 is preview (green) and tally 2 is program (red)."""
    control = (1 if preview else 0) | (2 if live else 0) | 0x30
    label = text.encode("ascii", "replace")[:16].ljust(16)
    return bytes((0x80 | (address & 0x7F), control)) + bytes(b if 0x20 <= b < 0x7F else 0x3F for b in label)


class Tally:
    EVERY = 2.0  # Again now and then, for a light that was switched on later.

    def __init__(self, send):
        self.send = send
        self.host, self.port, self.address = "", 8900, 1
        self.last, self.at = None, 0.0
        self.error = ""

    def configure(self, cfg, valid_host):
        cfg = cfg if isinstance(cfg, dict) else {}
        whole = lambda v, low, high, other: v if type(v) is int and low <= v <= high else other
        host = cfg.get("host") if isinstance(cfg.get("host"), str) and valid_host(cfg["host"]) else ""
        want = (host, whole(cfg.get("port"), 1, 65535, 8900), whole(cfg.get("address"), 0, 126, 1))
        if want == (self.host, self.port, self.address):
            return
        if self.host:
            self._put("", False)
        self.host, self.port, self.address = want
        self.last, self.error = None, ""

    def update(self, state):
        if not self.host:
            return
        live = bool(state.get("playing")) and not state.get("blackout") and not state.get("standby")
        message = str(state.get("cue") or state.get("scene") or "Eidolarium"), live
        if message != self.last or time.monotonic() - self.at > self.EVERY:
            self._put(*message)
            self.last, self.at = message, time.monotonic()

    def _put(self, text, live):
        try:
            self.send(umd(self.address, text, live), (self.host, self.port))
            self.error = ""
        except OSError as exc:
            self.error = "Tally: %s" % (exc.strerror or exc)

    def close(self):
        """Dark lights when the studio stops."""
        if self.host:
            self._put("", False)
