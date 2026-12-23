"""Projectors that speak their maker's own network protocol, for what PJ-Link leaves
out: light level, and models without PJ-Link. Every maker's answers are turned into
PJ-Link's, so the rest of the studio treats all projectors alike. Also plain text or
hex commands to any other device (switchers, screens, relays) over TCP or UDP."""
import hashlib
import json
import re
import socket

PORTS = {"epson": 3629, "panasonic": 1024, "sony": 53595, "nec": 7142, "christie": 3002, "barco": 9090}
STATES = {"0": "Standby", "1": "On", "2": "Cooling down", "3": "Warming up"}
COMMANDS = ("powerOn", "powerOff", "shutterClose", "shutterOpen", "power", "errors", "lamp", "setInput", "light")
UNSUPPORTED = "This control protocol has no such command. PJ-Link may have it."


class Refused(Exception):
    """The projector answered, and said no."""


class Line:
    """A connection read piece by piece up to an ending."""

    def __init__(self, sock):
        self.sock, self.rest = sock, b""

    def write(self, data):
        self.sock.sendall(data)

    def _more(self):
        part = self.sock.recv(4096)
        if not part:
            raise OSError("it closed the connection")
        self.rest += part
        if len(self.rest) > 65536:
            raise OSError("its answer is too long")

    def until(self, *ends):
        while True:
            at = min((i + len(e) for e in ends for i in [self.rest.find(e)] if i >= 0), default=0)
            if at:
                out, self.rest = self.rest[:at], self.rest[at:]
                return out.decode("latin-1").strip()
            self._more()

    def exactly(self, n):
        while len(self.rest) < n:
            self._more()
        out, self.rest = self.rest[:n], self.rest[n:]
        return out


def epson(line, command, value, password):
    """ESC/VP21 over ESC/VP.net."""
    secret = password.encode("ascii", "replace")[:16]
    line.write(b"ESC/VP.net\x10\x03\0\0\0" + (b"\1\1\1" + secret.ljust(16, b"\0") if secret else b"\0"))
    head = line.exactly(16)
    if head[:10] != b"ESC/VP.net":
        raise OSError("it does not speak ESC/VP.net")
    line.exactly(18 * head[15])
    if head[14] != 0x20:
        raise Refused({0x41: "It needs its network password.", 0x43: "The password is wrong.", 0x53: "It is busy with another controller."}.get(head[14], "It refused the connection (code %02X)." % head[14]))
    text = {"powerOn": "PWR ON", "powerOff": "PWR OFF", "shutterClose": "MUTE ON", "shutterOpen": "MUTE OFF",
            "power": "PWR?", "errors": "ERR?", "lamp": "LAMP?"}.get(command)
    if command == "setInput":
        text = "SOURCE " + value
    elif command == "light":
        text = "LUMLEVEL %d" % round(value * 255 / 100)
    line.write(text.encode("ascii") + b"\r")
    # It answers with a colon when it is done, which for power can take a while.
    answer = line.until(b":").rstrip(":").strip()
    if answer.startswith("ERR") and "=" not in answer:
        raise Refused("It cannot do that now. Is it on?")
    got = answer.partition("=")[2].split("\r")[0].strip()
    if command == "power":
        return {"00": "0", "01": "1", "02": "3", "03": "2", "04": "0", "05": "0", "09": "0"}.get(got, got)
    if command == "errors":
        return "No errors" if got == "00" else "Error code " + got
    return "Lamp hours: " + got if command == "lamp" else "OK"


def panasonic(line, command, value, password):
    text = {"powerOn": "PON", "powerOff": "POF", "shutterClose": "OSH:1", "shutterOpen": "OSH:0", "power": "Q$S", "lamp": "Q$L:1"}.get(command)
    if command == "setInput":
        text = "IIS:" + value
    if text is None:
        return None
    greeting = line.until(b"\r").split()
    if greeting[:1] != ["NTCONTROL"]:
        raise OSError("it does not speak Panasonic's protocol")
    token = ""
    if greeting[1:2] == ["1"] and len(greeting) > 2:
        user, _, word = password.rpartition(":")
        token = hashlib.md5(("%s:%s:%s" % (user or "admin1", word, greeting[2])).encode()).hexdigest()
    line.write((token + "00" + text + "\r").encode("ascii"))
    answer = line.until(b"\r")
    if "ERRA" in answer:
        raise Refused("The password is wrong. Type it as name:password if the name is not admin1.")
    if answer.startswith("ER") or answer[2:].startswith("ER"):
        raise Refused("It cannot do that now. Is it on?" if "ERR3" in answer or "ERR4" in answer or "ER401" in answer else "This model does not know that command.")
    got = answer[2:]
    if command == "power":
        return {"0": "0", "1": "3", "2": "1", "3": "2"}.get(got[-1:], got)
    return "Lamp hours: " + (got.lstrip("0") or "0") if command == "lamp" else "OK"


def sony(line, command, value, password):
    """ADCP."""
    text = {"powerOn": 'power "on"', "powerOff": 'power "off"', "shutterClose": 'blank "on"', "shutterOpen": 'blank "off"',
            "power": "power_status ?", "errors": "error ?", "lamp": "timer ?"}.get(command)
    if command == "setInput":
        text = 'input "%s"' % value
    elif command == "light":
        text = "light_output_val %d" % value
    greeting = line.until(b"\n")
    if greeting != "NOKEY":
        line.write(hashlib.sha256((greeting + password).encode()).hexdigest().encode() + b"\r\n")
        if line.until(b"\n").lower() != "ok":
            raise Refused("The password is wrong.")
    line.write(text.encode("ascii") + b"\r\n")
    answer = line.until(b"\n")
    if answer.startswith("err_"):
        raise Refused("It cannot do that now. Is it on?" if answer == "err_inactive" else "This model does not know that command (%s)." % answer)
    if command == "power":
        return {"standby": "0", "startup": "3", "on": "1", "cooling1": "2", "cooling2": "2", "saving_standby": "0"}.get(answer.strip('"'), answer)
    if command == "errors":
        found = [w for w in re.findall(r'"([^"]+)"', answer) if w != "no_err"]
        return ", ".join(found).replace("_", " ") or "No errors"
    if command == "lamp":
        hours = re.findall(r'"light_src"\s*:\s*(\d+)', answer)
        return "Lamp hours: " + ", ".join(hours) if hours else answer
    return "OK"


def nec(line, command, value, password):
    """NEC and Sharp/NEC binary commands."""
    body = {"powerOn": "0200000000", "powerOff": "0201000000", "shutterClose": "0216000000", "shutterOpen": "0217000000",
            "power": "00bf00000102", "errors": "0088000000", "lamp": "03960000020001"}.get(command)
    if command == "setInput":
        body = "020300000201" + value
    if body is None:
        return None
    body = bytes.fromhex(body)
    line.write(body + bytes((sum(body) & 255,)))
    head = line.exactly(5)
    data = line.exactly(head[4] + 1)[:-1]
    if head[0] & 0x80 or (command == "setInput" and data[:1] == b"\xff"):
        raise Refused("It cannot do that now. Is it on?")
    if command == "power":
        # Basic information: byte 2 of the answer is the operation status.
        return {0x00: "0", 0x04: "1", 0x05: "2", 0x06: "0", 0x0F: "0", 0x10: "0"}.get(data[1] if len(data) > 1 else -1, "0")
    if command == "errors":
        return "Fault reported (%s)" % data.hex() if any(data[:4]) else "No errors"
    if command == "lamp":
        return "Lamp hours: %d" % (int.from_bytes(data[2:6], "little") // 3600)
    return "OK"


def christie(line, command, value, password):
    text = {"powerOn": "(PWR1)", "powerOff": "(PWR0)", "shutterClose": "(SHU1)", "shutterOpen": "(SHU0)", "power": "(PWR?)", "errors": None, "lamp": None}.get(command)
    if command == "setInput":
        text = "(SIN+MAIN%s)" % value
    elif command == "light":
        text = "(LPP%d)" % max(1, value)
    if text is None:
        return None
    if command == "power":
        line.write(text.encode("ascii"))
    else:
        # A leading # asks for an echo once the command is done.
        line.write(b"(#" + text[1:].encode("ascii"))
    while True:
        answer = line.until(b")")
        if "ERR" in answer:
            raise Refused("It cannot do that now, or this model does not know that command.")
        if command != "power" or "PWR!" in answer:
            break
    if command == "power":
        code = re.search(r"PWR!(\d+)", answer)
        return {0: "0", 1: "1", 10: "2", 11: "3"}.get(int(code.group(1)) if code else -1, answer)
    return "OK"


def barco(line, command, value, password):
    """Pulse projectors, JSON-RPC."""
    number = 0

    def call(method, params=None):
        nonlocal number
        number += 1
        line.write(json.dumps(dict({"jsonrpc": "2.0", "method": method, "id": number}, **({"params": params} if params else {}))).encode("ascii"))
        reader, text = json.JSONDecoder(), line.rest.decode("utf-8", "replace")
        while True:
            try:
                answer, end = reader.raw_decode(text.lstrip())
            except ValueError:
                line._more()
                text = line.rest.decode("utf-8", "replace")
                continue
            line.rest = text.lstrip()[end:].encode("utf-8")
            text = line.rest.decode("utf-8", "replace")
            if isinstance(answer, dict) and answer.get("id") == number:
                if "error" in answer:
                    raise Refused("It refused: %s." % str((answer["error"] or {}).get("message") or "unknown reason")[:120].rstrip("."))
                return answer.get("result")

    if command in ("errors", "lamp"):
        return None
    if password:
        if not password.isdigit():
            raise Refused("Barco's pin code is a number.")
        call("authenticate", {"code": int(password)})
    if command == "power":
        state = str(call("property.get", {"property": "system.state"}))
        return {"on": "1", "conditioning": "3", "deconditioning": "2"}.get(state, "0" if state in ("ready", "standby", "eco", "boot") else state)
    if command in ("powerOn", "powerOff"):
        call("system.poweron" if command == "powerOn" else "system.poweroff")
    else:
        name, to = {"shutterClose": ("optics.shutter.target", "Closed"), "shutterOpen": ("optics.shutter.target", "Open"),
                    "setInput": ("image.window.main.source", value), "light": ("illumination.sources.laser.power", value)}[command]
        call("property.set", {"property": name, "value": to})
    return "OK"


KINDS = {"epson": epson, "panasonic": panasonic, "sony": sony, "nec": nec, "christie": christie, "barco": barco}
# What an input is called in each protocol.
INPUTS = {"epson": r"[0-9A-Fa-f]{2}", "panasonic": r"[A-Z0-9,-]{2,8}", "sony": r"[a-z0-9_]{1,24}", "nec": r"[0-9A-Fa-f]{2}", "christie": r"\d{1,3}", "barco": r"[\w .+/()-]{1,60}"}


def control(kind, host, command, password="", port=None, value=None, timeout=4.0):
    """Sends one command. Returns {"ok", "reply", "message"} the way PJ-Link does."""
    speak = KINDS.get(kind)
    if not speak or command not in COMMANDS:
        return {"ok": False, "message": "Unknown projector command."}
    if command == "setInput" and not (isinstance(value, str) and re.fullmatch(INPUTS[kind], value)):
        return {"ok": False, "message": "That is not how this maker names an input."}
    if command == "light" and not (isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value <= 100):
        return {"ok": False, "message": "Light level runs from 0 to 100."}
    if command == "light":
        value = round(value)
    port = port if type(port) is int and 0 < port < 65536 else PORTS[kind]
    try:
        with socket.create_connection((host, port), timeout=timeout) as s:
            reply = speak(Line(s), command, value, password if isinstance(password, str) else "")
    except Refused as exc:
        return {"ok": False, "message": str(exc)}
    except (OSError, ValueError, IndexError) as exc:
        return {"ok": False, "message": "No answer from %s:%d (%s)." % (host, port, getattr(exc, "strerror", None) or exc or exc.__class__.__name__)}
    if reply is None:
        return {"ok": False, "message": UNSUPPORTED}
    if command == "power":
        return {"ok": True, "reply": reply, "message": STATES.get(reply, reply)}
    return {"ok": True, "reply": reply, "message": "Done." if reply == "OK" else reply}


# -- Any other device ------------------------------------------------------------

def unescape(text):
    """The bytes of a typed command: \\r, \\n, \\t, \\\\ and \\x1B, or None."""
    out, i = bytearray(), 0
    while i < len(text):
        if text[i] != "\\":
            out += text[i].encode("utf-8")
            i += 1
            continue
        code = text[i + 1:i + 2]
        if code == "x":
            digits = text[i + 2:i + 4]
            if not re.fullmatch(r"[0-9A-Fa-f]{2}", digits):
                return None
            out.append(int(digits, 16))
            i += 4
        elif code in ("r", "n", "t", "\\"):
            out += {"r": b"\r", "n": b"\n", "t": b"\t", "\\": b"\\"}[code]
            i += 2
        else:
            return None
    return bytes(out)


def send_raw(host, port, text, transport="tcp", timeout=2.0):
    """Sends typed text to a device and shows what comes back, if anything does."""
    data = unescape(text) if isinstance(text, str) and 0 < len(text) <= 2000 else None
    if data is None:
        return {"ok": False, "message": "Type a command. Special bytes are written \\r, \\n or \\x1B."}
    if type(port) is not int or not 0 < port < 65536:
        return {"ok": False, "message": "Enter the device's port."}
    try:
        if transport == "udp":
            with socket.socket(socket.getaddrinfo(host, port, type=socket.SOCK_DGRAM)[0][0], socket.SOCK_DGRAM) as s:
                s.connect((host, port))
                s.send(data)
            return {"ok": True, "message": "Sent."}
        with socket.create_connection((host, port), timeout=timeout) as s:
            s.sendall(data)
            s.settimeout(0.6)
            try:
                reply = s.recv(2048)
            except socket.timeout:
                reply = b""
    except (OSError, ValueError) as exc:  # ValueError: a name like 192.168..5
        return {"ok": False, "message": "No answer from %s:%d (%s)." % (host, port, getattr(exc, "strerror", None) or exc)}
    shown = "".join(c if c.isprintable() else " " for c in reply.decode("utf-8", "replace")).strip()
    return {"ok": True, "message": "Sent. It answered: " + shown[:200] if shown else "Sent."}
