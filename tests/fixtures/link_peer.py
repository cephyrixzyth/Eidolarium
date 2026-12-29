"""A stand-in for an app that shares audio channels over Ableton Link.

python3 tests/fixtures/link_peer.py [port] plays a tone on "Drums" until it is stopped.
"""
import math
import pathlib
import socket
import struct
import sys
import threading
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent.parent))

from link_audio import AUDIO, BYES, PEER, PONG, REQUEST, STOP, entry, message, parse_announcement, parse_message  # noqa: E402
from tempo_sync import LINK_ALIVE, LINK_BYEBYE, LINK_DISCOVERY, LINK_MEASURE, LINK_PONG, LINK_PORT  # noqa: E402

NODE, SESSION = b"PEER0001", b"SESSION1"
RATE = 44100


def text(name):
    return struct.pack(">I", len(name.encode())) + name.encode()


def audio(channel, count, samples, rate=RATE, channels=2, codec=1):
    data = struct.pack(">%dh" % len(samples), *samples)
    return (channel + SESSION + struct.pack(">I", 1) + struct.pack(">QHqq", count, len(samples) // channels, 0, 476190)
            + struct.pack(">BIBH", codec, rate, channels, len(data)) + data)


class LinkPeer:
    def __init__(self, port, channels=(("Drums", b"CHANNEL1"), ("Bass", b"CHANNEL2"))):
        self.port, self.channels = port, channels
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.bind(("127.0.0.1", 0))
        self.sock.settimeout(0.005)
        self.heard = None  # The other peer's announcement.
        self.known = None  # Its address.
        self.asked = None
        self.stops = 0
        self.pongs = 0
        self.playing = True
        self.running = True
        self.thread = threading.Thread(target=self._loop, daemon=True)
        self.thread.start()

    def close(self):
        self.running = False
        self.thread.join(timeout=1)
        self.sock.sendto(LINK_DISCOVERY + bytes([LINK_BYEBYE, 0, 0, 0]) + NODE, ("127.0.0.1", self.port))
        self.sock.close()

    def bye(self, channel):
        self.channels = tuple(c for c in self.channels if c[1] != channel)
        self.sock.sendto(message(BYES, NODE, entry(b"aucb", struct.pack(">I", 1) + channel)), self.known)

    def _loop(self):
        told, count, sent, began = 0.0, 0, 0, time.monotonic()
        here = socket.inet_aton("127.0.0.1") + struct.pack(">H", self.sock.getsockname()[1])
        while self.running:
            now = time.monotonic()
            if now - told > 0.25:
                told = now
                self.sock.sendto(LINK_DISCOVERY + bytes([LINK_ALIVE, 5, 0, 0]) + NODE + entry(b"tmln", struct.pack(">qqq", 476190, 0, 0))
                                 + entry(b"sess", SESSION) + entry(b"mep4", here) + entry(b"aep4", here), ("127.0.0.1", self.port))
                if self.known:
                    names = struct.pack(">I", len(self.channels)) + b"".join(text(n) + c for n, c in self.channels)
                    self.sock.sendto(message(PEER, NODE, entry(b"sess", SESSION) + entry(b"__pi", text("Test set")) + entry(b"auca", names)
                                             + entry(b"__ht", bytes(8))), self.known)
            while self.asked and self.playing and sent < (now - began) * RATE:
                count += 1
                tone = [int(12000 * math.sin((sent + i) * 2 * math.pi * 110 / RATE)) for i in range(250)]
                self.sock.sendto(message(AUDIO, NODE, audio(self.asked, count, [v for t in tone for v in (t, t // 2)]), 0), self.known)
                sent += 250
            if not self.asked or not self.playing:
                began, sent = now, 0
            try:
                data, sender = self.sock.recvfrom(2048)
            except OSError:
                continue
            if data[:8] == LINK_MEASURE:
                clock = int(time.monotonic() * 1e6).to_bytes(8, "big")
                self.sock.sendto(LINK_MEASURE + bytes([LINK_PONG]) + entry(b"sess", SESSION) + entry(b"__gt", clock) + data[9:], sender)
                continue
            got = parse_message(data)
            if not got:
                continue
            kind, _, _, payload = got
            if kind == PEER:
                self.heard, self.known = parse_announcement(payload), sender
            elif kind == PONG:
                self.pongs += 1
            elif kind == REQUEST:
                self.asked = payload[8:16]
            elif kind == STOP:
                self.asked = None
                self.stops += 1


if __name__ == "__main__":
    LinkPeer(int(sys.argv[1]) if len(sys.argv) > 1 else LINK_PORT)
    print("ready", flush=True)
    while True:
        time.sleep(1)
