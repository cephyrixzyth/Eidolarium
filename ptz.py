"""PTZ cameras over the network with VISCA: Sony's VISCA over IP (UDP 52381) and
plain VISCA over TCP (5678), which PTZOptics and most other makers use."""
import itertools
import socket
import struct
import threading
import time

PORTS = {"udp": 52381, "tcp": 5678}
ERRORS = {0x01: "The camera did not understand.", 0x02: "The camera did not understand.", 0x03: "The camera is busy.",
          0x04: "The command was cancelled.", 0x41: "The camera cannot do that now. Is it on?"}
_sequence = {}
_lock = threading.Lock()


def visca_command(command, data):
    """The VISCA message for a command, or None. Speeds run from -1 to 1."""
    def number(key, low, high):
        v = data.get(key)
        return min(high, max(low, float(v))) if isinstance(v, (int, float)) and not isinstance(v, bool) and v == v else 0.0
    if command in ("recall", "store"):
        preset = data.get("preset")
        if type(preset) is not int or not 1 <= preset <= 128:
            return None
        body = bytes((0x04, 0x3F, 0x02 if command == "recall" else 0x01, preset - 1))
    elif command == "move":
        pan, tilt = number("pan", -1, 1), number("tilt", -1, 1)
        way = lambda v, low, high: 3 if v == 0 else low if v < 0 else high
        body = bytes((0x06, 0x01, max(1, round(abs(pan) * 0x18)), max(1, round(abs(tilt) * 0x14)), way(pan, 1, 2), way(tilt, 2, 1)))
    elif command == "zoom":
        speed = number("speed", -1, 1)
        body = bytes((0x04, 0x07, 0 if speed == 0 else (0x20 if speed > 0 else 0x30) | round(abs(speed) * 7)))
    elif command in ("home", "powerOn", "powerOff", "autofocus"):
        body = {"home": b"\x06\x04", "powerOn": b"\x04\x00\x02", "powerOff": b"\x04\x00\x03", "autofocus": b"\x04\x38\x02"}[command]
    else:
        return None
    return b"\x81\x01" + body + b"\xff"


def describe(reply):
    """None while the camera is only saying that it heard; else (ok, words)."""
    if len(reply) >= 3 and reply[1] & 0xF0 == 0x60:
        return False, ERRORS.get(reply[2], "The camera refused (code %02X)." % reply[2])
    if len(reply) >= 2 and reply[1] & 0xF0 in (0x40, 0x50):
        return True, "Done."
    return None


def send(host, command, data, transport="udp", port=None, timeout=1.5):
    """Sends one command and waits for the camera to take it. Returns {"ok", "message"}."""
    message = visca_command(command, data)
    if message is None:
        return {"ok": False, "message": "Unknown camera command."}
    transport = transport if transport in PORTS else "udp"
    port = port if type(port) is int and 0 < port < 65536 else PORTS[transport]
    try:
        if transport == "tcp":
            with socket.create_connection((host, port), timeout=timeout) as s:
                s.sendall(message)
                buffer = b""
                while True:
                    part = s.recv(64)
                    if not part:
                        break
                    buffer += part
                    while b"\xff" in buffer:
                        reply, buffer = buffer.split(b"\xff", 1)
                        result = describe(reply)
                        if result:
                            return {"ok": result[0], "message": result[1]}
        else:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.settimeout(timeout)
                s.connect((host, port))
                with _lock:
                    first = (host, port) not in _sequence
                    counter = _sequence.setdefault((host, port), itertools.count(1))
                    number = next(counter) & 0xFFFFFFFF
                if first:
                    # Starts the camera's own count of our messages again.
                    s.send(struct.pack(">HHI", 0x0200, 1, 0) + b"\x01")
                    # Some firewalls lose the second of two packets sent back to back.
                    time.sleep(0.05)
                s.send(struct.pack(">HHI", 0x0100, len(message), number) + message)
                while True:
                    reply = s.recv(64)
                    result = describe(reply[8:]) if reply[:2] == b"\x01\x11" else None
                    if result:
                        return {"ok": result[0], "message": result[1]}
    except OSError as exc:
        with _lock:
            _sequence.pop((host, port), None)
        return {"ok": False, "message": "No answer from the camera at %s:%d (%s)." % (host, port, exc.strerror or exc.__class__.__name__)}
    return {"ok": False, "message": "The camera closed the connection."}
