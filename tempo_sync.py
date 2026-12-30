"""Tempo from other music software, for the control bridge. Standard library only.

Two followers report tempo and beat position to the studio:

  * Ableton Link, through LinkPeer, which needs nothing installed. It listens
    only, until the studio sets a tempo. With EIDOLARIUM_LINK_LIBRARY set, the
    LinkPython module (``pip install LinkPython-extern``) or Carabiner, the small
    Link-to-TCP helper from Deep Symmetry, is used instead. Link is also how
    rekordbox, Serato, Traktor, djay, VirtualDJ, Engine DJ, Ableton Live,
    Bitwig and many phone apps share their tempo.
  * Pioneer Pro DJ Link beat packets (CDJ and XDJ players, mixers and rekordbox
    in performance mode) broadcast on UDP port 50001 of the local network.

Both run on background threads and call ``report(dict)`` with
``{"source", "bpm", "beat", "at", "peers", "player", "playing"}``, where
``beat`` is the beat count at time ``at`` (``time.monotonic()``).
"""
import math
import os
import re
import select
import socket
import struct
import threading
import time

import legacy
from djlink_titles import TitleReader
from os2l import PORT as OS2L_PORT, Os2lServer
from stagelinq import PORT as STAGELINQ_PORT, StagelinqFollower
from tcnet import PORT as TCNET_PORT, TIME_PORT as TCNET_TIME_PORT, TcnetFollower

CARABINER_PORT = 17000
PRODJLINK_PORT = 50001
PRODJLINK_STATUS_PORT = 50002
STATUS_PLAYING, STATUS_MASTER, STATUS_SYNC, STATUS_ON_AIR = 0x40, 0x20, 0x10, 0x08
MASTER_STALE = 3.0
PRODJLINK_MAGIC = b"Qspt1WmJOL"
STATUS_RE = re.compile(r"status\s*\{(.*)\}")
FIELD_RE = re.compile(r":([a-z-]+)\s+([^\s}]+)")


# ── Pro DJ Link ─────────────────────────────────────────────────────────────

def parse_beat_packet(data):
    """Return a beat report from a Pro DJ Link beat packet, or None."""
    if len(data) < 0x60 or data[:10] != PRODJLINK_MAGIC or data[0x0A] != 0x28:
        return None
    name = data[0x0B:0x1F].split(b"\0", 1)[0].decode("ascii", "replace").strip()
    player = data[0x21]
    next_beat_ms = int.from_bytes(data[0x24:0x28], "big")
    pitch = int.from_bytes(data[0x54:0x58], "big")
    track_bpm = int.from_bytes(data[0x5A:0x5C], "big") / 100.0
    beat_in_bar = data[0x5C]
    if not 1 <= beat_in_bar <= 4 or track_bpm <= 0 or track_bpm == 0xFFFF / 100.0:
        return None
    bpm = track_bpm * pitch / 0x100000 if pitch else track_bpm
    if not 20 <= bpm <= 400:
        return None
    return {
        "player": player,
        "name": name,
        "bpm": round(bpm, 2),
        "trackBpm": track_bpm,
        "pitch": round((pitch / 0x100000 - 1) * 100, 2) if pitch else 0.0,
        "beatInBar": beat_in_bar,
        "nextBeatMs": next_beat_ms if next_beat_ms != 0xFFFFFFFF else None,
    }


def parse_status_packet(data):
    """Return {"player", "master", "playing", "onAir"} from a CDJ status packet, or None.

    Players send these to port 50002 of the devices they know about. Eidolarium
    Stage only listens (it never announces itself as a player), so they arrive
    only where the network or the gear delivers them here, for example older
    players or a mirrored switch port. When they do, auto mode follows the
    tempo master instead of guessing."""
    if len(data) < 0x8A or data[:10] != PRODJLINK_MAGIC or data[0x0A] != 0x0A:
        return None
    flags = data[0x89]
    return {
        "player": data[0x21],
        "master": bool(flags & STATUS_MASTER),
        "playing": bool(flags & STATUS_PLAYING),
        "onAir": bool(flags & STATUS_ON_AIR),
    }


class BeatCounter:
    """Turns beat-in-bar ticks into a running beat count that stays on the bar."""

    def __init__(self):
        self.count = None
        self.at = 0.0
        self.player = None

    def tick(self, beat_in_bar, bpm, now, player=None):
        expected = None
        if self.count is not None and player == self.player:
            expected = self.count + max(1, round((now - self.at) * bpm / 60.0))
        if expected is None:
            # First beat (or a new player): start a fresh bar count.
            count = 1000 * 4 + (beat_in_bar - 1)
        else:
            count = expected
            # Snap to the bar position the player reports.
            off = (count - (beat_in_bar - 1)) % 4
            if off:
                count += 4 - off if off >= 2 else -off
            if count <= self.count:
                count += 4
        self.count, self.at, self.player = count, now, player
        return count


class ProDjLinkFollower:
    def __init__(self, report, player=0, port=PRODJLINK_PORT, status_port=PRODJLINK_STATUS_PORT, titles=None):
        self.report = report
        self.player = player
        self.port = port
        self.status_port = status_port
        self.sock = None
        self.error = ""
        self.devices = {}
        self.counter = BeatCounter()
        self.following = None
        self.last_beat = 0.0
        self.status_sock = None
        self.master = None
        self.master_seen = 0.0
        self.titles = titles  # A djlink_titles.TitleReader, when track titles are wanted.

    def handle_status(self, data, now=None):
        now = time.monotonic() if now is None else now
        status = parse_status_packet(data)
        if not status:
            return None
        if self.titles:
            self.titles.status(data)
        if status["master"]:
            self.master, self.master_seen = status["player"], now
        elif self.master == status["player"]:
            self.master = None
        return status

    def current_master(self, now):
        return self.master if self.master is not None and now - self.master_seen < MASTER_STALE else None

    def _start_status(self):
        # Optional: another app on this computer (rekordbox) may hold the port.
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind(("0.0.0.0", self.status_port))
        except OSError:
            return
        sock.settimeout(1.0)
        self.status_sock = sock
        threading.Thread(target=self._status_loop, args=(sock,), daemon=True).start()

    def _status_loop(self, sock):
        while self.status_sock is sock:
            try:
                data, _ = sock.recvfrom(2048)
            except socket.timeout:
                continue
            except OSError:
                return
            try:
                self.handle_status(data)
            except (ValueError, IndexError):
                continue

    def start(self):
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            if hasattr(socket, "SO_REUSEPORT"):
                try:
                    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
                except OSError:
                    pass
            sock.bind(("0.0.0.0", self.port))
        except OSError as exc:
            self.error = "Cannot listen for Pro DJ Link on port %d (%s). Close other apps that use it, such as rekordbox's own lighting link." % (
                self.port, exc.strerror or exc)
            return False
        sock.settimeout(1.0)
        self.sock = sock
        threading.Thread(target=self._loop, args=(sock,), daemon=True).start()
        if self.status_port:
            self._start_status()
        if self.titles and not self.titles.start():
            self.error = self.titles.error
        return True

    def stop(self):
        if self.titles:
            self.titles.stop()
        for name in ("sock", "status_sock"):
            sock = getattr(self, name)
            setattr(self, name, None)
            if sock:
                try:
                    sock.close()
                except OSError:
                    pass

    def handle(self, data, now=None):
        now = time.monotonic() if now is None else now
        beat = parse_beat_packet(data)
        if not beat:
            return None
        self.devices[beat["player"]] = dict(beat, seen=now)
        if self.player and beat["player"] != self.player:
            return None
        if not self.player:
            # Auto: the tempo master when the players say who it is, else stay
            # with the player we follow while it keeps beating.
            master = self.current_master(now)
            if master is not None and master in self.devices and now - self.devices[master]["seen"] < 2.0:
                if beat["player"] != master:
                    return None
            elif self.following not in (None, beat["player"]) and now - self.last_beat < 2.0:
                return None
        self.following = beat["player"]
        self.last_beat = now
        count = self.counter.tick(beat["beatInBar"], beat["bpm"], now, beat["player"])
        out = {
            "source": "djlink",
            "bpm": beat["bpm"],
            "beat": float(count),
            "at": now,
            "peers": len([d for d in self.devices.values() if now - d["seen"] < 5]),
            "player": beat["player"],
            "playerName": beat["name"],
            "pitch": beat["pitch"],
            "playing": True,
            "master": self.current_master(now),
        }
        if self.titles:
            self.error = self.titles.error
            out["track"] = self.titles.tracks.get(beat["player"])
        self.report(out)
        return out

    def _loop(self, sock):
        while self.sock is sock:
            try:
                data, _ = sock.recvfrom(2048)
            except socket.timeout:
                continue
            except OSError:
                return
            try:
                self.handle(data)
            except (ValueError, IndexError):
                continue


# ── Ableton Link ────────────────────────────────────────────────────────────

def parse_carabiner(line):
    """Parse a Carabiner status line into a dict, or None."""
    m = STATUS_RE.search(line)
    if not m:
        return None
    out = {}
    for key, value in FIELD_RE.findall(m.group(1)):
        try:
            out[key] = float(value)
        except ValueError:
            out[key] = value
    if "bpm" not in out:
        return None
    return out


class CarabinerClient:
    """Talks to Carabiner over TCP. Reports Link tempo and beat, sends tempo changes."""

    def __init__(self, report, host="127.0.0.1", port=CARABINER_PORT, poll=0.25):
        self.report = report
        self.host = host
        self.port = port
        self.poll = poll
        self.sock = None
        self.running = False
        self.error = ""
        self.lock = threading.Lock()

    def start(self):
        self.running = True
        threading.Thread(target=self._loop, daemon=True).start()
        return True

    def stop(self):
        self.running = False
        self._close()

    def _close(self):
        sock, self.sock = self.sock, None
        if sock:
            try:
                sock.close()
            except OSError:
                pass

    def send(self, text):
        with self.lock:
            if not self.sock:
                return False
            try:
                self.sock.sendall((text + "\n").encode("ascii"))
                return True
            except OSError:
                self._close()
                return False

    def set_tempo(self, bpm):
        return self.send("bpm %.3f" % bpm)

    def handle_line(self, line, now=None):
        status = parse_carabiner(line)
        if not status:
            return None
        bpm, beat, peers = status["bpm"], status.get("beat", 0.0), status.get("peers", 0.0)
        # A garbled line (text or a non-finite number where a number belongs) is skipped.
        if not all(isinstance(v, float) and math.isfinite(v) for v in (bpm, beat, peers)):
            return None
        out = {
            "source": "link",
            "bpm": round(bpm, 3),
            "beat": beat,
            "at": time.monotonic() if now is None else now,
            "peers": int(peers),
            "player": None,
            "playing": True,
            "via": "Carabiner",
        }
        self.report(out)
        return out

    def _loop(self):
        while self.running:
            try:
                sock = socket.create_connection((self.host, self.port), timeout=2)
            except OSError:
                self.error = "Carabiner is not running on port %d. Start it, or install LinkPython." % self.port
                time.sleep(2)
                continue
            self.error = ""
            sock.settimeout(self.poll)
            self.sock = sock
            buf = b""
            last_poll = 0.0
            while self.running and self.sock is sock:
                now = time.monotonic()
                if now - last_poll >= self.poll:
                    last_poll = now
                    if not self.send("status"):
                        break
                try:
                    chunk = sock.recv(4096)
                except socket.timeout:
                    continue
                except OSError:
                    break
                if not chunk:
                    break
                buf = (buf + chunk)[-16384:]
                while b"\n" in buf or b"}" in buf:
                    cut = buf.find(b"}")
                    nl = buf.find(b"\n")
                    end = min(i for i in (cut, nl) if i >= 0) + 1
                    line, buf = buf[:end], buf[end:]
                    self.handle_line(line.decode("ascii", "replace"))
            self._close()
            if self.running:
                self.error = "Lost Carabiner. Reconnecting."
                time.sleep(1)


class LinkPythonClient:
    """Native Ableton Link through the LinkPython module (``import link``)."""

    def __init__(self, report, module, quantum=4, rate=0.05):
        self.report = report
        self.module = module
        self.quantum = quantum
        self.rate = rate
        self.link = None
        self.running = False
        self.error = ""

    def start(self):
        try:
            self.link = self.module.Link(120.0)
            self.link.enabled = True
            try:
                self.link.startStopSyncEnabled = True
            except AttributeError:
                pass
        except Exception as exc:  # The native module can fail in many ways.
            self.error = "Ableton Link could not start: %s" % exc
            return False
        self.running = True
        threading.Thread(target=self._loop, daemon=True).start()
        return True

    def stop(self):
        self.running = False
        if self.link:
            try:
                self.link.enabled = False
            except Exception:
                pass

    def set_tempo(self, bpm):
        if not self.link:
            return False
        try:
            state = self.link.captureSessionState()
            state.setTempo(float(bpm), self.link.clock().micros())
            self.link.commitSessionState(state)
            return True
        except Exception:
            return False

    def sample(self):
        state = self.link.captureSessionState()
        micros = self.link.clock().micros()
        playing = True
        try:
            playing = bool(state.isPlaying())
        except AttributeError:
            pass
        return {
            "source": "link",
            "bpm": round(state.tempo(), 3),
            "beat": float(state.beatAtTime(micros, self.quantum)),
            "at": time.monotonic(),
            "peers": int(self.link.numPeers()),
            "player": None,
            "playing": playing,
            "via": "LinkPython",
        }

    def _loop(self):
        while self.running:
            try:
                self.report(self.sample())
            except Exception as exc:
                self.error = "Ableton Link: %s" % exc
            time.sleep(self.rate)


LINK_GROUP = "224.76.78.75"
LINK_PORT = 20808
LINK_DISCOVERY = b"_asdp_v\x01"
LINK_MEASURE = b"_link_v\x01"
LINK_ALIVE, LINK_RESPONSE, LINK_BYEBYE = 1, 2, 3
LINK_PING, LINK_PONG = 1, 2


def parse_link_entries(data):
    """Split a Link payload into {key: bytes}. Keys are four ASCII bytes."""
    out = {}
    i = 0
    while i + 8 <= len(data):
        key = data[i:i + 4]
        size = int.from_bytes(data[i + 4:i + 8], "big")
        if i + 8 + size > len(data):
            raise ValueError("truncated Link payload")
        out[key] = data[i + 8:i + 8 + size]
        i += 8 + size
    return out


def parse_link_discovery(data):
    """Return a peer announcement from a Link discovery packet, or None.

    {"type", "ttl", "node", "session", "micros_per_beat", "beat_origin",
    "time_origin", "endpoint"}: beat_origin is in beats and time_origin in
    session (ghost) microseconds; endpoint is the IPv4 measurement address.
    """
    if len(data) < 20 or data[:8] != LINK_DISCOVERY:
        return None
    kind, ttl = data[8], data[9]
    if kind not in (LINK_ALIVE, LINK_RESPONSE, LINK_BYEBYE):
        return None
    out = {"type": kind, "ttl": ttl, "node": data[12:20]}
    if kind == LINK_BYEBYE:
        return out
    entries = parse_link_entries(data[20:])
    timeline, session = entries.get(b"tmln"), entries.get(b"sess")
    if not timeline or len(timeline) < 24 or not session:
        return None
    micros_per_beat = int.from_bytes(timeline[0:8], "big", signed=True)
    if micros_per_beat <= 0:
        return None
    out.update({
        "session": session,
        "micros_per_beat": micros_per_beat,
        "beat_origin": int.from_bytes(timeline[8:16], "big", signed=True) / 1e6,
        "time_origin": int.from_bytes(timeline[16:24], "big", signed=True),
        # As it was sent: microseconds of a beat, millionths of beats, microseconds.
        "line": struct.unpack(">qqq", timeline[:24]),
        "playing": entries.get(b"stst", b""),
        "endpoint": None,
    })
    endpoint = entries.get(b"mep4")
    if endpoint and len(endpoint) >= 6:
        out["endpoint"] = (socket.inet_ntoa(endpoint[0:4]), int.from_bytes(endpoint[4:6], "big"))
    return out


def link_ping(host_micros):
    return LINK_MEASURE + bytes([LINK_PING]) + b"__ht" + (8).to_bytes(4, "big") + host_micros.to_bytes(8, "big", signed=True)


def parse_link_pong(data):
    """Return (session, ghost_micros, echoed_host_micros) from a pong, or None."""
    if len(data) < 9 or data[:8] != LINK_MEASURE or data[8] != LINK_PONG:
        return None
    entries = parse_link_entries(data[9:])
    ghost, host = entries.get(b"__gt"), entries.get(b"__ht")
    if not ghost or not host or len(ghost) < 8 or len(host) < 8:
        return None
    return (entries.get(b"sess", b""), int.from_bytes(ghost[:8], "big", signed=True),
            int.from_bytes(host[:8], "big", signed=True))


def link_beat(peer, ghost_micros):
    """The session timeline's beat at a ghost time."""
    return peer["beat_origin"] + (ghost_micros - peer["time_origin"]) / peer["micros_per_beat"]


def local_ipv4_addresses():
    """This machine's IPv4 addresses, one per network adapter where the OS says so."""
    found = []
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET, socket.SOCK_DGRAM):
            found.append(info[4][0])
    except OSError:
        pass
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("192.0.2.1", 9))  # No packet is sent; this asks for the default route's address.
        found.append(probe.getsockname()[0])
    except OSError:
        pass
    finally:
        probe.close()
    return [a for i, a in enumerate(found) if a not in found[:i] and not a.startswith(("0.", "127."))]


def join_link_group(sock, group, addresses=None):
    """Join the Link multicast group on the default adapter and on every other one.

    A plain join listens only on the adapter of the default route. On a PC with
    a separate show network, VPN or virtual adapters, Link peers on the other
    adapters would go unheard. Link itself announces on every adapter.
    Returns the adapters joined besides the default one.
    """
    sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP,
                    socket.inet_aton(group) + socket.inet_aton("0.0.0.0"))
    joined = []
    for address in local_ipv4_addresses() if addresses is None else addresses:
        try:
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP,
                            socket.inet_aton(group) + socket.inet_aton(address))
            joined.append(address)
        except OSError:
            continue  # Already joined through the default adapter, or the adapter is down.
    return joined


class LinkListener:
    """Built-in Ableton Link follower: needs no extra install.

    It listens to the Link announcements on the local network, measures the
    session clock against one peer and reports the session tempo and beat.
    It only follows: it does not join the session, so it never changes the
    tempo and other apps do not count it as a peer.
    """

    def __init__(self, report, port=LINK_PORT, group=LINK_GROUP, rate=0.05, measure_every=2.0):
        self.report = report
        self.port = port
        self.group = group
        self.rate = rate
        self.measure_every = measure_every
        self.running = False
        self.error = ""
        self.peers = {}
        self.offsets = {}
        self.lock = threading.Lock()
        self.sock = None
        self.measure_sock = None

    @staticmethod
    def host_micros():
        return int(time.monotonic() * 1e6)

    def start(self):
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            if hasattr(socket, "SO_REUSEPORT"):
                try:
                    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
                except OSError:
                    pass
            sock.bind(("", self.port))
            join_link_group(sock, self.group)
            sock.settimeout(0.25)
            measure = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            measure.bind(("0.0.0.0", 0))
            measure.settimeout(0.25)
        except OSError as exc:
            self.error = "Cannot listen for Ableton Link on UDP port %d (%s)." % (self.port, exc)
            return False
        self.sock, self.measure_sock = sock, measure
        self.running = True
        threading.Thread(target=self._listen, daemon=True).start()
        threading.Thread(target=self._measure, daemon=True).start()
        threading.Thread(target=self._loop, daemon=True).start()
        return True

    def stop(self):
        self.running = False
        for sock in (self.sock, self.measure_sock):
            if sock:
                try:
                    sock.close()
                except OSError:
                    pass
        self.sock = self.measure_sock = None

    def set_tempo(self, bpm):
        return False

    def handle(self, data, now=None):
        peer = parse_link_discovery(data)
        if peer is None:
            return None
        now = time.monotonic() if now is None else now
        with self.lock:
            if peer["type"] == LINK_BYEBYE:
                self.peers.pop(peer["node"], None)
            else:
                peer["expires"] = now + max(1, peer["ttl"])
                self.peers[peer["node"]] = peer
        return peer

    def session(self, now=None):
        """The largest session's newest announcement and its peer count."""
        now = time.monotonic() if now is None else now
        with self.lock:
            for node in [n for n, p in self.peers.items() if p["expires"] < now]:
                del self.peers[node]
            groups = {}
            for peer in self.peers.values():
                groups.setdefault(peer["session"], []).append(peer)
        if not groups:
            return None, 0
        members = max(groups.values(), key=len)
        return max(members, key=lambda p: p["expires"]), len(members)

    def add_measurement(self, session, ghost, sent, received):
        # The session clock at the midpoint of the round trip.
        offset = ghost - (sent + received) / 2
        with self.lock:
            samples = self.offsets.setdefault(session, [])
            samples.append(offset)
            del samples[:-15]

    def offset(self, session):
        with self.lock:
            samples = sorted(self.offsets.get(session, []))
        return samples[len(samples) // 2] if samples else None

    def sample(self, now=None):
        peer, count = self.session(now)
        if peer is None:
            return None
        offset = self.offset(peer["session"])
        if offset is None:
            return None
        at = time.monotonic() if now is None else now
        ghost = at * 1e6 + offset
        return {
            "source": "link",
            "bpm": round(60e6 / peer["micros_per_beat"], 3),
            "beat": link_beat(peer, ghost),
            "at": at,
            "peers": count,
            "player": None,
            "playing": True,
            "via": "built-in",
        }

    def _listen(self):
        sock = self.sock  # stop() clears the attribute while this thread may still be reading.
        while self.running and sock is not None:
            try:
                data, _ = sock.recvfrom(2048)
            except socket.timeout:
                continue
            except OSError:
                return
            try:
                self.handle(data)
            except (ValueError, IndexError):
                continue

    def _measure(self):
        last = 0.0
        measure_sock = self.measure_sock
        while self.running and measure_sock is not None:
            peer, _ = self.session()
            now = time.monotonic()
            if peer is None or not peer.get("endpoint"):
                time.sleep(0.1)
                continue
            known = self.offset(peer["session"]) is not None
            if known and now - last < self.measure_every:
                time.sleep(0.05)
                continue
            last = now
            for _ in range(5):
                sent = self.host_micros()
                try:
                    measure_sock.sendto(link_ping(sent), peer["endpoint"])
                    data, _ = measure_sock.recvfrom(2048)
                except socket.timeout:
                    continue
                except OSError:
                    return
                received = self.host_micros()
                pong = parse_link_pong(data)
                if pong and pong[2] == sent and pong[0] in (b"", peer["session"]):
                    self.add_measurement(peer["session"], pong[1], sent, received)
            if self.offset(peer["session"]) is None:
                self.error = "Ableton Link peers were found but did not answer clock requests."
            else:
                self.error = ""

    def _loop(self):
        while self.running:
            try:
                out = self.sample()
            except Exception as exc:
                self.error = "Ableton Link: %s" % exc
                out = None
            if out:
                self.report(out)
            time.sleep(self.rate)


def link_sockets(addresses=None):
    """{socket: address}: one for each network adapter, to announce on and be asked at."""
    socks = {}
    for address in [*(local_ipv4_addresses() if addresses is None else addresses), "127.0.0.1"]:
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


def link_entry(key, value):
    return key + struct.pack(">I", len(value)) + value


class LinkPeer(LinkListener):
    """Follows a Link session like LinkListener until the studio sets a tempo. Then it joins
    the session, or begins one when there is none, and other apps count it as a peer.

    All peers announce the tempo they know. The one whose tempo began at the latest beat is
    right, and everybody takes it over. Of two sessions, the one whose clock is older stays."""

    ANNOUNCE_SECONDS = 0.25
    SAME_AGE = 500_000

    def __init__(self, report, addresses=None, **options):
        super().__init__(report, **options)
        self.addresses = addresses
        self.node = os.urandom(8)
        self.joined = None  # The session, once this is a member of it.
        self.line = (500_000, 0, 0)
        self.playing = bytes(17)
        self.news = False

    def handle(self, data, now=None):
        if data[12:20] == self.node:
            return None
        peer = super().handle(data, now)
        if peer and self.joined and peer.get("session") == self.joined:
            with self.lock:
                if peer["line"][1] > self.line[1]:
                    self.line, self.news = peer["line"], True
                # Start and stop are passed on as they are; the newest one counts.
                if len(peer["playing"]) == 17 and peer["playing"][9:] > self.playing[9:]:
                    self.playing = peer["playing"]
        return peer

    def session(self, now=None):
        """The peer whose clock is to be read next, and how many share this one's session."""
        if not self.joined:
            return super().session(now)
        super().session(now)  # Forgets peers that are gone.
        with self.lock:
            peers = list(self.peers.values())
        ours = [p for p in peers if p["session"] == self.joined]
        others = [p for p in peers if p["session"] != self.joined]
        return next(iter(others or ours), None), len(ours)

    def _choose(self):
        """Moves to another session when that one is older. Every peer decides the same way."""
        with self.lock:
            others = {p["session"]: p for p in self.peers.values() if p["session"] != self.joined}
        here = self.offset(self.joined)
        for session in others:
            there = self.offset(session)
            if there is None:
                continue
            older = there - here
            if older > self.SAME_AGE or (abs(older) < self.SAME_AGE and session < self.joined):
                with self.lock:
                    self.joined = session
                    self.line = max((p["line"] for p in self.peers.values() if p["session"] == session), key=lambda v: v[1], default=self.line)
                    self.playing, self.news = others[session]["playing"].ljust(17, b"\0")[:17], True
                return

    def set_tempo(self, bpm):
        if not self.running:
            return False
        micros = self.host_micros()
        if not self.joined:
            peer, _ = self.session()
            if peer:
                if self.offset(peer["session"]) is None:
                    return False  # Its clock is not known yet.
                with self.lock:
                    members = [p for p in self.peers.values() if p["session"] == peer["session"]] or [peer]
                line = max((p["line"] for p in members), key=lambda v: v[1])
                playing = max((p["playing"] for p in members if len(p["playing"]) == 17), key=lambda v: v[9:], default=bytes(17))
                session = peer["session"]
            else:
                session, line, playing = self.node, (round(60e6 / bpm), 0, 0), bytes(17)
                with self.lock:
                    self.offsets[session] = [-micros]
            with self.lock:
                self.line, self.playing, self.joined = line, playing, session
            threading.Thread(target=self._belong, daemon=True).start()
        ghost = round(micros + self.offset(self.joined))
        with self.lock:
            length, beat, since = self.line
            # The beat goes on where it is; only its length changes.
            self.line = (round(60e6 / bpm), max(beat + round((ghost - since) * 1e6 / length), beat + 1), ghost)
            self.news = True
        return True

    def sample(self, now=None):
        if not self.joined:
            return super().sample(now)
        self._choose()
        _, count = self.session()
        at = time.monotonic() if now is None else now
        with self.lock:
            length, beat, since = self.line
        ghost = at * 1e6 + self.offset(self.joined)
        return {"source": "link", "bpm": round(60e6 / length, 3), "beat": beat / 1e6 + (ghost - since) / length, "at": at,
                "peers": count, "player": None, "playing": True, "via": "built-in"}

    def _belong(self):
        """Announces this peer and lets others read the session clock from it."""
        socks = link_sockets(self.addresses)
        told = 0.0
        try:
            while self.running:
                now = time.monotonic()
                if now - told > self.ANNOUNCE_SECONDS or (self.news and now - told > 0.05):
                    told = now
                    self._announce(socks)
                for sock in select.select(list(socks), [], [], 0.02)[0] if socks else time.sleep(0.05) or ():
                    try:
                        data, sender = sock.recvfrom(2048)
                    except OSError:
                        continue
                    if data[:8] == LINK_MEASURE and 8 < len(data) <= 64 and data[8] == LINK_PING:
                        clock = round(self.host_micros() + self.offset(self.joined)).to_bytes(8, "big", signed=True)
                        self._tell(sock, LINK_MEASURE + bytes([LINK_PONG]) + link_entry(b"sess", self.joined) + link_entry(b"__gt", clock) + data[9:], sender)
        finally:
            for sock in socks:
                self._tell(sock, LINK_DISCOVERY + bytes([LINK_BYEBYE, 0, 0, 0]) + self.node, (self.group, self.port))
                sock.close()

    def _announce(self, socks):
        with self.lock:
            self.news = False
            about = (link_entry(b"tmln", struct.pack(">qqq", *self.line)) + link_entry(b"sess", self.joined) + link_entry(b"stst", self.playing))
        for sock, address in socks.items():
            here = socket.inet_aton(address) + struct.pack(">H", sock.getsockname()[1])
            self._tell(sock, LINK_DISCOVERY + bytes([LINK_ALIVE, 5, 0, 0]) + self.node + about + link_entry(b"mep4", here), (self.group, self.port))

    @staticmethod
    def _tell(sock, data, to):
        try:
            sock.sendto(data, to)
        except OSError:
            pass  # An adapter that is down, or a peer that has just gone.


def carabiner_running(port=CARABINER_PORT, host="127.0.0.1"):
    """True when Carabiner answers on its TCP port, so tempo changes can be sent."""
    try:
        socket.create_connection((host, port), timeout=0.3).close()
        return True
    except OSError:
        return False


def load_link_module():
    try:
        import link  # type: ignore
        if hasattr(link, "Link"):
            return link
    except Exception:
        pass
    return None


class TempoSync:
    """Owns whichever follower the studio asked for and keeps the latest report."""

    def __init__(self, on_report, link_module=None, carabiner_port=CARABINER_PORT, djlink_port=PRODJLINK_PORT,
                 djlink_status_port=PRODJLINK_STATUS_PORT, link_port=LINK_PORT, stagelinq_port=STAGELINQ_PORT, os2l_port=OS2L_PORT,
                 tcnet_ports=(TCNET_PORT, TCNET_TIME_PORT), on_command=lambda cmd: None, on_clock=lambda code: None, addresses=lambda: [], link_library=None):
        self.on_report = on_report
        self.os2l_port, self.tcnet_ports = os2l_port, tcnet_ports
        self.on_command, self.on_clock, self.addresses = on_command, on_clock, addresses
        self.clock = "off"
        self.link_library = bool(legacy.env("LINK_LIBRARY", "")) if link_library is None else link_library
        self.link_module = link_module if link_module is not None else load_link_module() if self.link_library else None
        self.carabiner_port = carabiner_port
        self.link_port = link_port
        self.djlink_port = djlink_port
        self.stagelinq_port = stagelinq_port
        self.djlink_status_port = djlink_status_port
        self.mode = "off"
        self.player = 0
        self.titles = False
        self.follower = None
        self.latest = None

    def _report(self, data):
        self.latest = data
        self.on_report(data)

    def configure(self, mode, player=0, titles=False, clock="off"):
        """Switches follower. Returns True when the follower changed."""
        mode = mode if mode in ("off", "link", "djlink", "stagelinq", "os2l", "tcnet") else "off"
        player = player if isinstance(player, int) and 0 <= player <= 8 else 0
        titles = titles is True and mode == "djlink"
        clock = clock if mode == "tcnet" and clock in ("layer", "track") else "off"
        if mode == self.mode and player == self.player and titles == self.titles and clock == self.clock and (self.follower or mode == "off"):
            return False
        self.stop()
        self.mode, self.player, self.titles, self.clock = mode, player, titles, clock
        if mode == "link":
            if self.link_module:
                self.follower = LinkPythonClient(self._report, self.link_module)
            elif self.link_library and carabiner_running(self.carabiner_port):
                self.follower = CarabinerClient(self._report, port=self.carabiner_port)
            else:
                self.follower = LinkPeer(self._report, port=self.link_port)
        elif mode == "djlink":
            self.follower = ProDjLinkFollower(self._report, player, port=self.djlink_port,
                                              status_port=self.djlink_status_port, titles=TitleReader() if titles else None)
        elif mode == "stagelinq":
            self.follower = StagelinqFollower(self._report, player, port=self.stagelinq_port)
        elif mode == "os2l":
            self.follower = Os2lServer(self._report, self.on_command, self.addresses, port=self.os2l_port)
        elif mode == "tcnet":
            self.follower = TcnetFollower(self._report, player, clock, self.on_clock, *self.tcnet_ports)
        if self.follower:
            self.follower.start()
        return True

    def set_tempo(self, bpm):
        if self.mode == "link" and self.follower and hasattr(self.follower, "set_tempo"):
            return self.follower.set_tempo(bpm)
        return False

    def stop(self):
        if self.follower:
            self.follower.stop()
        self.follower = None
        self.latest = None

    def info(self):
        f = self.follower
        via = ""
        if self.mode == "link":
            via = {LinkPythonClient: "LinkPython", CarabinerClient: "Carabiner", LinkPeer: "built-in"}.get(type(f), "")
        latest = self.latest
        fresh = latest is not None and time.monotonic() - latest["at"] < 3
        out = {
            "mode": self.mode,
            "via": via,
            "error": getattr(f, "error", "") if f else "",
            "connected": bool(fresh),
            "bpm": latest["bpm"] if fresh else None,
            "peers": latest["peers"] if fresh else 0,
            "player": latest.get("player") if fresh else None,
        }
        if self.mode in ("djlink", "stagelinq", "os2l", "tcnet") and f:
            now = time.monotonic()
            out["devices"] = sorted(
                ({"player": d["player"], "name": d["name"], "bpm": d["bpm"]} for d in list(f.devices.values()) if now - d["seen"] < 5),
                key=lambda d: d["player"])
            out["master"] = f.current_master(time.monotonic())
        if self.mode == "os2l" and f:
            out["port"], out["note"], out["devices"] = f.port, f.note, [{"player": n, "name": d["name"], "bpm": d["bpm"]} for n, d in f.devices.items()]
        if fresh and latest.get("track"):
            out["track"] = {k: latest["track"].get(k) or "" for k in ("title", "artist")}
        return out
