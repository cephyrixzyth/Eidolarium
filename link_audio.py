"""Hear audio channels that other apps share in an Ableton Link session.

Ableton Live 12.4 and later can publish tracks over Link. This joins the
session as a peer while the studio wants audio, lists the channels the others
announce and asks for one of them. It never changes the tempo: it repeats the
timeline the session already has. It leaves again when nobody asks any more.
"""

from array import array
from collections import deque
import os
import select
import socket
import struct
import sys
import threading
import time

from tempo_sync import (LINK_DISCOVERY, LINK_GROUP, LINK_MEASURE, LINK_ALIVE, LINK_BYEBYE, LINK_PING, LINK_PONG, LINK_PORT,
                        LinkListener, local_ipv4_addresses, parse_link_entries)
from video_in import NdiInput

AUDIO_MAGIC = b"chnnlsv\x01"
PEER, BYES, PONG, REQUEST, STOP, AUDIO = 1, 2, 3, 4, 5, 6
TTL = 5
IDLE_SECONDS = 20
MAX_CHANNELS = 256
BLOCK_SECONDS = 0.02


def entry(key, value):
    return key + struct.pack(">I", len(value)) + value


def message(kind, node, payload=b"", ttl=TTL):
    return AUDIO_MAGIC + bytes([kind, ttl, 0, 0]) + node + payload


def parse_message(data):
    """(kind, ttl, node, payload) of a Link audio message, or None."""
    if len(data) < 20 or data[:8] != AUDIO_MAGIC or data[10:12] != b"\0\0":
        return None
    return data[8], data[9], data[12:20], data[20:]


def _text(data, at):
    size = int.from_bytes(data[at:at + 4], "big")
    end = at + 4 + size
    if end > len(data):
        raise ValueError("truncated Link audio name")
    name = data[at + 4:end][:256].decode("utf-8", "replace")
    return "".join(c if c.isprintable() else " " for c in name).strip(), end


def parse_announcement(payload):
    """{"session", "name", "channels": [(id, name)], "ping"} from a peer's announcement."""
    entries = parse_link_entries(payload)
    out = {"session": entries.get(b"sess", b""), "name": "", "channels": [], "ping": entries.get(b"__ht")}
    if b"__pi" in entries:
        out["name"] = _text(entries[b"__pi"], 0)[0]
    listed = entries.get(b"auca", b"")
    at = 4
    for _ in range(min(MAX_CHANNELS, int.from_bytes(listed[:4], "big"))):
        name, at = _text(listed, at)
        if at + 8 > len(listed):
            raise ValueError("truncated Link audio channel")
        out["channels"].append((listed[at:at + 8], name))
        at += 8
    return out


def parse_byes(payload):
    listed = parse_link_entries(payload).get(b"aucb", b"")
    return [listed[i:i + 8] for i in range(4, len(listed) - 7, 8)]


def parse_audio(payload):
    """(channel id, first count, sample rate, channels, interleaved samples) of an audio buffer."""
    if len(payload) < 20:
        raise ValueError("truncated Link audio buffer")
    at = 20
    chunks = int.from_bytes(payload[16:20], "big")
    if not 0 < chunks <= 64 or at + chunks * 26 + 8 > len(payload):
        raise ValueError("bad Link audio chunks")
    count = int.from_bytes(payload[at:at + 8], "big")
    frames = sum(int.from_bytes(payload[at + i * 26 + 8:at + i * 26 + 10], "big") for i in range(chunks))
    at += chunks * 26
    codec, rate, channels, size = struct.unpack(">BIBH", payload[at:at + 8])
    data = payload[at + 8:]
    if codec != 1 or not 8000 <= rate <= 192000 or channels not in (1, 2) or size != len(data) or size != frames * channels * 2:
        raise ValueError("unsupported Link audio format")
    samples = array("h")
    samples.frombytes(data)
    if sys.byteorder == "little":
        samples.byteswap()
    return payload[:8], count, rate, channels, samples


def planar(samples, channels):
    """Float samples, one channel after the other."""
    return b"".join(array("f", [v / 32768 for v in samples[c::channels]]).tobytes() for c in range(channels))


class _Session(LinkListener):
    """Follows the session, and keeps what a peer needs to join it."""

    def __init__(self, node, **options):
        super().__init__(lambda _report: None, **options)
        self.node = node
        self.audio = {}  # node: {address: when it was last announced}. One peer has an address on each adapter.

    def handle(self, data, now=None):
        if data[12:20] == self.node:
            return None
        peer = super().handle(data, now)
        if peer and peer["type"] != LINK_BYEBYE:
            entries = parse_link_entries(data[20:])
            peer["timeline"] = entries[b"tmln"]
            audio = entries.get(b"aep4", b"")
            if len(audio) >= 6:
                with self.lock:
                    self.audio.setdefault(peer["node"], {})[socket.inet_ntoa(audio[:4]), int.from_bytes(audio[4:6], "big")] = time.monotonic()
        return peer

    def members(self):
        """(session, timeline, audio addresses) of the largest session, or None."""
        newest, _ = self.session()
        if newest is None:
            return None
        with self.lock:
            peers = [p for p in self.peers.values() if p["session"] == newest["session"]]
            fresh = time.monotonic() - 2 * TTL
            self.audio = {n: kept for n, a in self.audio.items() if (kept := {k: t for k, t in a.items() if t > fresh})}
            where = [k for p in peers for k in self.audio.get(p["node"], ())]
        # The timeline that started last on the beat grid is the one in force.
        peers.sort(key=lambda p: p["beat_origin"])
        return (newest["session"], peers[-1]["timeline"], where) if peers else None


class LinkAudio:
    audio = True

    def __init__(self, port=LINK_PORT, group=LINK_GROUP, addresses=None, idle=IDLE_SECONDS, name="Eidolarium"):
        self.port, self.group, self.addresses, self.idle, self.name = port, group, addresses, idle, name
        self.lock = threading.Condition()
        self.frames = deque(maxlen=16)
        self.seq = 0
        self.error = ""
        self.source = ""
        self.wanted = 0
        self.asked = 0
        self.thread = None
        self.closed = False
        self.channels = {}  # id: {"name", "peer", "node", "to", "sock", "expires"}

    # ── What the studio asks for ──
    def _wake(self):
        self.wanted = time.monotonic()
        if self.thread is None and not self.closed:
            self.error = ""
            self.thread = threading.Thread(target=self._loop, daemon=True)
            self.thread.start()

    def labels(self):
        """{label: id}. Channels with the same name are told apart by a number."""
        out = {}
        for key, c in sorted(self.channels.items(), key=lambda item: (item[1]["peer"], item[1]["name"], item[0])):
            label = base = (c["peer"] + ": " if c["peer"] else "") + (c["name"] or "Channel")
            n = 2
            while label in out:
                label, n = "%s (%d)" % (base, n), n + 1
            out[label] = key
        return out

    def info(self):
        with self.lock:
            self._wake()
            return {"sources": list(self.labels()), "watching": self.source if time.monotonic() - self.asked < 3 else "", "error": self.error}

    def latest(self, source, after=0, _preview=False, wait=0.0):
        """(sequence number, sample rate, channels, planar float samples) newer than after."""
        if not source:
            return None
        with self.lock:
            if self.closed:
                return None
            self._wake()
            self.asked = time.monotonic()
            if source != self.source:
                self.source = source
                self.frames.clear()
            self.lock.wait_for(lambda: self.closed or self.source != source or (self.frames and self.seq > after), wait)
            if self.closed or self.source != source or not self.frames or self.seq <= after:
                return None
            return NdiInput._audio_since(self, after) if after > 0 else self.frames[-1]

    def close(self):
        with self.lock:
            self.closed = True
            thread = self.thread
            self.lock.notify_all()
        if thread:
            thread.join(timeout=1)

    # ── The session ──
    def _open(self):
        found = local_ipv4_addresses() if self.addresses is None else self.addresses
        socks = {}
        for address in [*found, "127.0.0.1"]:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            try:
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(address))
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_LOOP, 1)
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 1 << 18)
                sock.bind((address, 0))
                sock.setblocking(False)
            except OSError:
                sock.close()
                continue
            socks[sock] = address
        return socks

    def _loop(self):
        node = os.urandom(8)
        session = _Session(node, port=self.port, group=self.group)
        socks = self._open()
        try:
            if not session.start():
                with self.lock:
                    self.error = session.error
                return
            self._run(node, session, socks)
        finally:
            for sock in socks:
                self._send(sock, LINK_DISCOVERY + bytes([LINK_BYEBYE, 0, 0, 0]) + node, (self.group, self.port))
                sock.close()
            session.stop()
            with self.lock:
                self.thread = None
                self.channels.clear()
                self.frames.clear()
                self.lock.notify_all()

    @staticmethod
    def _send(sock, data, to):
        try:
            sock.sendto(data, to)
        except OSError:
            pass  # An adapter that is down, or a peer that has just gone.

    def _run(self, node, session, socks):
        told = asked = 0.0
        playing = None  # The channel that was asked for: (id, sock, address, node).
        block = self._block()
        while True:
            now = time.monotonic()
            with self.lock:
                if self.closed or now - self.wanted > self.idle:
                    break
                for key in [k for k, c in self.channels.items() if c["expires"] < now]:
                    del self.channels[key]
                key = self.labels().get(self.source) if now - self.asked < 3 else None
                channel = self.channels.get(key)
                want = (key, channel["sock"], channel["to"], channel["node"]) if channel else None
            members = session.members()
            if want != playing:
                if playing:
                    self._send(playing[1], message(STOP, node, entry(b"chid", playing[0]), 0), playing[2])
                playing, asked, block = want, 0.0, self._block()
            if members and now - told > 1:
                told = now
                self._announce(node, members, socks)
            if playing and now - asked > 2:
                asked = now
                self._send(playing[1], message(REQUEST, node, entry(b"chid", playing[0])), playing[2])
            if not socks:
                time.sleep(0.05)
                continue
            for sock in select.select(list(socks), [], [], 0.02)[0]:
                for _ in range(64):
                    try:
                        data, sender = sock.recvfrom(2048)
                    except OSError:
                        break
                    try:
                        self._receive(data, sender, sock, node, session, members, playing, block)
                    except (ValueError, IndexError, struct.error):
                        continue
            # A stopped set sends nothing. Silence keeps the input going until it plays again.
            if playing and time.monotonic() - block["at"] > 0.12:
                self._publish(block, array("h", bytes(2 * block["channels"] * (block["rate"] // 25))))
        if playing:
            self._send(playing[1], message(STOP, node, entry(b"chid", playing[0]), 0), playing[2])

    def _announce(self, node, members, socks):
        session_id, timeline, where = members
        hello = message(PEER, node, entry(b"sess", session_id) + entry(b"__pi", struct.pack(">I", len(self.name.encode())) + self.name.encode())
                        + entry(b"auca", bytes(4)) + entry(b"__ht", LinkListener.host_micros().to_bytes(8, "big")))
        for sock, address in socks.items():
            here = socket.inet_aton(address) + struct.pack(">H", sock.getsockname()[1])
            self._send(sock, LINK_DISCOVERY + bytes([LINK_ALIVE, TTL, 0, 0]) + node + entry(b"tmln", timeline) + entry(b"sess", session_id)
                       + entry(b"mep4", here) + entry(b"aep4", here), (self.group, self.port))
            for to in where:
                if (address == "127.0.0.1") == to[0].startswith("127."):
                    self._send(sock, hello, to)

    def _receive(self, data, sender, sock, node, session, members, playing, block):
        if data[:8] == LINK_DISCOVERY:
            session.handle(data)
            return
        if data[:8] == LINK_MEASURE and len(data) <= 64 and data[8] == LINK_PING:
            # Another peer reads the session clock from this one.
            offset = session.offset(members[0]) if members else None
            if offset is not None:
                clock = int(LinkListener.host_micros() + offset).to_bytes(8, "big", signed=True)
                self._send(sock, LINK_MEASURE + bytes([LINK_PONG]) + entry(b"sess", members[0]) + entry(b"__gt", clock) + data[9:], sender)
            return
        got = parse_message(data)
        if got is None or got[2] == node:
            return
        kind, ttl, peer, payload = got
        if kind == AUDIO:
            key, count, rate, channels, samples = parse_audio(payload)
            # The peer picks the adapter it answers on, so the sender's address may be another one of its own.
            if not playing or key != playing[0] or peer != playing[3]:
                return
            # Late packets would play in the wrong place. A count that starts over is a new stream.
            if 0 <= block["count"] - count < 2000:
                return
            if (rate, channels) != (block["rate"], block["channels"]):
                block["rate"], block["channels"], block["samples"] = rate, channels, array("h")
            block["count"] = count
            block["samples"].extend(samples)
            block["at"] = time.monotonic()
            if len(block["samples"]) >= rate * channels * BLOCK_SECONDS:
                self._publish(block, block["samples"])
                block["samples"] = array("h")
        elif kind == PEER:
            told = parse_announcement(payload)
            if told["ping"]:
                self._send(sock, message(PONG, node, entry(b"__ht", told["ping"])), sender)
            if not members or told["session"] != members[0]:
                return
            with self.lock:
                for key, name in told["channels"]:
                    known = self.channels.get(key)
                    # One peer is heard on several adapters: stay with the first while it lasts.
                    if known and known["to"] != sender and known["expires"] - time.monotonic() > 1:
                        continue
                    if known or len(self.channels) < MAX_CHANNELS:
                        self.channels[key] = {"name": name, "peer": told["name"], "node": peer, "to": sender, "sock": sock,
                                              "expires": time.monotonic() + max(1, min(ttl, 10))}
        elif kind == BYES:
            with self.lock:
                for key in parse_byes(payload):
                    if self.channels.get(key, {}).get("node") == peer:
                        del self.channels[key]

    @staticmethod
    def _block():
        return {"samples": array("h"), "rate": 48000, "channels": 2, "count": -1, "at": time.monotonic()}

    def _publish(self, block, samples):
        pcm = planar(samples, block["channels"])
        block["at"] = time.monotonic()
        with self.lock:
            self.seq += 1
            self.frames.append((self.seq, block["rate"], block["channels"], pcm))
            self.lock.notify_all()
