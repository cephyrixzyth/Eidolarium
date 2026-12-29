"""Video switchers, recorders and media servers, told what to do in plain words.

ATEM switchers speak a binary protocol over UDP port 9910: a hello, then numbered
packets that each side confirms, holding commands of four letters. vMix (TCP 8099),
HyperDeck recorders (TCP 9993) and CasparCG servers (TCP 5250) take lines of text and
answer each one. Every order gives {"ok", "message"}."""

import re
import socket
import struct
import threading
import time
from urllib.parse import quote, quote_plus

PORTS = {"atem": 9910, "vmix": 8099, "hyperdeck": 9993, "casparcg": 5250}
NAMES = {"atem": "ATEM switcher", "vmix": "vMix", "hyperdeck": "HyperDeck", "casparcg": "CasparCG server"}
IDLE = 300  # seconds a connection to an ATEM is kept after its last order


class Order(ValueError):
    """What is wrong with an order, in words for the person who typed it."""


def on_off(word, yes=("on", "start"), no=("off", "stop")):
    if word in yes:
        return True
    if word in no:
        return False
    raise Order("End it with %s or %s." % (yes[0], no[0]))


def number(text, low, high, what):
    if not re.fullmatch(r"\d{1,5}", text or "") or not low <= int(text) <= high:
        raise Order("%s is a number from %d to %d." % (what, low, high))
    return int(text)


# ── ATEM ──

ATEM_INPUTS = {"black": 0, "bars": 1000, "color 1": 2001, "color 2": 2002, "colour 1": 2001, "colour 2": 2002,
               "media player 1": 3010, "media player 2": 3020, "super source": 6000}
ATEM_HELP = "program 2, preview 3, cut, auto, black, key 1 on, dsk 1 on, dsk 1 auto, aux 1 3, still 4, rate 25, macro 5, macro stop, record start or stream start"


def atem_input(text, names):
    """An input by number, or by the name it has in the switcher."""
    key = " ".join(text.lower().split())
    if re.fullmatch(r"\d{1,5}", key):
        return int(key)
    for where in (names, ATEM_INPUTS):
        if key in where:
            return where[key]
    raise Order("The switcher has no input called %s." % text)


def atem_command(text, names=None):
    """The four letters and the bytes of one order. A second mix effect is named at the end: "cut me 2"."""
    names = {} if names is None else names
    words = " ".join(str(text).split())
    me = re.search(r"\s+me\s+([1-4])$", words, re.I)
    row = int(me.group(1)) - 1 if me else 0
    if me:
        words = words[:me.start()]
    verb, _, rest = words.partition(" ")
    verb, low = verb.lower(), rest.lower()
    if verb in ("program", "preview") and rest:
        return ("CPgI" if verb == "program" else "CPvI"), struct.pack(">BxH", row, atem_input(rest, names))
    if verb in ("cut", "auto", "black") and not rest:
        return {"cut": "DCut", "auto": "DAut", "black": "FtbA"}[verb], bytes((row, 0, 0, 0))
    if verb == "rate":
        return "CTMx", bytes((row, number(rest, 1, 250, "The rate, in frames,"), 0, 0))
    if verb == "key":
        which, _, state = low.partition(" ")
        return "CKOn", bytes((row, number(which, 1, 4, "The keyer") - 1, on_off(state), 0))
    if verb == "dsk":
        which, _, state = low.partition(" ")
        which = number(which, 1, 4, "The downstream keyer") - 1
        return ("DDsA", bytes((0, which, 0, 0))) if state == "auto" else ("CDsL", bytes((which, on_off(state), 0, 0)))
    if verb == "aux":
        which, _, source = rest.partition(" ")
        if not source:
            raise Order("Type aux, its number and an input, such as aux 1 3.")
        return "CAuS", struct.pack(">BBH", 1, number(which, 1, 48, "The aux output") - 1, atem_input(source, names))
    if verb == "still":
        which, _, player = low.partition(" player ")
        return "MPSS", bytes((3, number(player or "1", 1, 4, "The media player") - 1, 1, number(which, 1, 60, "The still") - 1, 0, 0, 0, 0))
    if verb == "macro":
        if low == "stop":
            return "MAct", struct.pack(">HBx", 0xFFFF, 1)
        return "MAct", struct.pack(">HBx", number(rest, 1, 100, "The macro") - 1, 0)
    if verb in ("record", "stream"):
        return ("RcTM" if verb == "record" else "StrR"), bytes((on_off(low, ("start", "on"), ("stop", "off")), 0, 0, 0))
    raise Order("An ATEM knows: " + ATEM_HELP + ".")


class Atem:
    """One switcher. The connection opens with the first order and stays for the next ones."""

    HELLO = bytes.fromhex("101453ab00000000003a00000100000000000000")

    def __init__(self, host, port=PORTS["atem"], clock=time.monotonic):
        self.address = (host, port)
        self.clock = clock
        self.cond = threading.Condition()
        self.sock = None
        self.ready = False
        self.names = {}
        self.confirmed = set()
        self.used = clock()

    def order(self, text, timeout=3.0):
        self.used = self.clock()
        atem_command(text, _AnyName())  # what is wrong with the words needs no switcher
        for fresh in (False, True):
            if not self.open(timeout):
                return {"ok": False, "message": "No ATEM switcher answers at %s." % self.address[0]}
            name, data = atem_command(text, self.names)
            if self.send(name, data):
                return {"ok": True, "message": "Done."}
            # The switcher was off for a moment: once more over a new connection.
            self.close()
        return {"ok": False, "message": "The switcher did not confirm that."}

    def open(self, timeout):
        with self.cond:
            if self.sock is None:
                family, kind, _, _, address = socket.getaddrinfo(*self.address, socket.AF_INET, socket.SOCK_DGRAM)[0]
                sock = socket.socket(family, kind)
                sock.connect(address)
                sock.settimeout(1.0)
                self.sock, self.ready, self.session, self.last, self.next_id = sock, False, 0x53AB, 0, 1
                self.confirmed.clear()
                threading.Thread(target=self.listen, args=(sock,), daemon=True).start()
                sock.send(self.HELLO)
            return self.cond.wait_for(lambda: self.ready or self.sock is None, timeout) and self.ready

    def send(self, name, data):
        with self.cond:
            sock = self.sock
            if sock is None:
                return False
            number_, self.next_id = self.next_id, self.next_id % 0x7FFF + 1
            body = struct.pack(">Hxx4s", len(data) + 8, name.encode()) + data
            packet = struct.pack(">HHHHHH", 0x0800 | len(body) + 12, self.session, 0, 0, 0, number_) + body
            for again in range(4):
                try:
                    sock.send(packet if not again else bytes((packet[0] | 0x20,)) + packet[1:])
                except OSError:
                    return False
                if self.cond.wait_for(lambda: number_ in self.confirmed or self.sock is not sock, 0.3):
                    return number_ in self.confirmed
            return False

    def listen(self, sock):
        heard = self.clock()
        while self.sock is sock:
            try:
                packet = sock.recv(2048)
            except socket.timeout:
                if self.clock() - heard > 5 or self.clock() - self.used > IDLE:
                    break
                continue
            except OSError:
                break
            if len(packet) < 12:
                continue
            heard = self.clock()
            head, session, ack, _, _, number_ = struct.unpack(">HHHHHH", packet[:12])
            flags = head >> 11
            with self.cond:
                self.session = session
                if flags & 2:  # the answer to the hello
                    self.last = number_
                    self.answer(sock, number_)
                    continue
                if flags & 16:
                    # A confirmation covers every packet before it too.
                    self.confirmed.update(range(max(1, ack - 32), ack + 1))
                    self.confirmed = {n for n in self.confirmed if n > ack - 64}
                if flags & 1:
                    if number_ == self.last % 0x7FFF + 1 or number_ == (self.last + 1) % 0x8000:
                        self.last = number_
                        self.read(packet[12:])
                    self.answer(sock, self.last)
                self.cond.notify_all()
        self.close(sock)

    def answer(self, sock, number_):
        try:
            sock.send(struct.pack(">HHHHHH", 0x800C, self.session, number_, 0, 0, 0))
        except OSError:
            pass

    def read(self, body):
        while len(body) >= 8:
            size, name = struct.unpack(">Hxx4s", body[:8])
            if not 8 <= size <= len(body):
                break
            data = body[8:size]
            if name == b"InPr" and len(data) >= 26:
                source = struct.unpack(">H", data[:2])[0]
                for part in (data[2:22], data[22:26]):
                    text = " ".join(part.split(b"\0")[0].decode("utf-8", "replace").lower().split())
                    if text and not text.isdigit():
                        self.names[text] = source
            elif name == b"InCm":  # the end of the first long report
                self.ready = True
            body = body[size:]

    def close(self, sock=None):
        with self.cond:
            if self.sock is None or sock not in (None, self.sock):
                return
            self.sock.close()
            self.sock, self.ready = None, False
            self.cond.notify_all()


class _AnyName(dict):
    def __contains__(self, _):
        return True

    def __getitem__(self, _):
        return 0


# ── vMix ──

VMIX_WORDS = {"cut": "Cut", "black": "FadeToBlack", "record start": "StartRecording", "record stop": "StopRecording",
              "stream start": "StartStreaming", "stream stop": "StopStreaming"}


def vmix_command(text):
    """Plain words, or a function of vMix with its values: SetText Input=3&Value=Hello."""
    words = " ".join(str(text).split())
    low = words.lower()
    if low in VMIX_WORDS:
        return VMIX_WORDS[low]
    m = re.fullmatch(r"fade(?: (\d{1,5}))?", low)
    if m:
        return "Fade Duration=" + (m.group(1) or "1000")
    m = re.fullmatch(r"overlay ([1-8]) (?:(off)|(.+))", words, re.I)
    if m:
        return "OverlayInput%sOut" % m.group(1) if m.group(2) else "OverlayInput%sIn Input=%s" % (m.group(1), quote(m.group(3), safe=""))
    m = re.fullmatch(r"text ([^/]+?) ?/ ?([^:]+?) ?: ?(.*)", words, re.I)
    if m:
        return "SetText Input=%s&SelectedName=%s&Value=%s" % tuple(quote(x, safe="") for x in m.groups())
    m = re.fullmatch(r"(program|preview|play|pause|restart) (.+)", words, re.I)
    if m:
        name = {"program": "CutDirect", "preview": "PreviewInput", "play": "Play", "pause": "Pause", "restart": "Restart"}[m.group(1).lower()]
        return name + " Input=" + quote(m.group(2), safe="")
    m = re.fullmatch(r"([A-Z][A-Za-z0-9]{1,60})(?: (\S.*=.*))?", words)
    if m:
        # Spaces and other letters in the values are written the way of web addresses.
        return m.group(1) + (" " + quote_plus(m.group(2), safe="=&%+,.") if m.group(2) else "")
    raise Order("vMix knows: program 2, preview 3, cut, fade 1000, black, overlay 1 4, overlay 1 off, play 5, pause 5, restart 5, "
                "text 3 / Headline: Hello, record start, stream start, or one of its functions such as SetText Input=3&Value=Hello.")


# ── HyperDeck ──

def hyperdeck_command(text):
    words = " ".join(str(text).split())
    low = words.lower()
    fixed = {"play": "play", "loop": "play: loop: true", "stop": "stop", "record": "record", "next": "goto: clip id: +1", "back": "goto: clip id: -1",
             "first": "goto: clip: start", "last": "goto: clip: end", "preview on": "preview: enable: true", "preview off": "preview: enable: false"}
    if low in fixed:
        return fixed[low]
    m = re.fullmatch(r"record (.+)", words, re.I)
    if m:
        return "record: name: " + m.group(1)[:100]
    m = re.fullmatch(r"(clip|slot) (\d{1,4})", low)
    if m:
        return ("goto: clip id: " if m.group(1) == "clip" else "slot select: slot id: ") + m.group(2)
    m = re.fullmatch(r"speed (-?\d{1,4})", low)
    if m:
        return "play: speed: " + m.group(1)
    if re.fullmatch(r"[a-z ]+: .+", low):
        return words
    raise Order("A HyperDeck knows: play, loop, stop, record, record My show, next, back, first, last, clip 3, slot 2, speed 50, preview on, or a line of its own protocol.")


def casparcg_command(text):
    words = " ".join(str(text).split())
    if not re.match(r"(?i)(LOADBG|LOAD|PLAY|PAUSE|RESUME|STOP|CLEAR|CALL|SWAP|ADD|REMOVE|SET|CG|MIXER|INFO|VERSION|CLS|TLS)\b", words):
        raise Order('CasparCG takes its own commands, such as PLAY 1-10 "INTRO" MIX 25, STOP 1-10 or CG 1-20 ADD 1 "TITLE" 1.')
    return words


# ── Lines of text over TCP ──

def _line(kind, host, port, line, timeout):
    """Sends one line and reads its answer: (went well, what it said)."""
    with socket.create_connection((host, port), timeout=timeout) as sock:
        reader = sock.makefile("rb")
        sock.sendall(line.encode("utf-8") + b"\r\n")
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            got = reader.readline(4096)
            if not got:
                raise OSError("it closed the connection")
            answer = got.decode("utf-8", "replace").strip()
            if kind == "vmix":
                if answer.upper().startswith("FUNCTION "):
                    return not answer.upper().startswith("FUNCTION ER"), answer[9:]
            else:
                m = re.match(r"(\d{3})\b ?(.*)", answer)
                # 5xx of a HyperDeck are greetings and news, not answers.
                if m and not (kind == "hyperdeck" and m.group(1)[0] == "5"):
                    return m.group(1)[0] == "2", m.group(2).rstrip(":")
        raise socket.timeout("it did not answer in time")


_atems = {}
_lock = threading.Lock()
_READERS = {"vmix": vmix_command, "hyperdeck": hyperdeck_command, "casparcg": casparcg_command}


def control(kind, host, port, text, timeout=3.0):
    if kind not in PORTS:
        return {"ok": False, "message": "Choose the kind of device."}
    if not isinstance(text, str) or not 0 < len(text.strip()) <= 2000 or any(ord(c) < 32 for c in text.strip()):
        return {"ok": False, "message": "Type a command on one line."}
    port = port if type(port) is int and 0 < port < 65536 else PORTS[kind]
    try:
        if kind == "atem":
            with _lock:
                atem = _atems.setdefault((host, port), Atem(host, port))
            return atem.order(text, timeout)
        line = _READERS[kind](text)
        ok, said = _line(kind, host, port, "FUNCTION " + line if kind == "vmix" else line, timeout)
        return {"ok": ok, "message": "Done." if ok else "%s answered: %s" % (NAMES[kind], said[:200] or "no")}
    except Order as wrong:
        return {"ok": False, "message": str(wrong)}
    except (OSError, ValueError) as exc:
        return {"ok": False, "message": "No answer from the %s at %s:%d (%s)." % (NAMES[kind], host, port, getattr(exc, "strerror", None) or exc)}
