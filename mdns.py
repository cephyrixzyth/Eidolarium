"""Tells other programs on the network where a service of the studio is, the way
Bonjour does (multicast DNS). Standard library only; it answers for one service."""
import socket
import struct
import threading
import time

GROUP, PORT = "224.0.0.251", 5353
A, PTR, TXT, SRV, ANY = 1, 12, 16, 33, 255
TTL = 120


def name_bytes(name):
    return b"".join(bytes([len(p)]) + p for p in (part.encode()[:63] for part in name.strip(".").split("."))) + b"\0"


def read_name(data, at):
    """(name in lower case, where the next field begins); ValueError for a broken one."""
    parts, end, hops = [], None, 0
    while True:
        if at >= len(data):
            raise ValueError("cut short")
        n = data[at]
        if n & 0xC0 == 0xC0:
            if at + 1 >= len(data) or hops > 20:
                raise ValueError("bad pointer")
            end = at + 2 if end is None else end
            at, hops = (n & 0x3F) << 8 | data[at + 1], hops + 1
        elif n == 0:
            return ".".join(parts).lower(), at + 1 if end is None else end
        else:
            parts.append(data[at + 1:at + 1 + n].decode("utf-8", "replace"))
            at += 1 + n


def questions(data):
    """[(name, type)] asked by a packet; [] for an answer or a broken packet."""
    try:
        _, flags, count = struct.unpack(">HHH", data[:6])
        if flags & 0x8000:
            return []
        out, at = [], 12
        for _ in range(min(count, 50)):
            name, at = read_name(data, at)
            out.append((name, struct.unpack(">H", data[at:at + 2])[0]))
            at += 4
        return out
    except (ValueError, struct.error):
        return []


def record(name, kind, body, ttl=TTL):
    # The top bit of the class says that this answer replaces older ones; a PTR is shared.
    return name_bytes(name) + struct.pack(">HHIH", kind, 1 if kind == PTR else 0x8001, ttl, len(body)) + body


class Announcer:
    """Announces e.g. ("_os2l._tcp", "Eidolarium", 9996) until stop()."""

    def __init__(self, service, title, port, addresses, group=GROUP, mdns_port=PORT):
        self.kind = service + ".local"
        self.instance = title.replace(".", " ") + "." + self.kind
        self.host = title.replace(".", "-").replace(" ", "-") + "-" + str(port) + ".local"
        self.port, self.addresses, self.group, self.mdns_port = port, addresses, group, mdns_port
        self.sock = None

    def packet(self, ttl=TTL):
        answers = [record(self.kind, PTR, name_bytes(self.instance), ttl),
                   record(self.instance, SRV, struct.pack(">HHH", 0, 0, self.port) + name_bytes(self.host), ttl),
                   record(self.instance, TXT, b"\0", ttl)]
        answers += [record(self.host, A, socket.inet_aton(a), ttl) for a in self.addresses()[:8]]
        return struct.pack(">HHHHHH", 0, 0x8400, 0, len(answers), 0, 0) + b"".join(answers)

    def wanted(self, data):
        mine = {self.kind.lower(): (PTR, ANY), self.instance.lower(): (SRV, TXT, ANY), self.host.lower(): (A, ANY)}
        return any(kind in mine.get(name, ()) for name, kind in questions(data))

    def start(self):
        """Returns "" or why programs will not find the studio by themselves."""
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            if hasattr(socket, "SO_REUSEPORT"):
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
            sock.bind(("", self.mdns_port))
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 255)
            joined = 0
            for address in ["0.0.0.0", *self.addresses()]:
                try:
                    sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, socket.inet_aton(self.group) + socket.inet_aton(address))
                    joined += 1
                except OSError:
                    pass  # The same card twice, or one that is down.
            if not joined:
                raise OSError("no network")
        except OSError as exc:
            sock.close()
            return "Other programs cannot find the studio by themselves (%s)." % (exc.strerror or exc)
        sock.settimeout(1)
        self.sock = sock
        threading.Thread(target=self._loop, args=(sock,), daemon=True).start()
        return ""

    def _say(self, sock, ttl=TTL):
        try:
            packet = self.packet(ttl)
        except OSError:
            return
        for address in self.addresses() or ["0.0.0.0"]:
            try:
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(address))
                sock.sendto(packet, (self.group, self.mdns_port))
            except OSError:
                pass

    def _loop(self, sock):
        started, said = time.monotonic(), []
        while self.sock is sock:
            age = time.monotonic() - started
            # Three announcements at the start; after those only answers.
            if len(said) < 3 and age >= len(said):
                said.append(age)
                self._say(sock)
            try:
                data, _ = sock.recvfrom(9000)
            except socket.timeout:
                continue
            except OSError:
                return
            if self.wanted(data):
                self._say(sock)

    def stop(self):
        sock, self.sock = self.sock, None
        if sock:
            self._say(sock, 0)  # Gone.
            sock.close()
