"""Control bridge for Eidolarium. Standard library only.

The studio page stays in charge of the show. This module relays:
  * commands from OSC, the REST API and the phone remote to the studio,
  * the studio's state to OSC listeners and the phone remote,
  * DMX frames from the studio to Art-Net or sACN lights, OpenRGB or Philips Hue
    (light_devices.py),
  * levels from a lighting desk and positions from tracking systems to the
    studio (desk_input.py),
  * PJ-Link commands from the studio to projectors,
  * tempo from Ableton Link or Pioneer Pro DJ Link to the studio (tempo_sync.py),
  * the program picture from the studio to NDI, Spout or Syphon (video_out.py),
  * NDI video from the network to the studio's live video layers (video_in.py),
  * the same in both directions over Open Media Transport (omt_link.py),
  * Spout and Syphon video from other apps on this machine (share_in.py).

Only the studio page on this computer (loopback, same origin) may change the
configuration, send lights or talk to projectors. In LAN bridge mode (Docker
with host networking, see docs/docker-unraid.md) a signed-in studio page on
another computer may too; sign-in must be on for that mode. The phone remote is
off until the operator turns it on, listens on its own port and needs the PIN.
"""
import collections
import hashlib
import hmac
import http.server
import ipaddress
import json
import math
import os
import pathlib
import re
import secrets
import select
import shutil
import socket
import struct
import threading
import time
import urllib.parse
import uuid

from tempo_sync import TempoSync
from video_out import VideoOut, MAX_WIDTH, MAX_HEIGHT
from video_in import NdiInput
from depth_in import DepthInput
from share_in import share_inputs
from omt_link import OmtInput
from now_playing import Covers, NowPlaying
from desktop_audio import DesktopAudio
from link_audio import LinkAudio
from desk_input import DeskInput
from near_sensors import NearSensors
from live_data import LiveData
from timecode_out import TimecodeOut
from light_devices import WLED_SOUND, Hue, OpenRgb, wled_sound_packet
from hue_stream import AREA, HueStream
import room_lights
import legacy
import laser
import power
import projectors
import switchers
import ptz
import updater
import citp
import tally
import watch
from ai_bridge import Budget, chat
import stem_split
import stream_in
import stream_out
import machine
import studios
import tls_cert
from tls_server import TlsServer
from ai_media import MAX_START, make_picture
from ai_video import MAX_REQUEST, AiVideo, VideoError
from web_page import PageError, WebPages
from media_search import MediaSearch
from accounts import AccountError, device_name
from backups import MAX_RIG
from guests import Guests, Refused
from stream_chat import StreamChat
import site_language
from web_guard import PLAIN_POLICY, send_security_headers
from oscquery import OscQueryServer, build_tree

ROOT = pathlib.Path(__file__).resolve().parent
MAX_BODY = 1 << 20
# What an AI assistant may ask the studio besides sending it commands.
ASK_KINDS = ("diagnostics", "parameters", "preview", "add_shader")
REMOTE_FILES = {
    "control.html": "text/html; charset=utf-8",
    "control.js": "text/javascript",
    "control.css": "text/css",
    "stage.html": "text/html; charset=utf-8",
    "stage-display.js": "text/javascript",
    "stage-display.css": "text/css",
    "prompter.js": "text/javascript",
    **site_language.ASSETS,
    "control-surface.css": "text/css",
    "control-surface.js": "text/javascript",
    "surface-view.js": "text/javascript",
    "xr-remote.js": "text/javascript",
    "xr-stage.js": "text/javascript",
    "stereo-view.js": "text/javascript",
    "xr-intents.js": "text/javascript",
    "xr-controls.js": "text/javascript",
    "xr-hands.js": "text/javascript",
    "xr-room.js": "text/javascript",
    "xr-map-board.js": "text/javascript",
    "mark.svg": "image/svg+xml",
}
TARGET_CHARS = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-")
# Phone sensors, each 0..1: tilt left-right and forward-back, compass heading
# (0 = north, going round clockwise) and the touch pad position.
SENSOR_KEYS = ("tiltX", "tiltY", "compass", "padX", "padY")
MAX_PAINT_POINTS = 64       # in one command from a paint pad
# Phone media drop: photos and videos sent from the phone remote wait here
# until the studio collects them into a clip slot.
PHONE_MEDIA_TYPES = ("image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "video/quicktime")
PHONE_MEDIA_KEEP = 3
# A show package sent from a lead studio to its followers.
SHOW_LIMIT = 512 * 1048576


def phone_media_limit():
    try:
        mb = float(legacy.env("PHONE_MEDIA_MB", "100"))
    except ValueError:
        mb = 100
    return int(max(1, min(mb, 1024)) * 1048576)


# ── Commands ────────────────────────────────────────────────────────────────

def clean_command(cmd):
    """Return a validated command dict, or None. The studio validates again."""
    if not isinstance(cmd, dict):
        return None
    kind = cmd.get("type")
    def ident(x, n=48):
        return isinstance(x, str) and 0 < len(x) <= n and set(x) <= TARGET_CHARS
    def number(x):
        return isinstance(x, (int, float)) and not isinstance(x, bool) and x == x and abs(x) < 1e9
    if kind == "action" and ident(cmd.get("id")):
        return {"type": "action", "id": cmd["id"]}
    if kind == "set" and ident(cmd.get("target")) and number(cmd.get("value")):
        return {"type": "set", "target": cmd["target"], "value": float(cmd["value"]),
                "normalized": bool(cmd.get("normalized", True))}
    if kind == "macro" and isinstance(cmd.get("index"), int) and number(cmd.get("value")):
        return {"type": "macro", "index": cmd["index"], "value": float(cmd["value"])}
    if kind == "cue" and isinstance(cmd.get("index"), int) and 0 <= cmd["index"] < 10000:
        return {"type": "cue", "index": cmd["index"]}
    if kind == "button" and isinstance(cmd.get("name"), str) and 0 < len(cmd["name"].strip()) <= 80:
        # A button of DJ software, by its name.
        return {"type": "button", "name": cmd["name"].strip(), "on": cmd.get("on") is True}
    if kind == "song" and isinstance(cmd.get("index"), int) and 0 <= cmd["index"] < 256:
        return {"type": "song", "index": cmd["index"]}
    if kind == "liveScene" and type(cmd.get("index")) is int and 0 <= cmd["index"] < 10000:
        return {"type": "liveScene", "index": cmd["index"], "name": str(cmd.get("name") or "")[:200]}
    if kind == "stage" and isinstance(cmd.get("text"), str):
        return {"type": "stage", "text": cmd["text"][:200]}
    if kind == "timer" and isinstance(cmd.get("text"), str) and 0 < len(cmd["text"].strip()) <= 60:
        # A stage timer: its name and start, pause, reset, restart, +1:00 or a length.
        return {"type": "timer", "text": cmd["text"].strip()}
    if kind == "scene" and isinstance(cmd.get("id"), str) and 0 < len(cmd["id"]) <= 200:
        return {"type": "scene", "id": cmd["id"]}
    if kind == "text" and isinstance(cmd.get("text"), str) and len(cmd["text"]) <= 400:
        return {"type": "text", "text": cmd["text"]}
    if kind == "overlay":
        # Switches an overlay, counted from 0, or changes one of its texts or scores.
        index, on, field, value = cmd.get("index"), cmd.get("on"), cmd.get("field"), cmd.get("value")
        if type(index) is not int or not 0 <= index < 24:
            return None
        if cmd.get("hit") is True:
            return {"type": "overlay", "index": index, "hit": True}
        if cmd.get("spin") is True:
            return {"type": "overlay", "index": index, "spin": True}
        if field in ("homeScore", "awayScore") and number(value) and 0 <= value <= 999:
            return {"type": "overlay", "index": index, "field": field, "value": int(value)}
        if field in ("text", "title", "subtitle", "home", "away") and isinstance(value, str) and len(value) <= 400:
            return {"type": "overlay", "index": index, "field": field, "value": value}
        return {"type": "overlay", "index": index, "on": on} if field is None and isinstance(on, bool) else None
    if kind == "param":
        # The running scene's parameters by number, from 0; axis for a two-way pad.
        index, axis = cmd.get("index"), cmd.get("axis")
        if isinstance(index, int) and not isinstance(index, bool) and 0 <= index < 1000 \
                and number(cmd.get("value")) and axis in (None, "x", "y"):
            return {"type": "param", "index": index, "value": min(1.0, max(0.0, float(cmd["value"]))), "axis": axis}
        return None
    if kind == "color":
        value = cmd.get("value")
        if ident(cmd.get("target")) and isinstance(value, str) and len(value) == 7 and value[0] == "#" \
                and set(value[1:].lower()) <= set("0123456789abcdef"):
            return {"type": "color", "target": cmd["target"], "value": value.lower()}
        return None
    if kind == "track":
        fields = {k: cmd.get(k) for k in ("title", "artist", "album")}
        if any(v is not None and (not isinstance(v, str) or len(v) > 300) for v in fields.values()):
            return None
        fields = {k: (v or "").strip() for k, v in fields.items()}
        cover = cmd.get("cover")
        if isinstance(cover, str) and re.fullmatch(r"[0-9a-f]{16}", cover):
            fields["cover"] = cover
        return dict(fields, type="track") if fields["title"] or fields["artist"] else None
    if kind == "tempo" and number(cmd.get("bpm")) and 20 <= cmd["bpm"] <= 300:
        return {"type": "tempo", "bpm": float(cmd["bpm"])}
    if kind == "clip":
        # Clip layers: play (or stop, if playing) a slot; slot None stops the
        # layer; layer None stops every layer. Both count from 0. The grid can
        # grow to 32 x 32; the studio reports a layer or slot it does not have.
        layer, slot = cmd.get("layer"), cmd.get("slot")
        def index(x, n):
            return x is None or (isinstance(x, int) and not isinstance(x, bool) and 0 <= x < n)
        # Column launch: {"type": "clip", "column": 2} starts slot 3 on every layer.
        column = cmd.get("column")
        if column is not None:
            return {"type": "clip", "column": column} if index(column, MAX_CLIP_SLOTS) else None
        if index(layer, MAX_CLIP_LAYERS) and index(slot, MAX_CLIP_SLOTS) and not (layer is None and slot is not None):
            # A piece of a clip that is cut into pads (video-kit.js).
            piece = cmd.get("piece")
            if piece is not None:
                return {"type": "clip", "layer": layer, "slot": slot, "piece": piece} if slot is not None and index(piece, MAX_CLIP_PIECES) else None
            return {"type": "clip", "layer": layer, "slot": slot}
        return None
    if kind == "sensor" and isinstance(cmd.get("values"), dict):
        values = {k: min(1.0, max(0.0, float(v))) for k, v in cmd["values"].items()
                  if k in SENSOR_KEYS and number(v)}
        return {"type": "sensor", "values": values} if values else None
    if kind in ("paint", "play"):
        # Touch painting: points are [pointer, x, y, pressure, colour, down].
        # Playing by hand: the same, with 1 where a touch begins and 2 where it ends.
        out = {"type": kind}
        for key in ("on", "clear") if kind == "paint" else ("on", "clear", "record", "hold"):
            if isinstance(cmd.get(key), bool):
                out[key] = cmd[key]
        instrument = cmd.get("instrument")
        if kind == "play" and type(instrument) is int and 0 <= instrument < 100:
            out["instrument"] = instrument
        points = cmd.get("points")
        if isinstance(points, list) and points:
            good = [p for p in points[:MAX_PAINT_POINTS] if isinstance(p, list) and len(p) == 6 and all(number(v) for v in p)
                    and all(isinstance(p[i], int) and abs(p[i]) < 1 << 31 for i in (0, 4, 5))]
            if good:
                out["points"] = [[p[0], *(min(1.0, max(0.0, float(v))) for v in p[1:4]), p[4], p[5]] for p in good]
        return out if len(out) > 1 else None
    if kind == "nudge":
        # Move a projection corner by whole steps of px output pixels; corner None
        # is the corner selected in the studio.
        dx, dy, px, corner = cmd.get("dx"), cmd.get("dy"), cmd.get("px", 1), cmd.get("corner")
        if dx in (-1, 0, 1) and dy in (-1, 0, 1) and (dx or dy) and number(px) and 0 < px <= 50 \
                and (corner is None or corner in (0, 1, 2, 3)) and not isinstance(dx, bool) and not isinstance(dy, bool):
            return {"type": "nudge", "dx": int(dx), "dy": int(dy), "px": float(px), "corner": corner}
        return None
    if kind == "mapping":
        # Projection mapping from a headset: move one point of one shape (0 is the
        # output's own corners, then its surfaces), or add a surface, or change what is worked on.
        op = cmd.get("op")
        if op in ("grid", "undo"):
            return {"type": "mapping", "op": op}
        if op == "raster" and isinstance(cmd.get("on"), bool):
            return {"type": "mapping", "op": op, "on": cmd["on"]}
        if op == "output" and cmd.get("by") in (-1, 1) and not isinstance(cmd["by"], bool):
            return {"type": "mapping", "op": op, "by": int(cmd["by"])}
        points = cmd.get("points")
        if op == "add":
            # A new surface through traced corners.
            if isinstance(points, list) and 3 <= len(points) <= MAX_TRACED \
                    and all(isinstance(p, list) and len(p) == 2 and all(number(v) and -0.5 <= v <= 1.5 for v in p) for p in points):
                return {"type": "mapping", "op": op, "points": [[float(v) for v in p] for p in points]}
            return None
        shape, index, x, y = cmd.get("shape"), cmd.get("index"), cmd.get("x"), cmd.get("y")
        if op == "move" and all(isinstance(n, int) and not isinstance(n, bool) and 0 <= n <= 64 for n in (shape, index)) \
                and number(x) and number(y) and -2 <= x <= 3 and -2 <= y <= 3:
            return {"type": "mapping", "op": op, "shape": shape, "index": index, "x": float(x), "y": float(y),
                    "done": cmd.get("done") is True}
        return None
    if kind == "media":
        mid, name, mime, layer = cmd.get("id"), cmd.get("name"), cmd.get("mime"), cmd.get("layer")
        if isinstance(mid, str) and len(mid) == 16 and set(mid) <= set("0123456789abcdef") \
                and isinstance(name, str) and 0 < len(name) <= 128 and mime in PHONE_MEDIA_TYPES \
                and (layer is None or (isinstance(layer, int) and not isinstance(layer, bool) and 0 <= layer < MAX_CLIP_LAYERS)):
            return {"type": "media", "id": mid, "name": name, "mime": mime, "layer": layer,
                    "show": bool(cmd.get("show", False))}
        return None
    if kind == "beat":
        beat = cmd.get("beat")
        return {"type": "beat", "beat": int(beat) if number(beat) and 0 <= beat < 1e6 else None}
    return None


# ── OSC ─────────────────────────────────────────────────────────────────────

def _osc_string(data, i):
    end = data.index(b"\0", i)
    s = data[i:end].decode("utf-8", "replace")
    return s, (end + 4) & ~3


OSC_BUNDLE_DEPTH = 8


def osc_parse(data, depth=0):
    """Yield (address, args) for a packet, including messages inside bundles."""
    if data.startswith(b"#bundle\0"):
        if depth >= OSC_BUNDLE_DEPTH:
            return  # Real senders nest a level or two; a crafted packet must not exhaust the stack.
        i = 16
        while i + 4 <= len(data):
            (size,) = struct.unpack(">i", data[i:i + 4])
            i += 4
            if size <= 0 or i + size > len(data):
                return
            yield from osc_parse(data[i:i + size], depth + 1)
            i += size
        return
    if not data.startswith(b"/"):
        return
    address, i = _osc_string(data, 0)
    args = []
    if i < len(data) and data[i:i + 1] == b",":
        tags, i = _osc_string(data, i)
        for tag in tags[1:]:
            if tag == "i":
                args.append(struct.unpack(">i", data[i:i + 4])[0]); i += 4
            elif tag == "f":
                args.append(struct.unpack(">f", data[i:i + 4])[0]); i += 4
            elif tag == "d":
                args.append(struct.unpack(">d", data[i:i + 8])[0]); i += 8
            elif tag == "h":
                args.append(struct.unpack(">q", data[i:i + 8])[0]); i += 8
            elif tag == "s":
                s, i = _osc_string(data, i); args.append(s)
            elif tag == "b":
                (n,) = struct.unpack(">i", data[i:i + 4]); i = (i + 4 + n + 3) & ~3
            elif tag == "T":
                args.append(1)
            elif tag == "F":
                args.append(0)
            elif tag in "NI":
                pass
            else:
                break
    yield address, args


def _pad(b):
    return b + b"\0" * (4 - len(b) % 4)


def osc_message(address, *args):
    tags, body = ",", b""
    for a in args:
        if isinstance(a, bool) or isinstance(a, int):
            tags += "i"; body += struct.pack(">i", int(a))
        elif isinstance(a, float):
            tags += "f"; body += struct.pack(">f", a)
        else:
            tags += "s"; body += _pad(str(a).encode("utf-8"))
    return _pad(address.encode("utf-8")) + _pad(tags.encode()) + body


OSC_LOG_SIZE = 12


def osc_arg_text(value):
    """A short printable form of one OSC argument for the monitor."""
    if isinstance(value, bool) or value is None:
        return str(value).lower()
    if isinstance(value, float):
        return ("%.4g" % value) if math.isfinite(value) else str(value)
    if isinstance(value, (bytes, bytearray)):
        return "<%d bytes>" % len(value)
    text = str(value)
    return text if len(text) <= 40 else text[:39] + "…"


# Address families a pattern may reach. Buttons and actions are left out: one stray
# "*" must not press Go, Blackout and everything else at once.
OSC_PATTERN_FAMILIES = ("macro", "param", "set", "raw", "clip")
MAX_OSC_MATCHES = 256


def osc_pattern(part):
    """One part of an OSC address pattern (* ? [a-c] [!a] {one,two}) as a regex, or None."""
    # More stars than this say nothing new and could make matching very slow.
    if part.count("*") > 3 or len(part) > 60:
        return None
    out, i = "", 0
    while i < len(part):
        c = part[i]
        close = part.find({"[": "]", "{": "}"}.get(c, "\0"), i + 1)
        if c == "*":
            out += ".*"
        elif c == "?":
            out += "."
        elif c == "[" and close > 0:
            inside = part[i + 1:close]
            negate = inside.startswith("!")
            body = "".join(ch if ch == "-" else re.escape(ch) for ch in inside[negate:])
            if not body:
                return None
            out += "[" + ("^" if negate else "") + body + "]"
            i = close
        elif c == "{" and close > 0:
            out += "(?:" + "|".join(re.escape(word) for word in part[i + 1:close].split(",")) + ")"
            i = close
        elif c in "[]{}":
            return None
        else:
            out += re.escape(c)
        i += 1
    try:
        return re.compile(out, re.DOTALL)
    except re.error:
        return None  # A range the wrong way round, such as [9-1].


def osc_expand(address, tree):
    """The addresses an OSC pattern stands for. An address without a pattern stands for itself."""
    if not any(c in address for c in "*?[{"):
        return [address]
    parts = [p for p in address.split("/") if p]
    if len(parts) < 3 or parts[0] not in ("eidolarium", legacy.OLD_OSC_ROOT) or parts[1] not in OSC_PATTERN_FAMILIES:
        return []
    found = [("/eidolarium/" + parts[1], (tree["CONTENTS"]["eidolarium"]["CONTENTS"].get(parts[1]) or {}))]
    for part in parts[2:]:
        test = osc_pattern(part)
        if test is None:
            return []
        # "column" launches every layer, so it is reached only by its own name.
        found = [(path + "/" + name, node) for path, parent in found for name, node in parent.get("CONTENTS", {}).items()
                 if test.fullmatch(name) and (name != "column" or part == name)]
    return [path for path, node in found if "TYPE" in node][:MAX_OSC_MATCHES]


def osc_senders(text):
    """The networks named in "Take OSC only from", and what in it is not an address."""
    allowed, wrong = [], []
    for item in re.split(r"[,\s]+", text if isinstance(text, str) else ""):
        if not item:
            continue
        try:
            allowed.append(ipaddress.ip_network(item, strict=False))
        except ValueError:
            wrong.append(item)
    return allowed, wrong


def osc_to_command(address, args):
    """Map an OSC address to a studio command. Buttons fire on values above 0.5."""
    parts = [p for p in address.split("/") if p]
    if not parts or parts[0] not in ("eidolarium", legacy.OLD_OSC_ROOT):
        return None
    parts = parts[1:]
    first = args[0] if args else None
    num = first if isinstance(first, (int, float)) else None
    if isinstance(num, float) and not math.isfinite(num):
        return None  # NaN or infinity from a faulty sender.
    pressed = num is None or num > 0.5
    simple = {"go": "nextCue", "back": "prevCue", "cut": "cutCue", "tap": "tap",
              "blackout": "blackout", "play": "togglePlay", "freeze": "freeze",
              "strobe": "strobe", "autopilot": "autopilot", "fade": "fadeBlack"}
    if len(parts) == 1 and parts[0] in simple:
        return clean_command({"type": "action", "id": simple[parts[0]]}) if pressed else None
    if len(parts) == 2 and parts[0] == "action":
        return clean_command({"type": "action", "id": parts[1]}) if pressed else None
    if len(parts) == 2 and parts[0] == "scene" and parts[1] in ("next", "prev", "random"):
        ids = {"next": "nextScene", "prev": "prevScene", "random": "randomScene"}
        return clean_command({"type": "action", "id": ids[parts[1]]}) if pressed else None
    if parts[:1] == ["cue"]:
        if len(parts) == 2 and parts[1].isdigit():
            return clean_command({"type": "cue", "index": int(parts[1]) - 1}) if pressed else None
        if len(parts) == 1 and num is not None and num >= 1:
            return clean_command({"type": "cue", "index": int(num) - 1})
        return None
    # A scene that starts in Ableton Live: /eidolarium/live/scene 3 "Chorus".
    if parts == ["live", "scene"] and isinstance(first, int) and first >= 1:
        return clean_command({"type": "liveScene", "index": first - 1, "name": args[1] if len(args) > 1 and isinstance(args[1], str) else ""})
    # Songs in the cue list: /eidolarium/song/2, /eidolarium/song/next and /prev.
    if len(parts) == 2 and parts[0] == "song" and pressed:
        if parts[1].isdigit():
            return clean_command({"type": "song", "index": int(parts[1]) - 1})
        ids = {"next": "nextSong", "prev": "prevSong"}
        return clean_command({"type": "action", "id": ids.get(parts[1])})
    if parts == ["stage"] and isinstance(first, str):
        return clean_command({"type": "stage", "text": first})
    # Stage timers: /eidolarium/timer "Talk start", or /eidolarium/timer/start for the first one.
    if parts == ["timer"] and isinstance(first, str):
        return clean_command({"type": "timer", "text": first})
    if len(parts) == 2 and parts[0] == "timer" and pressed:
        return clean_command({"type": "timer", "text": parts[1]})
    if len(parts) == 2 and parts[0] == "macro" and parts[1].isdigit() and num is not None:
        return clean_command({"type": "macro", "index": int(parts[1]) - 1, "value": float(num)})
    if len(parts) == 2 and parts[0] == "set" and num is not None:
        return clean_command({"type": "set", "target": parts[1], "value": float(num), "normalized": True})
    # The running scene's own parameters by number: /eidolarium/param/3 0.5, or
    # /eidolarium/param/3/x and /y for a two-way pad.
    if parts[:1] == ["param"] and len(parts) in (2, 3) and parts[1].isdigit() and num is not None:
        return clean_command({"type": "param", "index": int(parts[1]) - 1, "value": float(num),
                              "axis": parts[2] if len(parts) == 3 else None})
    if len(parts) == 2 and parts[0] == "color" and isinstance(first, str):
        return clean_command({"type": "color", "target": parts[1], "value": first})
    if len(parts) == 2 and parts[0] == "raw" and num is not None:
        return clean_command({"type": "set", "target": parts[1], "value": float(num), "normalized": False})
    if len(parts) in (2, 3) and parts[0] == "overlay" and parts[1].isascii() and parts[1].isdigit():
        index = int(parts[1]) - 1
        if len(parts) == 2:
            return clean_command({"type": "overlay", "index": index, "on": first > 0.5}) if isinstance(first, (int, float)) else None
        if parts[2] in ("hit", "spin"):
            # A button sends 1 when pressed and 0 when let go.
            return clean_command({"type": "overlay", "index": index, parts[2]: True}) if first is None or num is not None and first > 0.5 else None
        return clean_command({"type": "overlay", "index": index, "field": parts[2], "value": first})
    if len(parts) == 1 and parts[0] == "text" and isinstance(first, str):
        return clean_command({"type": "text", "text": first})
    # Now playing, from DJ software or a script: /eidolarium/track "Title" "Artist" "Album".
    if len(parts) == 1 and parts[0] == "track" and args and all(isinstance(a, str) for a in args[:3]):
        return clean_command(dict(zip(("title", "artist", "album"), args[:3]), type="track"))
    # Clip layers: /eidolarium/clip/2/5 plays layer 2 slot 5 (again stops it),
    # /eidolarium/clip/2/stop stops layer 2, /eidolarium/clip/stop stops every layer,
    # /eidolarium/clip/column/3 launches column 3, /eidolarium/clip/2/5/piece/4 plays a piece.
    if parts[:1] == ["clip"] and pressed:
        if len(parts) == 2 and parts[1] == "stop":
            return clean_command({"type": "clip", "layer": None, "slot": None})
        if len(parts) == 3 and parts[1] == "column" and parts[2].isdigit():
            return clean_command({"type": "clip", "column": int(parts[2]) - 1})
        if len(parts) == 3 and parts[1].isdigit():
            layer = int(parts[1]) - 1
            if parts[2] == "stop":
                return clean_command({"type": "clip", "layer": layer, "slot": None})
            if parts[2].isdigit():
                return clean_command({"type": "clip", "layer": layer, "slot": int(parts[2]) - 1})
        if len(parts) == 5 and parts[3] == "piece" and parts[1].isdigit() and parts[2].isdigit() and parts[4].isdigit():
            return clean_command({"type": "clip", "layer": int(parts[1]) - 1, "slot": int(parts[2]) - 1, "piece": int(parts[4]) - 1})
        return None
    # Tempo from DJ software, beat-link-trigger, Mixxx or a DAW: /eidolarium/bpm 128,
    # /eidolarium/beat (a downbeat) or /eidolarium/beat 3 (beat 3 of the bar, counting from 1).
    if len(parts) == 1 and parts[0] == "bpm" and num is not None:
        return clean_command({"type": "tempo", "bpm": float(num)})
    if len(parts) == 1 and parts[0] == "beat":
        if num is None:
            return clean_command({"type": "beat"})
        if isinstance(first, int) and first >= 1:
            return clean_command({"type": "beat", "beat": first - 1})
        return clean_command({"type": "beat"}) if num > 0.5 else None
    return None


def state_messages(state, previous):
    """OSC feedback for every value that changed since the last state."""
    out = []
    def changed(key):
        return state.get(key) != previous.get(key)
    for key, kind in (("scene", str), ("cue", str), ("bpm", float), ("dimmer", float),
                      ("crossfader", float), ("speed", float)):
        if key in state and changed(key) and isinstance(state[key], (str, int, float)):
            out.append(osc_message("/eidolarium/" + key, kind(state[key])))
    for key in ("playing", "blackout", "autopilot", "strobe", "frozen"):
        if key in state and changed(key):
            out.append(osc_message("/eidolarium/" + key, 1 if state[key] else 0))
    track = state.get("track")
    if isinstance(track, dict) and changed("track"):
        out.append(osc_message("/eidolarium/track", *(str(track.get(k) or "") for k in ("title", "artist", "album"))))
    macros = state.get("macros") or []
    old = previous.get("macros") or []
    for i, m in enumerate(macros[:16]):
        value = m.get("value") if isinstance(m, dict) else None
        if isinstance(value, (int, float)) and (i >= len(old) or not isinstance(old[i], dict) or old[i].get("value") != value):
            out.append(osc_message("/eidolarium/macro/%d" % (i + 1), float(value)))
    # Audio levels and the beat count, for lights or AI video tools that follow the music.
    audio = state.get("audio") if isinstance(state.get("audio"), dict) else {}
    old_audio = previous.get("audio") if isinstance(previous.get("audio"), dict) else {}
    for key in AUDIO_FEEDBACK:
        value = audio.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool) and value != old_audio.get(key):
            out.append(osc_message("/eidolarium/audio/" + key, float(value)))
    beat = state.get("beat")
    if isinstance(beat, int) and not isinstance(beat, bool) and changed("beat"):
        out.append(osc_message("/eidolarium/beat", beat))
        # The bar count and the beat inside it (1-based), for tools that count bars.
        per = state.get("beatsPerBar")
        if isinstance(per, int) and not isinstance(per, bool) and 1 <= per <= 16:
            out.append(osc_message("/eidolarium/bar", beat // per + 1))
            out.append(osc_message("/eidolarium/beatInBar", beat % per + 1))
    return out


# The largest clip grid (clip-layers.js MAX_CLIP_LAYERS / MAX_CLIP_SLOTS).
MAX_CLIP_LAYERS = 32
MAX_CLIP_PIECES = 64
MAX_TRACED = 64  # corners of a surface traced from a headset, as in xr-map-board.js
MAX_CLIP_SLOTS = 32
AUDIO_FEEDBACK = ("level", "bass", "mid", "treble", "hit", "kick", "snare", "hat", "sub", "lowMid", "highMid", "air",
                  "percussive", "harmonic", "drums", "bassline", "voice", "guitar", "piano", "rest", "build", "drop", "section")
# Keys that change many times a second; a change in only these does not wake state readers.
LIVE_KEYS = ("audio", "beat", "health")


def without_live(state):
    return {k: v for k, v in state.items() if k not in LIVE_KEYS} if isinstance(state, dict) else state


# ── DMX ─────────────────────────────────────────────────────────────────────

ARTNET_PORT = 6454
SACN_PORT = 5568
SACN_CID = uuid.uuid4().bytes


def parse_artnet_timecode(data):
    """(hours, minutes, seconds, frames, type) of an Art-Net timecode packet, or None.
    Types: 0 is 24 fps, 1 is 25, 2 is 29.97 drop frame and 3 is 30."""
    if len(data) < 19 or data[:8] != b"Art-Net\0" or data[8:10] != b"\x00\x97":
        return None
    frames, seconds, minutes, hours, kind = data[14:19]
    if kind > 3 or hours > 23 or minutes > 59 or seconds > 59 or frames >= (24, 25, 30, 30)[kind]:
        return None
    return hours, minutes, seconds, frames, kind


def artnet_packet(universe, data, sequence=0):
    data = bytes(data[:512])
    if len(data) % 2:
        data += b"\0"
    if len(data) < 2:
        data = data.ljust(2, b"\0")
    return (b"Art-Net\0" + struct.pack("<H", 0x5000) + struct.pack(">H", 14)
            + bytes([sequence & 0xFF, 0]) + struct.pack("<H", universe & 0x7FFF)
            + struct.pack(">H", len(data)) + data)


DDP_PORT = 4048
DDP_CHANNELS = 510  # 170 RGB pixels: the same packing as a universe of a pixel strip


def ddp_packet(universe, data, sequence=0, push=True):
    """One DDP packet (WLED, xLights, ESPixelStick) for a universe's pixels.
    Universe u carries LEDs 170*u to 170*u+169, so long strips line up."""
    data = bytes(data[:DDP_CHANNELS])
    flags = 0x40 | (0x01 if push else 0)
    return (bytes([flags, sequence & 0x0F, 0x0B, 1]) + struct.pack(">I", universe * DDP_CHANNELS)
            + struct.pack(">H", len(data)) + data)


SACN_SYNC_UNIVERSE = 63999  # Carries only the "show it now" packets.


def sacn_sync_packet(sequence=0, universe=SACN_SYNC_UNIVERSE):
    """E1.31 synchronization: receivers show the frames that named this universe."""
    flags = lambda n: struct.pack(">H", 0x7000 | n)
    return (struct.pack(">HH", 0x0010, 0x0000) + b"ASC-E1.17\0\0\0" + flags(33) + struct.pack(">I", 0x00000008) + SACN_CID
            + flags(11) + struct.pack(">I", 0x00000001) + bytes([sequence & 0xFF]) + struct.pack(">H", universe) + b"\0\0")


def artsync_packet():
    return b"Art-Net\0" + struct.pack("<H", 0x5200) + struct.pack(">H", 14) + b"\0\0"


def sacn_packet(universe, data, sequence=0, source="Eidolarium", priority=100, sync=0):
    data = bytes(data[:512])
    slots = 1 + len(data)
    dmp_len = 10 + slots
    framing_len = 77 + dmp_len
    root_len = 22 + framing_len
    flags = lambda n: struct.pack(">H", 0x7000 | n)
    root = (struct.pack(">HH", 0x0010, 0x0000) + b"ASC-E1.17\0\0\0"
            + flags(root_len) + struct.pack(">I", 0x00000004) + SACN_CID)
    framing = (flags(framing_len) + struct.pack(">I", 0x00000002)
               + source.encode("utf-8")[:63].ljust(64, b"\0")
               + bytes([priority]) + struct.pack(">H", sync) + bytes([sequence & 0xFF, 0])
               + struct.pack(">H", universe))
    dmp = (flags(dmp_len) + bytes([0x02, 0xA1]) + struct.pack(">HHH", 0x0000, 0x0001, slots)
           + b"\0" + data)
    return root + framing + dmp


def sacn_multicast(universe):
    return "239.255.%d.%d" % ((universe >> 8) & 0xFF, universe & 0xFF)


MAX_DMX_UNIVERSES = 256  # Up to 128 active and 128 retired universes in one update.


def parse_dmx_frame(body):
    """Studio frames: repeated [universe u16 BE][length u16 BE][data]."""
    out, i = [], 0
    while i + 4 <= len(body) and len(out) < MAX_DMX_UNIVERSES:
        universe, length = struct.unpack(">HH", body[i:i + 4])
        i += 4
        if length > 512 or i + length > len(body):
            return None
        out.append((universe, body[i:i + length]))
        i += length
    return out if i == len(body) else None


# ── PJ-Link ─────────────────────────────────────────────────────────────────

PJLINK_COMMANDS = {
    "powerOn": ("POWR", "1"), "powerOff": ("POWR", "0"), "power": ("POWR", "?"),
    "shutterClose": ("AVMT", "31"), "shutterOpen": ("AVMT", "30"), "shutter": ("AVMT", "?"),
    "errors": ("ERST", "?"), "name": ("NAME", "?"), "input": ("INPT", "?"), "lamp": ("LAMP", "?"),
}
PJLINK_ERRORS = {"ERR1": "Unknown command", "ERR2": "Value out of range", "ERR3": "Projector busy or warming up",
                 "ERR4": "Projector failure", "ERRA": "Wrong PJ-Link password"}


def valid_host(host):
    if not isinstance(host, str) or not 0 < len(host) <= 253:
        return False
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return all(c.isalnum() or c in "-." for c in host)


def pjlink(host, command, password="", port=4352, timeout=3.0, value=None):
    """Send one PJ-Link class 1 command. Returns {"ok", "reply", "message"}."""
    if command == "setInput":
        if not (isinstance(value, str) and len(value) == 2 and value.isdigit()):
            return {"ok": False, "message": "Input must be two digits, for example 31 for HDMI 1."}
        body, param = "INPT", value
    elif command in PJLINK_COMMANDS:
        body, param = PJLINK_COMMANDS[command]
    else:
        return {"ok": False, "message": "Unknown projector command."}
    if not valid_host(host) or not isinstance(port, int) or not 1 <= port <= 65535:
        return {"ok": False, "message": "Enter the projector's IP address or host name."}
    try:
        with socket.create_connection((host, port), timeout=timeout) as s:
            s.settimeout(timeout)
            greeting = _read_line(s)
            prefix = ""
            if greeting.startswith("PJLINK 1 "):
                prefix = hashlib.md5((greeting[9:].strip() + (password or "")).encode()).hexdigest()
            elif greeting.startswith("PJLINK ERRA"):
                return {"ok": False, "message": PJLINK_ERRORS["ERRA"]}
            elif not greeting.startswith("PJLINK 0"):
                return {"ok": False, "message": "That device did not answer as a PJ-Link projector."}
            s.sendall((prefix + "%1" + body + " " + param + "\r").encode("ascii"))
            reply = _read_line(s)
    except (OSError, UnicodeError) as exc:
        return {"ok": False, "message": "No answer from %s:%d (%s)." % (host, port, exc.__class__.__name__)}
    if reply.startswith("PJLINK ERRA"):
        return {"ok": False, "message": PJLINK_ERRORS["ERRA"]}
    value_part = reply.split("=", 1)[1] if "=" in reply else reply
    if value_part in PJLINK_ERRORS:
        return {"ok": False, "reply": value_part, "message": PJLINK_ERRORS[value_part]}
    return {"ok": True, "reply": value_part, "message": describe_pjlink(body, param, value_part)}


def _read_line(s):
    buf = b""
    while not buf.endswith(b"\r") and len(buf) < 512:
        chunk = s.recv(1)
        if not chunk:
            break
        buf += chunk
    return buf.decode("ascii", "replace").strip()


def describe_pjlink(body, param, reply):
    if param != "?":
        return "Done."
    if body == "POWR":
        return {"0": "Standby", "1": "On", "2": "Cooling down", "3": "Warming up"}.get(reply, reply)
    if body == "AVMT":
        return {"30": "Shutter open", "31": "Shutter closed", "11": "Picture muted", "21": "Sound muted"}.get(reply, reply)
    if body == "ERST" and len(reply) == 6:
        names = ("fan", "lamp", "temperature", "cover", "filter", "other")
        bad = [n + (" warning" if c == "1" else " error") for n, c in zip(names, reply) if c in "12"]
        return ", ".join(bad) if bad else "No errors"
    if body == "LAMP":
        hours = reply.split()[::2]
        return "Lamp hours: " + ", ".join(hours) if hours else reply
    return reply


# ── Hub ─────────────────────────────────────────────────────────────────────

class Hub:
    """Shared state between the studio, OSC, DMX and remote listeners."""

    def __init__(self, studio_port):
        self.studio_port = studio_port
        self.cond = threading.Condition()
        self.commands = collections.deque(maxlen=256)
        self.phone_media = collections.OrderedDict()
        self.surfaces = {"pages": []}
        self.surfaces_version = ""
        self.prompter = ""
        self.prompter_version = ""
        self.seq = 0
        self.state = {}
        self.state_version = 0
        self.preview = b""
        self.preview_version = 0
        # Full-size program snapshots asked for over REST or MCP, by request id.
        self.snapshot_seq = 0
        self.snapshots = {}
        # Questions the studio answers with JSON (AI assistants), by the same kind of id.
        self.answers = {}
        self.ai_budget = Budget()
        self.media_search = MediaSearch()
        self.boot_show = None  # launch.py --show
        self.backups = None  # backups.ComputerBackups, from launch.py when nobody signs in
        self.updates = None  # updater.Updates and a way to start again, from launch.py
        self.restart = None
        self.computer = watch.Computer()
        self.watch = watch.Watch()
        threading.Thread(target=self._watch_loop, daemon=True).start()
        self.studio_seen = 0.0
        self.studio_streams = 0
        self.remote_streams = 0
        # Every open studio event stream, oldest first. Only the oldest (the
        # leader) receives commands, so a second studio tab does not take every
        # cue twice or fight the first over the lights.
        self.studio_tokens = []
        self.config_lock = threading.Lock()
        self.config_revision = 0
        self.pin = "%06d" % secrets.randbelow(1000000)
        self.generated_pin = self.pin
        # Sign-in store (accounts.AccountStore), set by launch.py when sign-in is on.
        # The phone remote then signs in with a name and password instead of the PIN.
        self.accounts = None
        self.failures = {}
        self.osc = {"enabled": False, "port": 9000, "outHost": "", "outPort": 9001, "error": ""}
        self.osc_allow, self.osc_allowed, self.osc_wrong = "", [], ""  # "Take OSC only from", as typed and as networks.
        self.remote = {"enabled": False, "port": 4864, "secure": False, "error": "", "addresses": []}
        self.dmx = {"protocol": "artnet", "host": "", "adapter": "", "priority": 100, "sync": False, "merge": "off", "hueKey": "", "hueClientKey": "", "hueArea": "", "nanoleafKeys": "", "goveeParts": 1, "error": "", "frames": 0}
        self.dmx_lock = threading.Lock()
        # Art-Net timecode from desks on the network, passed on to the studio.
        self.timecode_in = {"enabled": False, "error": "", "last": ""}
        self.timecode = None
        self.timecode_out = TimecodeOut(self.send_timecode)
        self.timecode_host = ""
        self.timecode_version = 0
        # A lighting desk or tracking system steering the studio.
        self.desk = DeskInput(self.desk_changed, self.receive_artnet, lambda cmd: self.push(cmd, "artnet"),
                              osc_parse, self.own_socket, SACN_CID.hex())
        # MQTT topics and OSC addresses the show watches.
        self.near = NearSensors(self.desk_changed)
        self.live_data = LiveData(self.desk_changed)
        # Votes, photos, messages and song wishes from the audience.
        self.guests = Guests(legacy.data_folder() / "guests", lan_addresses)
        self.chat = StreamChat(self.guests, self.desk_changed)
        self.wled_count = 0
        self.open_rgb = OpenRgb()
        self.hue = Hue()
        self.hue_stream = HueStream()
        self.room_lights = room_lights.RoomLights()
        self.laser = laser.LaserOut()
        self.power = power.Power()
        self.citp = citp.Citp(self.ask_page, lambda: self.preview)
        self.tally = tally.Tally(self.out_sock_send)
        self.dmx_sock = None
        self.dmx_sock_for = None
        # Universes whose last frame had light in it, blacked out when the launcher stops.
        self.dmx_lit = set()
        self.dmx_release = True
        self.osc_sock = None
        self.osc_thread = None
        self.oscquery = None
        self.out_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.out_sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        self.last_sent_state = {}
        self.remote_server = None
        self.dmx_seq = 0
        self.osc_received = 0
        # The last OSC messages, matched or not, for the monitor on Connections.
        self.osc_log = collections.deque(maxlen=OSC_LOG_SIZE)
        self.osc_seq = 0
        # What went out, as it was sent: read only when somebody looks at it.
        self.osc_sent = collections.deque(maxlen=200)
        self.osc_sent_seq = 0
        self.closed = False
        self.tempo = None
        self.tempo_version = 0
        self.told_track = None
        self.tempo_sync = TempoSync(self.set_tempo_report, on_command=lambda cmd: self.push(cmd, "os2l"), on_clock=self.receive_clock, addresses=lan_addresses)
        self.video = VideoOut()
        # The program, and the second (upright) picture.
        self.stream_outs = [stream_out.StreamOut(), stream_out.StreamOut()]
        self.stream_out = self.stream_outs[0]
        self.stem_split = stem_split.StemSplit()
        self.studios = studios.Studios(self.remote, self.push_internal)
        self.machine = machine.Machine(legacy.data_folder() / "machine-files", self.push_internal, lambda: bool(self.studio_streams))
        # Phones that offer their camera, and the studio's answers.
        self.camera_answers = {}
        self.video_in = NdiInput()
        self.stream_in = stream_in.StreamInputs()
        self.depth_in = DepthInput()
        self.share_in = {**share_inputs(), "omt": OmtInput()}
        self.web_pages = WebPages()
        self.ai_video = AiVideo()
        self.audio_in = NdiInput(audio=True)
        self.omt_audio = OmtInput(audio=True)
        self.desktop_audio = DesktopAudio()
        self.link_audio = LinkAudio()
        self.covers = Covers()
        self.now_playing = NowPlaying(covers=self.covers)

    def set_tempo_report(self, report):
        with self.cond:
            self.tempo = report
            self.tempo_version += 1
            self.cond.notify_all()
        # What the followed player plays goes to Now playing, once for each track.
        track = report.get("track") or {}
        name = (track.get("title") or "", track.get("artist") or "")
        if name[0] and name != self.told_track:
            self.told_track = name
            picture = track.get("picture")
            self.push({"type": "track", "title": name[0], "artist": name[1], "album": track.get("album") or "",
                       "cover": self.covers.put(picture) if picture else ""}, report["source"])

    @property
    def leader(self):
        return self.studio_tokens[0] if self.studio_tokens else None

    def open_studio(self):
        token = secrets.token_urlsafe(24)
        with self.config_lock, self.cond:
            self.studio_tokens.append(token)
            self.studio_streams = len(self.studio_tokens)
            self.cond.notify_all()
        return token

    def close_studio(self, token):
        self.laser.owner_gone(token)
        with self.config_lock, self.cond:
            if token == self.leader:
                self.config_revision = 0
            if token in self.studio_tokens:
                self.studio_tokens.remove(token)
            self.studio_streams = len(self.studio_tokens)
            self.cond.notify_all()

    def configure_studio(self, token, revision, cfg):
        # Authorize after reading the request body. The election and application
        # share a lock so an earlier leader cannot write after the handoff.
        with self.config_lock:
            if not token or token != self.leader or self.closed:
                return 403
            if revision <= self.config_revision:
                return 409
            self.configure(cfg)
            self.config_revision = revision
            return 200

    def count_remote(self, delta):
        with self.cond:
            self.remote_streams = max(0, self.remote_streams + delta)

    def tempo_event(self):
        t = self.tempo
        if not t:
            return None
        age = max(0.0, time.monotonic() - t["at"]) * 1000
        return {"kind": "tempo", "source": t["source"], "bpm": t["bpm"], "beat": t["beat"], "ageMs": round(age, 2),
                "peers": t.get("peers", 0), "player": t.get("player"), "playing": t.get("playing", True)}

    # Commands flow to the studio's event stream.
    def push(self, cmd, source):
        cmd = clean_command(cmd)
        if cmd is None:
            return False
        with self.cond:
            self.seq += 1
            self.commands.append((self.seq, dict(cmd, source=source)))
            self.cond.notify_all()
        return True

    def push_internal(self, cmd):
        """A command the launcher made itself, which clean_command does not know."""
        with self.cond:
            self.seq += 1
            self.commands.append((self.seq, dict(cmd, source="studio")))
            self.cond.notify_all()

    def add_show(self, data):
        """Keep a show from the lead studio and tell the studio here to open it."""
        mid = secrets.token_hex(8)
        with self.cond:
            self.phone_media[mid] = ("application/zip", data)
            while len(self.phone_media) > PHONE_MEDIA_KEEP:
                self.phone_media.popitem(last=False)
        self.push_internal({"type": "followShow", "id": mid})

    def add_phone_media(self, data, mime, name, layer=None, show=False):
        """Keep a photo or video from the phone and tell the studio to collect it."""
        mid = secrets.token_hex(8)
        with self.cond:
            media = self.phone_media
            media[mid] = (mime, data)
            while len(media) > PHONE_MEDIA_KEEP:
                media.popitem(last=False)
        if not self.push({"type": "media", "id": mid, "name": name, "mime": mime, "layer": layer, "show": show}, "remote"):
            self.take_phone_media(mid)
            return None
        return mid

    def offer_camera(self, sdp, name, timeout=20.0):
        """Pass a phone's camera offer to the studio in charge and wait for its answer."""
        cid = secrets.token_hex(8)
        with self.cond:
            if not self.studio_streams:
                return {"error": "Eidolarium is not open on the computer."}
            self.camera_answers[cid] = None
            self.seq += 1
            self.commands.append((self.seq, {"type": "phoneCamera", "id": cid, "name": name, "sdp": sdp, "source": "remote"}))
            self.cond.notify_all()
            deadline = time.monotonic() + timeout
            while self.camera_answers.get(cid) is None and not self.closed:
                left = deadline - time.monotonic()
                if left <= 0:
                    break
                self.cond.wait(left)
            return self.camera_answers.pop(cid, None) or {"error": "Eidolarium did not answer. Try again."}

    def answer_camera(self, data, address):
        """The studio's answer. A browser hides its own address behind a .local
        name that phones often cannot look up; `address` is what the launcher
        knows it by, when the studio runs on this computer."""
        data = data if isinstance(data, dict) else {}
        cid, sdp, error = data.get("id"), data.get("sdp"), data.get("error")
        if isinstance(sdp, str) and sdp.startswith("v=0") and len(sdp) <= stream_out.SDP_LIMIT:
            answer = {"sdp": sdp, "local": address}
        elif isinstance(error, str) and error:
            answer = {"error": error[:200]}
        else:
            return False
        with self.cond:
            if not isinstance(cid, str) or cid not in self.camera_answers:
                return False
            self.camera_answers[cid] = answer
            self.cond.notify_all()
        return True

    def take_phone_media(self, mid):
        with self.cond:
            return self.phone_media.pop(mid, None)

    def request_snapshot(self, width, timeout=4.0):
        """Ask the studio in charge for a JPEG of the program, `width` pixels wide.
        Returns the JPEG bytes, or None when no studio answers in time."""
        with self.cond:
            self.snapshot_seq += 1
            sid = self.snapshot_seq
            self.snapshots[sid] = None
            self.seq += 1
            self.commands.append((self.seq, {"type": "snapshot", "id": sid, "width": width, "source": "rest"}))
            self.cond.notify_all()
            deadline = time.monotonic() + timeout
            while self.snapshots.get(sid) is None and not self.closed:
                left = deadline - time.monotonic()
                if left <= 0:
                    break
                self.cond.wait(left)
            return self.snapshots.pop(sid, None)

    def ask(self, question, timeout=35.0):
        """Put a question from an AI assistant to the studio in charge and wait for its
        JSON answer. The studio may be asking its operator, so this can take a while."""
        busy = self.ai_budget.enter()
        if busy:
            return {"error": busy}, 429
        try:
            if not self.leader:
                return {"error": "No studio tab is open. Open the studio in a browser."}, 503
            answer = self.put_question(question, timeout)
        finally:
            self.ai_budget.leave()
        return (answer, 200) if answer is not None else ({"error": "The studio did not answer in time."}, 504)

    def put_question(self, question, timeout):
        with self.cond:
            if not self.leader:
                return None
            self.snapshot_seq += 1
            qid = self.snapshot_seq
            self.answers[qid] = None
            self.seq += 1
            self.commands.append((self.seq, {"type": "ask", "id": qid, "question": question}))
            self.cond.notify_all()
            deadline = time.monotonic() + timeout
            while self.answers.get(qid) is None and not self.closed:
                left = deadline - time.monotonic()
                if left <= 0:
                    break
                self.cond.wait(left)
            return self.answers.pop(qid, None)

    def ask_page(self, question):
        """A question from a desk about the show, not from an assistant."""
        return self.put_question(question, 5) or {}

    def set_answer(self, qid, answer):
        with self.cond:
            if qid not in self.answers or not isinstance(answer, dict):
                return False
            self.answers[qid] = answer
            self.cond.notify_all()
            return True

    def set_snapshot(self, sid, data):
        with self.cond:
            if sid not in self.snapshots:
                return False
            self.snapshots[sid] = data
            self.cond.notify_all()
            return True

    def out_sock_send(self, data, target):
        self.out_sock.sendto(data, target)

    def set_state(self, state):
        # Control surface pages are large and change rarely: phones get a version
        # with each state and fetch the pages from /api/surfaces when it changes.
        state = dict(state)
        surfaces = state.pop("surfaces", None)
        surfaces = surfaces if isinstance(surfaces, dict) else {"pages": []}
        if surfaces != self.surfaces:
            self.surfaces = surfaces
            self.surfaces_version = secrets.token_hex(6)
        state["surfacesVersion"] = self.surfaces_version if surfaces.get("pages") else ""
        # The script of the teleprompter in the same way, from /api/prompter.
        script = state.pop("prompter", None)
        script = script if isinstance(script, str) else ""
        if script != self.prompter:
            self.prompter = script
            self.prompter_version = secrets.token_hex(6)
        state["prompterVersion"] = self.prompter_version if script else ""
        with self.cond:
            previous = self.state
            self.state = state
            self.studio_seen = time.time()
            if without_live(state) != without_live(previous):
                self.state_version += 1
                self.cond.notify_all()
        self.studios.changed(state)
        self.tally.update(state)
        self.citp.update(state)
        self.video_in.on_air = self.share_in["omt"].on_air = not state.get("blackout") and not state.get("standby")
        target = self.osc_target()
        if target:
            for msg in state_messages(state, self.last_sent_state):
                try:
                    self.out_sock.sendto(msg, target)
                    self.log_sent(msg, target)
                    # The same under the old name, for lights and patches wired before the rename.
                    self.out_sock.sendto(legacy.old_osc(msg), target)
                except OSError as exc:
                    self.osc["error"] = "OSC feedback: " + str(exc)
            self.last_sent_state = state
        return previous

    def set_preview(self, data):
        with self.cond:
            self.preview = data
            self.preview_version += 1
            self.cond.notify_all()

    def _watch_loop(self):
        while True:
            time.sleep(5)
            if self.closed:
                return
            self.watch.tick(self.state, self.studio_streams > 0, time.time() - self.studio_seen)

    def osc_target(self):
        host, port = self.osc.get("outHost"), self.osc.get("outPort")
        if not self.osc.get("enabled") or not host or not valid_host(host):
            return None
        return (host, port)

    # Configuration from the studio.
    def configure(self, cfg):
        if not isinstance(cfg, dict):
            return
        osc = cfg.get("osc")
        if isinstance(osc, dict):
            port = osc.get("port")
            want = {
                "enabled": bool(osc.get("enabled")),
                "port": port if isinstance(port, int) and 1024 <= port <= 65535 else 9000,
                "outHost": osc.get("outHost") if valid_host(osc.get("outHost") or "x") else "",
                "outPort": osc.get("outPort") if isinstance(osc.get("outPort"), int) and 1 <= osc.get("outPort") <= 65535 else 9001,
            }
            allow = osc.get("allow")
            allow = allow.strip()[:400] if isinstance(allow, str) else ""
            restart = want["enabled"] != self.osc["enabled"] or want["port"] != self.osc["port"]
            # No restart for this one: the port would still be taken by the listener being closed.
            fresh = allow != self.osc_allow
            self.osc_allowed, wrong = osc_senders(allow)
            self.osc_wrong = "Not an IP address in \u201cTake OSC only from\u201d: %s." % ", ".join(wrong)[:120] if wrong else ""
            self.osc_allow = allow
            if fresh and not restart and self.osc_sock:
                self.osc["error"] = self.osc_wrong
            self.osc.update(want)
            if restart:
                self.restart_osc()
        pin = cfg.get("pin")
        if isinstance(pin, str):
            new_pin = pin if pin.isdigit() and 4 <= len(pin) <= 12 else self.generated_pin
            if new_pin != self.pin:
                with self.cond:
                    self.pin = new_pin
                    self.failures.clear()
                    # Phones signed in with the old PIN lose their live stream.
                    self.cond.notify_all()
        self.watch.configure(cfg.get("alerts"))
        self.tally.configure(cfg.get("tally"), valid_host)
        self.studios.configure(cfg.get("studios"))
        self.machine.configure(cfg.get("machine"))
        if isinstance(cfg.get("data"), dict):
            self.live_data.configure(cfg["data"])
        timecode = cfg.get("timecode")
        if isinstance(timecode, dict) and bool(timecode.get("artnet")) != self.timecode_in["enabled"]:
            self.timecode_in.update(enabled=bool(timecode.get("artnet")), last="")
        if isinstance(timecode, dict):
            host = timecode.get("outHost")
            self.timecode_host = host if host and valid_host(host) else ""
        if isinstance(timecode, dict) or isinstance(cfg.get("desk"), dict):
            self.desk.configure(cfg.get("desk"), listen=self.timecode_in["enabled"])
        if isinstance(cfg.get("desk"), dict):
            self.citp.configure(cfg["desk"].get("citp"))
            self.near.configure(cfg["desk"])
            self.timecode_in["error"] = self.desk.errors.get("artnet", "") if self.timecode_in["enabled"] else ""
        remote = cfg.get("remote")
        if isinstance(remote, dict):
            port = remote.get("port")
            port = port if isinstance(port, int) and 1024 <= port <= 65535 and port != self.studio_port else 4864
            enabled = bool(remote.get("enabled"))
            secure = remote.get("secure") is True
            if enabled != self.remote["enabled"] or port != self.remote["port"] or secure != self.remote["secure"]:
                self.remote["secure"] = secure
                self.remote["port"] = port
                self.remote["enabled"] = enabled
                self.restart_remote()
        self.guests.configure(cfg.get("guests"), self.studio_port)
        self.chat.configure(cfg.get("chat"))
        dmx = cfg.get("dmx")
        if isinstance(dmx, dict):
            host = dmx.get("host") or ""
            adapter = dmx.get("adapter") or ""
            try:
                adapter = str(ipaddress.IPv4Address(adapter)) if adapter else ""
            except ValueError:
                adapter = ""
            with self.dmx_lock:
                self.dmx.update(protocol=dmx.get("protocol") if dmx.get("protocol") in ("sacn", "ddp", "openrgb", "hue", "hue-area", *room_lights.KINDS) else "artnet",
                                host=host if host == "" or valid_host(host) else "", adapter=adapter)
                self.dmx_release = dmx.get("release") is not False
                priority = dmx.get("priority")
                self.dmx["priority"] = priority if isinstance(priority, int) and 1 <= priority <= 200 else 100
                self.dmx["sync"] = dmx.get("sync") is True
                self.dmx["merge"] = dmx.get("merge") if dmx.get("merge") in ("htp", "backup") else "off"
                key = dmx.get("hueKey")
                self.dmx["hueKey"] = key if isinstance(key, str) and len(key) <= 128 and set(key) <= TARGET_CHARS else ""
                key, area = dmx.get("hueClientKey"), dmx.get("hueArea")
                self.dmx["hueClientKey"] = key if isinstance(key, str) and re.fullmatch(r"[0-9A-Fa-f]{32}", key) else ""
                self.dmx["hueArea"] = area if isinstance(area, str) and AREA.fullmatch(area) else ""
                keys, parts = dmx.get("nanoleafKeys"), dmx.get("goveeParts")
                self.dmx["nanoleafKeys"] = keys if isinstance(keys, str) and len(keys) <= 8000 else ""
                self.dmx["goveeParts"] = parts if isinstance(parts, int) and 1 <= parts <= room_lights.GOVEE_MAX_PARTS else 1
                if self.dmx["protocol"] != "openrgb":
                    self.open_rgb.close()
        sync = cfg.get("sync")
        if isinstance(sync, dict):
            changed = self.tempo_sync.configure(sync.get("mode"), sync.get("player") if isinstance(sync.get("player"), int) else 0, sync.get("titles") is True, sync.get("clock"))
            if changed:
                with self.cond:
                    self.tempo = None
                    self.told_track = None
        video = cfg.get("video")
        if isinstance(video, dict):
            self.video.configure(video)

    def receive_artnet(self, data, sender):
        """Art-Net packets the desk input has no use for: timecode."""
        # A broadcast of our own timecode comes back here too.
        code = parse_artnet_timecode(data) if self.timecode_in["enabled"] and not self.own_socket(*sender[:2]) else None
        if code:
            with self.cond:
                self.timecode = code
                self.timecode_version += 1
                self.timecode_in["last"] = "%02d:%02d:%02d:%02d from %s" % (*code[:4], sender[0])
                self.cond.notify_all()

    def send_timecode(self, packet):
        try:
            self.out_sock.sendto(packet, (self.timecode_host or broadcast_for(self.dmx["adapter"]), ARTNET_PORT))
        except OSError as exc:
            return "Art-Net timecode could not be sent (%s)." % (exc.strerror or exc)
        return ""

    def desk_changed(self):
        with self.cond:
            self.cond.notify_all()

    def own_socket(self, ip, port):
        """Whether a packet came from the socket the lights go out on."""
        ports = set()
        for sock in (self.out_sock, self.dmx_sock):
            try:
                ports.add(sock.getsockname()[1])
            except (AttributeError, OSError):
                pass
        return port in ports and (ip.startswith("127.") or ip in lan_addresses())

    def send_wled_sound(self, data):
        """The music, for WLED controllers that react to sound."""
        if not isinstance(data, dict):
            return False
        number = lambda v: float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else 0.0
        bands = data.get("bands") if isinstance(data.get("bands"), list) else []
        self.wled_count = (self.wled_count + 1) % 256
        packet = wled_sound_packet(number(data.get("level")), [number(v) for v in bands[:16]], data.get("peak") is True, number(data.get("hz")), self.wled_count)
        with self.dmx_lock:
            sock, _ = self.dmx_socket()
            try:
                (sock or self.out_sock).sendto(packet, WLED_SOUND)
            except OSError:
                return False
        return True

    def receive_clock(self, code):
        """Timecode of a kind the desk input does not bring, as (hours, minutes, seconds, frames, type)."""
        with self.cond:
            self.timecode = code
            self.timecode_version += 1
            self.cond.notify_all()

    def timecode_event(self):
        hours, minutes, seconds, frames, kind = self.timecode
        return {"kind": "timecode", "hours": hours, "minutes": minutes, "seconds": seconds, "frames": frames, "type": kind}

    def restart_osc(self):
        if self.oscquery:
            self.oscquery.close()
            self.oscquery = None
        if self.osc_sock:
            try:
                self.osc_sock.close()
            except OSError:
                pass
            self.osc_sock = None
        self.osc["error"] = ""
        if not self.osc["enabled"] or self.closed:
            return
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.bind(("0.0.0.0", self.osc["port"]))
        except OSError as exc:
            self.osc["error"] = "Cannot listen for OSC on port %d (%s)." % (self.osc["port"], exc.strerror or exc)
            return
        self.osc["error"] = self.osc_wrong
        self.osc_sock = sock
        self.osc_thread = threading.Thread(target=self._osc_loop, args=(sock,), daemon=True)
        self.osc_thread.start()
        # OSCQuery on the same port number over TCP, so control apps can browse the addresses.
        try:
            self.oscquery = OscQueryServer(self.osc["port"], lambda: build_tree(self.state))
        except OSError:
            self.oscquery = None

    def _osc_loop(self, sock):
        while self.osc_sock is sock:
            try:
                data, sender = sock.recvfrom(65535)
            except OSError:
                return
            try:
                welcome = self.osc_welcome(sender[0])
                for address, args in osc_parse(data):
                    if not welcome:
                        self.log_osc(address, args, None, refused=sender[0])
                        continue
                    commands = [osc_to_command(a, args) for a in osc_expand(address, build_tree(self.state))] if any(c in address for c in "*?[{") \
                        else [osc_to_command(address, args)]
                    commands = [c for c in commands if c]
                    self.log_osc(address, args, commands[0] if commands else None)
                    self.live_data.heard_osc(address, args)
                    for cmd in commands:
                        self.osc_received += 1
                        self.push(cmd, "osc")
            except Exception:
                # One malformed packet must never end the listener for the rest of the show.
                continue

    def osc_welcome(self, host):
        """Whether to listen to this sender. This computer always counts."""
        if not self.osc_allow:
            return True
        sender = ipaddress.ip_address(host)
        return sender.is_loopback or any(sender in network for network in self.osc_allowed)

    def log_osc(self, address, args, cmd, refused=None):
        self.osc_seq += 1
        self.osc_log.append({
            "seq": self.osc_seq,
            "time": round(time.time(), 3),
            "address": str(address)[:120],
            "args": [osc_arg_text(a) for a in list(args)[:4]],
            "command": cmd.get("type") if cmd else None,
            **({"refused": refused} if refused else {}),
        })

    def log_sent(self, message, target):
        self.osc_sent_seq += 1
        self.osc_sent.append((self.osc_sent_seq, time.time(), message, target))

    def sent(self, since=0):
        """The OSC messages sent after number `since`, for the monitor in the studio."""
        out = []
        for seq, at, message, (host, port) in list(self.osc_sent):
            if seq > since:
                out += [{"seq": seq, "time": round(at, 3), "address": address, "args": [osc_arg_text(a) for a in args], "to": "%s:%d" % (host, port)}
                        for address, args in osc_parse(message)]
        return {"last": self.osc_sent_seq, "sent": out}

    def restart_remote(self):
        if self.remote_server:
            server = self.remote_server
            self.remote_server = None
            threading.Thread(target=server.shutdown, daemon=True).start()
            server.server_close()
            with self.cond:
                # Ends the live streams of phones on the old server.
                self.cond.notify_all()
        self.remote["error"] = ""
        self.remote["addresses"] = []
        if not self.remote["enabled"] or self.closed:
            return
        try:
            tls = ca = None
            if self.remote["secure"]:
                # The same certificates as the studio's own HTTPS, so one install covers both.
                cert, key, ca = tls_cert.ensure_self_signed(tls_cert.default_folder())
                tls, ca = tls_cert.server_context(cert, key), ca.read_bytes()
            server = RemoteServer(("0.0.0.0", self.remote["port"]), RemoteHandler, self)
            server.tls, server.ca_pem = tls, ca
        except OSError as exc:
            self.remote["error"] = "Cannot open the remote on port %d (%s)." % (self.remote["port"], exc.strerror or exc)
            return
        self.remote_server = server
        self.remote["addresses"] = ["%s://%s:%d/" % ("https" if tls else "http", ip, self.remote["port"]) for ip in lan_addresses()]
        threading.Thread(target=server.serve_forever, daemon=True).start()

    def dmx_socket(self):
        """The socket lights go out on: bound to the chosen adapter, if any."""
        adapter = self.dmx["adapter"]
        if not adapter:
            return self.out_sock, ""
        if self.dmx_sock_for != adapter:
            if self.dmx_sock:
                self.dmx_sock.close()
            self.dmx_sock, self.dmx_sock_for = None, None
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            try:
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
                sock.bind((adapter, 0))
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(adapter))
            except OSError as exc:
                sock.close()
                return None, "Lights: this computer has no network adapter with the address %s (%s)." % (adapter, exc.strerror or exc)
            self.dmx_sock, self.dmx_sock_for = sock, adapter
        return self.dmx_sock, ""

    def room_target(self, host):
        """Where to look for LIFX, Govee and Nanoleaf lamps, and what they need."""
        adapter = self.dmx["adapter"]
        return host, self.dmx["nanoleafKeys"], self.dmx["goveeParts"], [adapter] if adapter else [a for a in lan_addresses() if ":" not in a], adapter

    def send_dmx(self, universes):
        with self.dmx_lock:
            host, proto = self.dmx["host"], self.dmx["protocol"]
            self.dmx_seq = (self.dmx_seq + 1) % 256
            seq = self.dmx_seq or 1
            sock, problem = self.dmx_socket()
            sent, skipped, failures = [], set(), {}
            if self.dmx["merge"] != "off":
                universes = [(u, self.desk.merge(u, data, self.dmx["merge"])) for u, data in universes]
            if proto in ("openrgb", "hue", "hue-area", *room_lights.KINDS):
                if proto == "openrgb":
                    problem = self.open_rgb.send(host, universes)
                elif proto == "hue":
                    problem = self.hue.send(host, self.dmx["hueKey"], universes)
                elif proto in room_lights.KINDS:
                    problem = self.room_lights.send(proto, *self.room_target(host), universes)
                else:
                    problem = self.hue_stream.send(host, self.dmx["hueKey"], self.dmx["hueClientKey"], self.dmx["hueArea"], universes)
                sent = [] if problem else [u for u, _ in universes]
                self.dmx_lit = {u for u, data in universes if any(data)}
                self.dmx["frames"] += bool(sent)
            elif sock is not None:
                if proto == "artnet" and not host:
                    host = broadcast_for(self.dmx["adapter"])
                if proto == "ddp" and not host:
                    problem = "Lights: DDP needs the LED controller's address (for example WLED's IP) in Send to address."
                    universes = []
                last = max((u for u, _ in universes), default=None)
                for universe, data in universes:
                    if proto == "sacn" and not 1 <= universe <= 63999:
                        skipped.add(universe)
                        continue
                    try:
                        if proto == "sacn":
                            sock.sendto(sacn_packet(universe, data, seq, priority=self.dmx["priority"], sync=SACN_SYNC_UNIVERSE if self.dmx["sync"] else 0), (host or sacn_multicast(universe), SACN_PORT))
                        elif proto == "ddp":
                            # Push (show the frame) on the last packet only, so the strip updates at once.
                            sock.sendto(ddp_packet(universe, data, seq, universe == last), (host, DDP_PORT))
                        else:
                            sock.sendto(artnet_packet(universe, data, seq), (host, ARTNET_PORT))
                    except OSError as exc:
                        failures.setdefault(exc.strerror or str(exc), []).append(universe)
                    else:
                        sent.append(universe)
                        if any(data):
                            self.dmx_lit.add(universe)
                        else:
                            self.dmx_lit.discard(universe)
                if sent and self.dmx["sync"] and proto != "ddp":
                    # All universes are out: every controller shows them together now.
                    try:
                        if proto == "sacn":
                            sock.sendto(sacn_sync_packet(seq), (host or sacn_multicast(SACN_SYNC_UNIVERSE), SACN_PORT))
                        else:
                            sock.sendto(artsync_packet(), (host, ARTNET_PORT))
                    except OSError as exc:
                        problem = "Lights: the sync message could not be sent (%s)." % (exc.strerror or exc)
                if sent:
                    self.dmx["frames"] += 1
            problems = [problem] if problem else []
            if skipped:
                problems.append("Lights: sACN universes run from 1 to 63999, so universe %s was not sent. "
                                "Renumber those lights or switch to Art-Net." % ", ".join(map(str, sorted(skipped))))
            for reason, failed in failures.items():
                problems.append("Lights: could not send universe %s (%s)." % (", ".join(map(str, failed)), reason))
            error = " ".join(problems)
            self.dmx["error"] = error
            return {"ok": not error, "error": error, "sent": sent}

    def send_cue_osc(self, data):
        """A cue's OSC message: to its own host and port, or to the OSC feedback target."""
        if not isinstance(data, dict):
            return {"ok": False, "error": "Bad request."}
        address = data.get("address")
        if not isinstance(address, str) or not address.startswith("/") or len(address) > 121 or any(c in address for c in " #*,?[]{}"):
            return {"ok": False, "error": "Invalid OSC address."}
        args = []
        for a in (data.get("args") if isinstance(data.get("args"), list) else [])[:8]:
            if isinstance(a, bool):
                args.append(int(a))
            elif isinstance(a, int) and -2**31 <= a < 2**31:
                args.append(a)
            elif isinstance(a, dict) and isinstance(a.get("float"), (int, float)) and math.isfinite(a["float"]):
                args.append(float(a["float"]))
            elif isinstance(a, str) and len(a) <= 200:
                args.append(a)
        host, port = data.get("host") or self.osc.get("outHost"), data.get("port") or self.osc.get("outPort")
        if not host or not valid_host(host) or not isinstance(port, int) or not 1 <= port <= 65535:
            return {"ok": False, "error": "Set an address and port on the cue, or Send OSC feedback to in Settings."}
        try:
            message = osc_message(address, *args)
            self.out_sock.sendto(message, (host, port))
            self.log_sent(message, (host, port))
        except OSError as exc:
            return {"ok": False, "error": "OSC send failed: " + (exc.strerror or str(exc))}
        return {"ok": True, "error": ""}

    def release_dmx(self):
        """Send one all-zero frame to every universe still lit, so fixtures go dark
        instead of holding their last colours after the launcher stops."""
        with self.dmx_lock:
            lit, release = sorted(self.dmx_lit), self.dmx_release
        if not lit or not release:
            return None
        return self.send_dmx([(universe, bytes(512)) for universe in lit])

    def preview_wanted(self):
        """Whether anybody looks at the small program picture: a phone, a computer that edits this show, or a desk that takes it as JPEG."""
        stream = self.citp.stream
        return self.remote_streams > 0 or self.machine.wants_preview() or bool(stream and stream["form"] == b"JPEG")

    def stream_slot(self, slot):
        """The outgoing stream a request means: 1 is the second picture, anything else the program."""
        return self.stream_outs[1 if str(slot) == "1" else 0]

    def info(self):
        return {
            "bridge": 1,
            "studioConnected": self.studio_streams > 0,
            "remoteClients": self.remote_streams,
            "previewWanted": self.preview_wanted(),
            "pin": None if self.accounts else self.pin,
            "remoteSignIn": "account" if self.accounts else "pin",
            "osc": {k: self.osc[k] for k in ("enabled", "port", "outHost", "outPort", "error")}
            | {"received": self.osc_received, "recent": list(self.osc_log),
               "oscquery": self.oscquery.port if self.oscquery else None},
            "remote": dict(self.remote),
            "guests": self.guests.info(),
            "chat": self.chat.info(),
            "dmx": {k: v for k, v in self.dmx.items() if k not in ("hueKey", "hueClientKey", "nanoleafKeys")},
            "laser": self.laser.info(),
            "power": self.power.info(),
            "tally": {"error": self.tally.error},
            "desk": dict(self.desk.info(), citp=self.citp.info(), near=self.near.info()),
            "timecode": dict(self.timecode_in),
            "data": self.live_data.info(),
            "addresses": lan_addresses(),
            "sync": self.tempo_sync.info(),
            "video": self.video.info(),
            "stream": self.stream_out.info(),
            "studios": self.studios.info(),
        }

    def check_pin(self, ip, pin):
        now = time.time()
        if len(self.failures) > 1024:
            self.failures = {k: v for k, v in self.failures.items() if v[1] > now}
        fails, until = self.failures.get(ip, (0, 0))
        if until > now:
            return False
        if isinstance(pin, str) and hmac.compare_digest(pin.encode(), self.pin.encode()):
            self.failures.pop(ip, None)
            return True
        fails += 1
        self.failures[ip] = (0, now + 60) if fails >= 8 else (fails, 0)
        return False

    def close(self):
        self.closed = True
        self.laser.stop()
        self.power.cancel()
        self.tally.close()
        self.citp.close()
        self.tempo_sync.stop()
        self.video.close()
        for out in self.stream_outs:
            out.close()
        self.stem_split.cancel()
        self.studios.close()
        self.machine.close()
        self.video_in.close()
        self.stream_in.close()
        self.depth_in.close()
        for receiver in self.share_in.values():
            receiver.close()
        self.web_pages.close()
        self.ai_video.close()
        self.audio_in.close()
        self.omt_audio.close()
        self.now_playing.close()
        self.desktop_audio.close()
        self.link_audio.close()
        self.osc["enabled"] = False
        self.restart_osc()
        self.timecode_in["enabled"] = False
        self.timecode_out.close()
        self.desk.close()
        self.near.close()
        self.live_data.close()
        self.chat.close()
        self.guests.close()
        self.remote["enabled"] = False
        self.restart_remote()
        self.release_dmx()  # goes out on out_sock when no adapter is chosen
        self.out_sock.close()
        self.open_rgb.close()
        self.hue.close()
        self.hue_stream.close()
        self.room_lights.close()
        if self.dmx_sock:
            self.dmx_sock.close()
            self.dmx_sock = None
        with self.cond:
            self.cond.notify_all()


def broadcast_for(adapter):
    """Art-Net broadcast address for an adapter address. Art-Net networks use
    2.x.x.x and 10.x.x.x with a /8 mask; anything else is taken as a /24.
    Without an adapter, the limited broadcast goes out on the default route."""
    if not adapter:
        return "255.255.255.255"
    parts = adapter.split(".")
    if parts[0] in ("2", "10"):
        return parts[0] + ".255.255.255"
    return ".".join(parts[:3]) + ".255"


_lan_cache = [0.0, []]


def lan_addresses(max_age=10.0):
    now = time.monotonic()
    if now - _lan_cache[0] < max_age and _lan_cache[1]:
        return list(_lan_cache[1])
    found = _find_lan_addresses()
    _lan_cache[0], _lan_cache[1] = now, found
    return list(found)


def _find_lan_addresses():
    found = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        found.append(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip not in found and not ip.startswith("127."):
                found.append(ip)
    except OSError:
        pass
    return found or ["127.0.0.1"]


# ── HTTP plumbing shared by the studio and remote servers ──────────────────

def send_json(handler, obj, status=200):
    body = json.dumps(obj).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(body)


def read_body(handler, limit=MAX_BODY):
    try:
        length = int(handler.headers.get("Content-Length", "0"))
    except ValueError:
        return None
    if length < 0 or length > limit:
        return None
    return handler.rfile.read(length)


def read_json(handler, limit=65536):
    if not handler.headers.get("Content-Type", "").startswith("application/json"):
        return None
    body = read_body(handler, limit)
    if body is None:
        return None
    try:
        return json.loads(body)
    except ValueError:
        return None


def peer_gone(sock):
    """True when the client closed its end. Event-stream clients never send
    anything after the request, so a readable socket means end of file."""
    try:
        readable, _, _ = select.select([sock], [], [], 0)
        return bool(readable) and sock.recv(1, socket.MSG_PEEK) == b""
    except (OSError, ValueError):
        return True


def stream(handler, hub, produce, keepalive=15.0, on_open=None, on_close=None, alive=None, poll=0.5):
    """Server-sent events. produce(cursor) -> (events, cursor) under hub.cond.

    The stream ends when the hub closes, alive() turns false or the client
    goes away. A closed client is noticed within `poll` seconds rather than at
    the next keepalive, so a closed studio tab hands over the bridge quickly."""
    handler.send_response(200)
    handler.send_header("Content-Type", "text/event-stream")
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("X-Accel-Buffering", "no")
    handler.end_headers()
    handler.close_connection = True
    if on_open:
        on_open()
    cursor = None
    sock = handler.connection
    ok = lambda: not hub.closed and (alive is None or alive())
    try:
        handler.wfile.write(b"retry: 1500\n\n")
        handler.wfile.flush()
        while ok():
            quiet_until = time.monotonic() + keepalive
            with hub.cond:
                events, cursor = produce(cursor)
                while not events and ok() and time.monotonic() < quiet_until:
                    hub.cond.wait(poll)
                    if peer_gone(sock):
                        return
                    events, cursor = produce(cursor)
            if not ok():
                break
            payload = b"".join(b"data: " + json.dumps(e).encode("utf-8") + b"\n\n" for e in events) or b": keepalive\n\n"
            handler.wfile.write(payload)
            handler.wfile.flush()
    except (OSError, ValueError):
        pass
    finally:
        if on_close:
            on_close()


def recheck(check, every=5.0):
    """Asks `check` at most every few seconds, for streams that end at sign-out.
    Once it says no, the answer stays no."""
    last, answer = time.monotonic(), True
    def alive():
        nonlocal last, answer
        if answer and time.monotonic() - last > every:
            last, answer = time.monotonic(), bool(check())
        return answer
    return alive


def state_stream(hub):
    def produce(cursor):
        if cursor == hub.state_version:
            return [], cursor
        return [{"kind": "state", "state": hub.state}], hub.state_version
    return produce


class StudioApi:
    """Mixed into the studio's request handler. Only this computer's studio page may
    call it, or in LAN bridge mode a signed-in studio page on another computer."""

    hub = None
    # LAN bridge mode: set by launch.py only when sign-in is on.
    lan = False

    def lan_studio(self):
        """A signed-in page on another computer, in LAN bridge mode. The session
        cookie is bound to the studio's own address, so a page that reaches this
        server under another name (DNS rebinding) carries no session."""
        store = getattr(self, "accounts", None)
        if not self.lan or store is None:
            return False
        if not store.session_user(self._token()):
            return False
        origin = self.headers.get("Origin")
        if origin:
            host = self.headers.get("X-Forwarded-Host") or self.headers.get("Host", "")
            if urllib.parse.urlsplit(origin).netloc.lower() != host.split(",")[0].strip().lower():
                return False
        return True

    def local_studio(self, write=False):
        try:
            ip = ipaddress.ip_address(self.client_address[0])
        except ValueError:
            return False
        port = self.server.server_address[1]
        host = self.headers.get("Host", "")
        loopback = ip.is_loopback and host in ("127.0.0.1:%d" % port, "localhost:%d" % port, "[::1]:%d" % port)
        # A reverse proxy on this machine forwards other people's requests from
        # loopback; those must sign in like any other computer.
        if any(self.headers.get(h) for h in ("X-Forwarded-For", "X-Forwarded-Host", "Forwarded", "X-Real-IP")):
            loopback = False
        if loopback:
            origin = self.headers.get("Origin")
            scheme = "https://" if getattr(self.server, "tls", None) else "http://"
            if origin and origin != scheme + host:
                return False
        elif not self.lan_studio():
            return False
        # Browsers label where a request comes from. Another site's page (an
        # image tag or a no-cors fetch carries no Origin) is refused; the studio
        # page, a typed address and tools outside a browser are not.
        if self.headers.get("Sec-Fetch-Site", "same-origin") not in ("same-origin", "none"):
            return False
        if write and legacy.header(self.headers, "Bridge") != "1":
            return False
        return True

    def handle_api(self, method):
        path = urllib.parse.urlsplit(self.path).path
        hub = self.hub
        if not path.startswith("/api/") or hub is None:
            return False
        if not self.local_studio(write=method == "POST"):
            self.send_error(403, "Forbidden")
            return True
        if path.startswith("/api/machine/"):
            machine.serve(self, hub.machine, method, path[13:], send_json, read_json, here=True)
        elif path.startswith("/api/machine-link/"):
            machine.relay(self, hub.machine, method, path[18:], send_json)
        elif method == "GET" and path == "/api/info":
            send_json(self, hub.info())
        elif method == "GET" and path == "/api/state":
            send_json(self, hub.state)
        elif method == "GET" and path == "/api/osc-sent":
            since = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("since", ["0"])[0]
            send_json(self, hub.sent(int(since) if since.isdecimal() and len(since) < 16 else 0))
        elif method == "GET" and path == "/api/computer":
            send_json(self, dict(hub.computer.read(), alerts=hub.watch.error))
        elif method == "GET" and path == "/api/update":
            send_json(self, hub.updates.info() if hub.updates else {"kind": ""})
        elif method == "POST" and path == "/api/update":
            self.change_version(hub, read_json(self))
        elif method == "POST" and path == "/api/alert-test":
            read_json(self)
            error = hub.watch.tell("This is a test. Alerts from Eidolarium arrive here.")
            send_json(self, {"ok": not error, "error": error})
        elif method == "GET" and path == "/api/metrics":
            body = watch.metrics(hub.state, hub.info(), hub.computer.read()).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        elif method == "GET" and path == "/api/boot-show":
            self.send_boot_show(hub.boot_show)
        elif method == "POST" and path == "/api/language":
            self.choose_language(hub, read_json(self))
        elif path == "/api/backups" or path.startswith("/api/backups/"):
            self.serve_backups(hub.backups, method, path[len("/api/backups"):])
        elif method == "GET" and path == "/api/events":
            token = []
            def produce(cursor):
                if cursor is None:
                    cursor = (hub.seq, hub.tempo_version, None, hub.timecode_version, -1, 0, -1, 0)
                lead = hub.leader == token[0]
                items = []
                if lead != cursor[2]:
                    # Tells the tab whether it is the one in charge of the bridge.
                    items.append({"kind": "role", "lead": lead, "studios": len(hub.studio_tokens), "token": token[0]})
                if lead:
                    items += [dict(c, kind="command") for s, c in hub.commands if s > cursor[0]]
                if hub.tempo_version != cursor[1]:
                    tempo = hub.tempo_event()
                    if tempo:
                        items.append(tempo)
                if lead and hub.timecode_version != cursor[3]:
                    items.append(hub.timecode_event())
                desk = hub.desk.version + hub.near.version
                if lead and desk != cursor[4] and (hub.desk.active or hub.near.version):
                    items.append(dict(hub.desk.event(), near=hub.near.event()))
                data = hub.live_data.version
                if lead and data != cursor[5]:
                    event = hub.live_data.event(cursor[5])
                    if event:
                        items.append(event)
                hub.guests.tick()
                guests = hub.guests.version
                if lead and guests != cursor[6] and (hub.guests.options["enabled"] or hub.chat.on):
                    items.append({"kind": "guests", "state": hub.guests.state()})
                talk = hub.chat.version
                if lead and talk != cursor[7]:
                    items.append(hub.chat.event(cursor[7]))
                return items, (hub.seq, hub.tempo_version, lead, hub.timecode_version, desk if lead else -1, data if lead else 0, guests if lead else -1, talk if lead else cursor[7])
            def opened():
                token.append(hub.open_studio())
            def closed():
                if token:
                    hub.close_studio(token[0])
            # Signing this device out also takes the bridge away from its open tab.
            alive = recheck(self.local_studio) if self.lan else None
            stream(self, hub, produce, on_open=opened, on_close=closed, alive=alive)
        elif method == "GET" and path == "/api/video-in/sources":
            send_json(self, hub.video_in.info())
        elif method == "GET" and path == "/api/video-in/frame":
            self.send_ndi_input(hub.video_in)
        elif method == "GET" and path == "/api/stream-in/frame":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            receiver = hub.stream_in.get((query.get("source") or [""])[0])
            if receiver is None:
                send_json(self, {"error": "Open the stream first."}, 404)
            else:
                self.send_ndi_input(receiver)
        elif method == "POST" and path == "/api/stream-in/open":
            data = read_json(self)
            send_json(self, hub.stream_in.open(data.get("address") if isinstance(data, dict) else None))
        elif method == "GET" and path == "/api/depth-in/sources":
            send_json(self, hub.depth_in.info())
        elif method == "GET" and path == "/api/depth-in/frame":
            self.send_ndi_input(hub.depth_in)
        elif method == "GET" and path.startswith("/api/guests/photo/"):
            data = hub.guests.photo(path.rsplit("/", 1)[1])
            if data is None:
                send_json(self, {"error": "That photo is gone."}, 404)
            else:
                machine.send_bytes(self, data, "image/jpeg")
        elif method == "POST" and path == "/api/guests":
            try:
                send_json(self, hub.guests.ask(read_json(self)))
            except Refused as e:
                send_json(self, {"error": str(e)}, e.status)
        elif method == "GET" and path == "/api/now-playing":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            send_json(self, hub.now_playing.get((query.get("app") or [""])[0]))
        elif method == "GET" and path.startswith("/api/now-playing/cover/"):
            found = hub.covers.get(path.rsplit("/", 1)[1])
            if found is None:
                send_json(self, {"error": "That cover is gone."}, 404)
            else:
                machine.send_bytes(self, found[1], found[0])
        elif method == "GET" and path == "/api/share-in/sources":
            send_json(self, {kind: receiver.info() for kind, receiver in hub.share_in.items()})
        elif method == "GET" and path == "/api/share-in/frame":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            receiver = hub.share_in.get((query.get("kind") or [""])[0])
            if receiver is None:
                send_json(self, {"error": "Expected kind=spout, kind=syphon or kind=omt."}, 400)
            else:
                self.send_ndi_input(receiver)
        elif method == "GET" and path == "/api/audio-in/frame":
            source = (urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("source") or [""])[0]
            if source.startswith("omt:"):
                self.send_ndi_input(hub.omt_audio, source[4:])
            else:
                self.send_ndi_input(hub.audio_in)
        elif method == "GET" and path in ("/api/link-audio/sources", "/api/link-audio/frame"):
            # Asking joins the Link session, so another page can't do it.
            if legacy.header(self.headers, "Bridge") != "1":
                send_json(self, {"error": "Link audio requires a studio request."}, 403)
            elif path.endswith("sources"):
                send_json(self, hub.link_audio.info())
            else:
                self.send_ndi_input(hub.link_audio)
        elif method == "GET" and path == "/api/desktop-audio/frame":
            if legacy.header(self.headers, "Bridge") != "1":
                send_json(self, {"error": "Desktop audio requires a studio request."}, 403)
            else:
                self.send_ndi_input(hub.desktop_audio)
        elif method == "POST" and path == "/api/state":
            data = read_json(self, MAX_BODY)
            if not isinstance(data, dict):
                return send_json(self, {"error": "Expected a JSON object."}, 400) or True
            hub.set_state(data)
            send_json(self, {"ok": True, "remoteClients": hub.remote_streams, "previewWanted": hub.preview_wanted()})
        elif method == "POST" and path == "/api/command":
            data = read_json(self)
            if self.headers.get("X-Eidolarium-Client") == "mcp" and hub.leader:
                # The studio checks what an assistant may do and says what came of it.
                command = clean_command(data)
                if command is None:
                    send_json(self, {"ok": False}, 400)
                else:
                    answer, code = hub.ask({"kind": "command", "command": command})
                    send_json(self, dict(answer, ok=not answer.get("error")), code)
            else:
                ok = hub.push(data, "api")
                send_json(self, {"ok": ok}, 200 if ok else 400)
        elif method == "POST" and path == "/api/ask":
            data = read_json(self, 256 * 1024)
            if not isinstance(data, dict) or data.get("kind") not in ASK_KINDS:
                send_json(self, {"error": "Unknown question."}, 400)
            else:
                answer, code = hub.ask(data)
                send_json(self, answer, code)
        elif method == "POST" and path == "/api/answer":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            try:
                qid = int((query.get("id") or [""])[0])
            except ValueError:
                qid = -1
            send_json(self, {"ok": hub.set_answer(qid, read_json(self, 8 * 1048576))})
        elif method == "POST" and path == "/api/llm":
            send_json(self, chat(read_json(self, 512 * 1024)))
        elif method == "POST" and path == "/api/config":
            data = read_json(self)
            try:
                revision = int(legacy.header(self.headers, "Config-Revision") or "0")
            except ValueError:
                revision = 0
            if not isinstance(data, dict) or revision < 1:
                send_json(self, {"error": "Expected studio settings and a configuration revision."}, 400)
            else:
                code = hub.configure_studio(legacy.header(self.headers, "Studio"), revision, data)
                if code == 200:
                    send_json(self, hub.info())
                elif code == 403:
                    send_json(self, {"error": "This studio tab is not in charge of the bridge."}, code)
                else:
                    send_json(self, {"error": "A newer bridge configuration is already active."}, code)
        elif method == "POST" and path == "/api/ai-picture":
            mime, data = make_picture(read_json(self, MAX_START))
            if mime is None:
                send_json(self, {"error": data}, 502)
            else:
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(data)
        elif method == "POST" and path in ("/api/web-page/frame", "/api/web-page/act"):
            self.serve_web_page(hub.web_pages, path.endswith("act"))
        elif path.startswith("/api/ai-video/"):
            self.serve_ai_video(hub.ai_video, method, path[len("/api/ai-video/"):])
        elif method == "POST" and path == "/api/media-search":
            send_json(self, hub.media_search.search(read_json(self)))
        elif method == "GET" and path == "/api/media-found":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            if legacy.header(self.headers, "Bridge") != "1":
                send_json(self, {"error": "Found media requires a studio request."}, 403)
            else:
                mime, data = hub.media_search.fetch((query.get("id") or [""])[0], (query.get("thumb") or [""])[0] == "1")
                if mime is None:
                    send_json(self, {"error": data}, 502)
                else:
                    self.send_response(200)
                    self.send_header("Content-Type", mime)
                    self.send_header("Content-Length", str(len(data)))
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    self.wfile.write(data)
        elif method == "GET" and path.startswith("/api/phone-media/"):
            item = hub.take_phone_media(path.rsplit("/", 1)[1])
            if legacy.header(self.headers, "Bridge") != "1":
                send_json(self, {"error": "Phone media requires a studio request."}, 403)
            elif item is None:
                send_json(self, {"error": "That media is gone. Send it again from the phone."}, 404)
            else:
                mime, data = item
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(data)
        elif method == "GET" and path == "/api/snapshot.jpg":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            try:
                width = int((query.get("width") or ["1280"])[0])
            except ValueError:
                width = 0
            if not 64 <= width <= 3840:
                send_json(self, {"error": "width must be from 64 to 3840 pixels."}, 400)
            else:
                data = hub.request_snapshot(width)
                if not data:
                    send_json(self, {"error": "No studio tab answered. Open the studio in a browser."}, 503)
                else:
                    self.send_response(200)
                    self.send_header("Content-Type", "image/jpeg")
                    self.send_header("Content-Length", str(len(data)))
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    self.wfile.write(data)
        elif method == "POST" and path == "/api/snapshot":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            try:
                sid = int((query.get("id") or [""])[0])
            except ValueError:
                sid = -1
            data = read_body(self, 8 * 1048576) if self.headers.get("Content-Type") == "image/jpeg" else None
            if data is None or not data.startswith(b"\xff\xd8"):
                send_json(self, {"error": "Expected a JPEG of at most 8 MiB."}, 415)
            else:
                send_json(self, {"ok": hub.set_snapshot(sid, data)})
        elif method == "POST" and path == "/api/preview":
            if self.headers.get("Content-Type") != "image/jpeg":
                send_json(self, {"error": "Expected image/jpeg."}, 415)
            else:
                data = read_body(self, 512 * 1024)
                if data is None:
                    send_json(self, {"error": "Preview too large."}, 413)
                else:
                    hub.set_preview(data)
                    send_json(self, {"ok": True})
        elif method == "POST" and path == "/api/dmx":
            if self.headers.get("Content-Type") != "application/octet-stream":
                send_json(self, {"error": "Expected application/octet-stream."}, 415)
            else:
                frame = parse_dmx_frame(read_body(self, MAX_DMX_UNIVERSES * 516) or b"\0")
                if frame is None:
                    send_json(self, {"error": "Malformed DMX frame."}, 400)
                else:
                    send_json(self, hub.send_dmx(frame))
        elif method == "POST" and path == "/api/tempo":
            data = read_json(self)
            bpm = data.get("bpm") if isinstance(data, dict) else None
            ok = isinstance(bpm, (int, float)) and not isinstance(bpm, bool) and 20 <= bpm <= 300 and hub.tempo_sync.set_tempo(float(bpm))
            send_json(self, {"ok": bool(ok)})
        elif method == "POST" and path == "/api/wled-sound":
            send_json(self, {"ok": hub.send_wled_sound(read_json(self))})
        elif method == "POST" and path == "/api/timecode-out":
            send_json(self, hub.timecode_out.tell(read_json(self)))
        elif method == "POST" and path == "/api/artnet-nodes":
            read_json(self)
            send_json(self, hub.desk.find_nodes(broadcast_for(hub.dmx["adapter"])))
        elif method == "POST" and path == "/api/hue-pair":
            data = read_json(self)
            host = data.get("host") if isinstance(data, dict) else None
            send_json(self, hub.hue.pair(host) if host and valid_host(host) else {"ok": False, "error": "Enter the Hue Bridge's address in Send to address first."})
        elif method == "POST" and path == "/api/room-lights":
            data = read_json(self)
            data = data if isinstance(data, dict) else {}
            kind, host = data.get("kind"), data.get("host") or ""
            if kind not in room_lights.KINDS or host and not valid_host(host):
                send_json(self, {"ok": False, "lamps": [], "error": "Choose LIFX, Govee or Nanoleaf as the protocol first."})
            else:
                send_json(self, hub.room_lights.find(kind, *hub.room_target(host)))
        elif method == "POST" and path == "/api/nanoleaf-pair":
            data = read_json(self)
            host = data.get("host") if isinstance(data, dict) else None
            if host and valid_host(host):
                send_json(self, room_lights.pair_nanoleaf(host, hub.dmx["nanoleafKeys"]))
            else:
                found = room_lights.find_nanoleaf_hosts(hub.room_target("")[3])
                send_json(self, room_lights.pair_nanoleaf(found[0], hub.dmx["nanoleafKeys"]) if len(found) == 1 else
                          {"ok": False, "error": "Enter the address of the panels in Send to address first." + (" Found: %s." % ", ".join(found) if found else "")})
        elif method == "POST" and path == "/api/hue-areas":
            data = read_json(self)
            host = data.get("host") if isinstance(data, dict) else None
            key = hub.dmx["hueKey"]
            send_json(self, hub.hue_stream.areas(host, key) if host and valid_host(host) and key else
                      {"ok": False, "areas": [], "error": "Enter the Hue Bridge's address in Send to address, then press Pair with the Hue Bridge."})
        elif method == "POST" and path == "/api/osc-send":
            send_json(self, hub.send_cue_osc(read_json(self)))
        elif method == "POST" and path == "/api/mqtt":
            send_json(self, hub.live_data.publish(read_json(self)))
        elif method == "POST" and path == "/api/stream-start":
            cfg = read_json(self)
            send_json(self, hub.stream_slot(cfg.get("slot") if isinstance(cfg, dict) else 0).start(cfg))
        elif method == "POST" and path == "/api/stream-data":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            data = read_body(self, stream_out.CHUNK_LIMIT)
            session = (query.get("session") or [""])[0]
            if data is None or not session.isdigit():
                send_json(self, {"ok": False, "error": "Expected a piece of the stream."}, 400)
            else:
                send_json(self, hub.stream_slot((query.get("slot") or ["0"])[0]).feed(int(session), data))
        elif method == "POST" and path == "/api/stream-stop":
            cfg = read_json(self)
            send_json(self, hub.stream_slot(cfg.get("slot") if isinstance(cfg, dict) else 0).stop())
        elif method == "GET" and path == "/api/song-split":
            send_json(self, hub.stem_split.info())
        elif method == "POST" and path == "/api/song-split":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            data = read_body(self, stem_split.SONG_LIMIT)
            if data is None:
                send_json(self, {"ok": False, "error": "The song is larger than 400 MB."}, 413)
            else:
                send_json(self, hub.stem_split.start((query.get("name") or [""])[0], data, (query.get("model") or [""])[0]))
        elif method == "GET" and path == "/api/song-split/part":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            job = (query.get("job") or [""])[0]
            data = hub.stem_split.read(int(job), (query.get("part") or [""])[0]) if job.isdigit() else None
            if legacy.header(self.headers, "Bridge") != "1":
                send_json(self, {"error": "The parts of a song require a studio request."}, 403)
            elif data is None:
                send_json(self, {"error": "That part is gone. Split the song again."}, 404)
            else:
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(data)
        elif method == "POST" and path == "/api/song-split/stop":
            read_json(self)
            send_json(self, hub.stem_split.cancel())
        elif method == "POST" and path == "/api/studios-find":
            read_json(self)
            targets = {"255.255.255.255"} | {broadcast_for(ip) for ip in lan_addresses()}
            send_json(self, {"found": hub.studios.find(sorted(targets))})
        elif method == "POST" and path == "/api/studios-show":
            data = read_body(self, SHOW_LIMIT)
            if not data:
                send_json(self, {"error": "The show is empty or larger than 512 MB."}, 413)
            else:
                send_json(self, {"studios": hub.studios.send_show(data)})
        elif method == "POST" and path == "/api/whip":
            send_json(self, stream_out.whip(read_json(self)))
        elif method == "POST" and path == "/api/camera-answer":
            local = ipaddress.ip_address(self.client_address[0]).is_loopback
            send_json(self, {"ok": hub.answer_camera(read_json(self), local)})
        elif method == "POST" and path == "/api/frame":
            self.receive_frame(hub)
        elif method == "POST" and path == "/api/ptz":
            data = read_json(self)
            if not isinstance(data, dict) or not valid_host(data.get("host") or ""):
                send_json(self, {"ok": False, "message": "Enter the camera's IP address or host name."})
            else:
                send_json(self, ptz.send(data["host"], data.get("command"), data, data.get("transport"), data.get("port")))
        elif method == "POST" and path == "/api/power":
            data = read_json(self)
            studio = legacy.header(self.headers, "Studio")
            if not studio or studio != hub.leader or self.lan:
                send_json(self, {"ok": False, "error": "Only the studio on this computer can shut it down."}, 403)
            else:
                send_json(self, hub.power.cancel() if isinstance(data, dict) and data.get("cancel") else hub.power.shut_down())
        elif method == "POST" and path == "/api/laser-arm":
            data = read_json(self)
            studio = legacy.header(self.headers, "Studio")
            if not isinstance(data, dict) or not valid_host(data.get("host") or ""):
                send_json(self, {"ok": False, "error": "Enter the laser DAC's IP address, or find it on the network."})
            elif not studio or studio != hub.leader:
                send_json(self, {"ok": False, "error": "Another studio tab is in charge. Arm the laser there."}, 403)
            else:
                send_json(self, hub.laser.arm(data, studio))
        elif method == "POST" and path == "/api/laser-frame":
            data = read_body(self, laser.MAX_POINTS * 7)
            send_json(self, hub.laser.frame(legacy.header(self.headers, "Laser"), data if data is not None else b"?"))
        elif method == "POST" and path == "/api/laser-stop":
            # From any studio tab, and with nothing to check: stopping always works.
            hub.laser.stop()
            send_json(self, {"ok": True})
        elif method == "POST" and path == "/api/laser-find":
            read_json(self)
            send_json(self, {"found": laser.find(sorted({"255.255.255.255"} | {broadcast_for(ip) for ip in lan_addresses()}))})
        elif method == "POST" and path == "/api/projector":
            data = read_json(self)
            if not isinstance(data, dict) or not valid_host(data.get("host") or ""):
                send_json(self, {"ok": False, "message": "Enter the projector's IP address or host name."})
            elif data.get("kind", "pjlink") == "pjlink":
                port = data.get("port")
                send_json(self, pjlink(data["host"], data.get("command"), data.get("password") or "",
                                       port if type(port) is int else 4352, value=data.get("value")))
            else:
                send_json(self, projectors.control(data["kind"], data["host"], data.get("command"), data.get("password") or "",
                                                   data.get("port"), data.get("value")))
        elif method == "POST" and path == "/api/device":
            data = read_json(self)
            if not isinstance(data, dict) or not valid_host(data.get("host") or ""):
                send_json(self, {"ok": False, "message": "Enter the device's IP address or host name."})
            elif isinstance(data.get("transport"), str) and data["transport"] in switchers.PORTS:
                send_json(self, switchers.control(data["transport"], data["host"], data.get("port"), data.get("text")))
            else:
                send_json(self, projectors.send_raw(data["host"], data.get("port"), data.get("text"), data.get("transport")))
        elif method == "POST" and path == "/api/pjlink":
            data = read_json(self)
            if not isinstance(data, dict):
                data = {}
            port = data.get("port", 4352)
            result = pjlink(data.get("host"), data.get("command"), data.get("password") or "",
                            port if isinstance(port, int) else 4352, value=data.get("value"))
            send_json(self, result)
        else:
            self.send_error(404, "Not found")
        return True


    def change_version(self, hub, data):
        """Look for a new version, fetch it, or start again with it."""
        what = data.get("do") if isinstance(data, dict) else None
        updates = hub.updates
        if updates is None or what not in ("check", "download", "restart"):
            return send_json(self, {"error": "Unknown request."}, 400)
        if self.lan:
            return send_json(self, {"error": "Update a shared server on the server itself."}, 403)
        if what == "restart":
            send_json(self, {"ok": True})
            return hub.restart()
        if what == "check" and data.get("quiet"):
            # The page asks by itself: at most about once a day, and nothing is said when it fails.
            try:
                updates.check(force=False)
            except updater.UpdateError:
                pass
        else:
            updates.run(what)
        send_json(self, updates.info())

    def choose_language(self, hub, data):
        """The language for everyone who uses this computer's studio, remote and guest page."""
        try:
            if hub.accounts is not None:
                raise AccountError("With sign-in on, an administrator chooses the language for everyone.", 403)
            send_json(self, site_language.site.choose(data))
        except AccountError as exc:
            send_json(self, {"error": str(exc)}, exc.status)

    def serve_backups(self, backups, method, what):
        """Backups of the show that lives in this computer's browser (backups.py)."""
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        def value(key):
            return (query.get(key) or [""])[0]
        try:
            if backups is None:
                raise AccountError("With sign-in on, an administrator sets up the backups of the server.", 404)
            if legacy.header(self.headers, "Bridge") != "1":
                raise AccountError("Backups require a studio request.", 403)
            if method == "GET" and what == "/file":
                return self.send_file(backups.file(value("name"), value("rig") == "1"))
            if method == "POST" and what == "/save":
                if not re.fullmatch("[0-9a-f]{64}", value("digest")) or not value("clips").isdecimal():
                    raise AccountError("Bad request.")
                self.close_connection = True  # A refused show is not read to the end.
                size = self.headers.get("Content-Length", "")
                name = backups.save(self.rfile.read, int(size) if size.isdecimal() else 0, value("show"), value("digest"),
                                    int(value("clips")), value("why"))
                return send_json(self, {**backups.info(), "made": name})
            if method == "POST" and what == "/rig":
                rig = read_json(self, MAX_RIG)
                if not isinstance(rig, dict):
                    raise AccountError("Bad request.")
                backups.add_rig(value("name"), json.dumps(rig))
            elif method == "POST" and what == "/settings":
                backups.configure(read_json(self))
            elif method != "GET" or what:
                raise AccountError("Not found.", 404)
            send_json(self, backups.info())
        except AccountError as exc:
            send_json(self, {"error": str(exc)}, exc.status)

    def send_boot_show(self, path):
        self.send_file(path, "The launcher has no show to open. Start it with --show and a file.")

    def send_file(self, path, missing="That file is gone."):
        try:
            source = open(path, "rb") if path else None
        except OSError:
            source = None
        if source is None:
            return send_json(self, {"error": missing}, 404)
        with source:
            left = os.fstat(source.fileno()).st_size
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(left))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            while left > 0:
                data = source.read(min(left, 1 << 20))
                if not data:
                    break
                self.wfile.write(data)
                left -= len(data)

    def send_ndi_input(self, receiver, name=None):
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        source = (name if name is not None else (query.get("source") or [""])[0])[:256]
        try:
            after = int((query.get("after") or ["0"])[0])
        except ValueError:
            after = 0
        preview = not receiver.audio and (query.get("preview") or [""])[0] == "1"
        # A page that can show YUV 4:2:2 gets NDI and OMT pictures at half the size.
        yuv = {"yuv": True} if (receiver is self.hub.video_in or isinstance(receiver, (stream_in.StreamInput, OmtInput))) and (query.get("yuv") or [""])[0] == "1" else {}
        got = receiver.latest(source, after, preview, wait=0.25, **yuv)
        if got is None:
            self.send_response(204)
            self.send_header("Cache-Control", "no-store")
            # The newest sequence number here: a page that kept a higher one from
            # before a launcher restart uses it to start over.
            self.send_header("X-Frame-Seq", str(getattr(receiver, "seq", 0)))
            error_header = "X-Audio-Error" if receiver.audio else "X-Video-Error"
            self.send_header(error_header, receiver.error[:200].encode("ascii", "replace").decode())
            self.end_headers()
            return
        seq, first, second, frame = got
        self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(len(frame)))
        self.send_header("Cache-Control", "no-store")
        if receiver.audio:
            self.send_header("X-Audio-Sample-Rate", str(first))
            self.send_header("X-Audio-Channels", str(second))
        else:
            self.send_header("X-Frame-Width", str(first))
            self.send_header("X-Frame-Height", str(second))
            if yuv and len(frame) == first * second * 2:
                self.send_header("X-Frame-Format", "I422")
            if isinstance(receiver, DepthInput):
                self.send_header("X-Depth-Scale", str(receiver.scale))
        self.send_header("X-Frame-Seq", str(seq))
        try:
            self.end_headers()
            self.wfile.write(frame)
        except ConnectionError:
            # Switching inputs can cancel a pending browser pull.
            pass

    def bridge_owner(self):
        """The account behind a request in LAN bridge mode, or None."""
        store = getattr(self, "accounts", None)
        user = store.session_user(self._token()) if self.lan and store else None
        return user["name"] if user else None

    def serve_ai_video(self, videos, method, action):
        owner = self.bridge_owner()
        if method == "GET" and action == "jobs":
            send_json(self, {"jobs": videos.list(owner)})
        elif method == "GET" and action == "file":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            job = videos.get((query.get("id") or [""])[0], owner)
            try:
                clip = job.file.open("rb") if job and job.file else None
            except OSError:
                clip = None
            if clip is None:
                return send_json(self, {"error": "That clip is no longer here."}, 404)
            with clip:
                self.send_response(200)
                self.send_header("Content-Type", job.mime)
                self.send_header("Content-Length", str(os.fstat(clip.fileno()).st_size))
                self.send_header("Cache-Control", "no-store")
                try:
                    self.end_headers()
                    shutil.copyfileobj(clip, self.wfile, 1 << 20)
                except ConnectionError:
                    pass
        elif method == "POST" and action == "start":
            try:
                send_json(self, videos.start(read_json(self, MAX_REQUEST), owner))
            except VideoError as e:
                send_json(self, {"error": str(e)}, 400)
        elif method == "POST" and action == "remove":
            data = read_json(self)
            send_json(self, {"ok": isinstance(data, dict) and videos.remove(data.get("id"), owner)})
        else:
            send_json(self, {"error": "Unknown request."}, 404)

    def serve_web_page(self, pages, act):
        data = read_json(self)
        if not isinstance(data, dict):
            return send_json(self, {"error": "Expected a JSON object."}, 400)
        # People signed in from other computers each have their own sign-ins on pages.
        owner = self.bridge_owner()
        after = data.get("after")
        try:
            if act:
                return send_json(self, {"ok": pages.act(data.get("page"), data.get("event"), owner)})
            frame, error = pages.latest(data.get("page"), after if isinstance(after, int) else 0, owner)
        except PageError as e:
            return send_json(self, {"error": str(e)}, 400)
        if frame is None:
            return send_json(self, {"error": error} if error else {})
        self.send_response(200)
        self.send_header("Content-Type", frame[1])
        self.send_header("Content-Length", str(len(frame[2])))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Seq", str(frame[0]))
        try:
            self.end_headers()
            self.wfile.write(frame[2])
        except ConnectionError:
            pass

    def receive_frame(self, hub):
        if self.headers.get("Content-Type") != "application/octet-stream":
            return send_json(self, {"error": "Expected application/octet-stream."}, 415)
        try:
            width = int(self.headers.get("X-Frame-Width", "0"))
            height = int(self.headers.get("X-Frame-Height", "0"))
            fps = float(self.headers.get("X-Frame-Rate", "30"))
            length = int(self.headers.get("Content-Length", "-1"))
        except ValueError:
            return send_json(self, {"error": "Bad frame headers."}, 400)
        if not (1 <= width <= MAX_WIDTH and 1 <= height <= MAX_HEIGHT and length == width * height * 4):
            return send_json(self, {"error": "Frame size does not match its width and height."}, 400)
        frame = bytearray(length)
        view = memoryview(frame)
        got = 0
        while got < length:
            n = self.rfile.readinto(view[got:])
            if not n:
                return send_json(self, {"error": "Frame cut short."}, 400)
            got += n
        if hub.video.active():
            hub.video.submit(frame, width, height, fps if 1 <= fps <= 120 else 30.0)
        send_json(self, {"ok": True, "active": hub.video.active()})


def with_address(sdp, address):
    """The SDP with browser-made .local host names replaced by a real address."""
    if not address:
        return sdp
    return re.sub(r"(?m)^(a=candidate:\S+ \d+ \S+ \d+ )[0-9a-fA-F-]+\.local ", lambda m: m.group(1) + address + " ", sdp)


class RemoteServer(TlsServer):
    ca_pem = None

    def __init__(self, address, handler, hub):
        self.hub = hub
        super().__init__(address, handler)


class RemoteHandler(http.server.BaseHTTPRequestHandler):
    """The phone remote: a few static files and a PIN-protected API, nothing else."""

    server_version = "EidolariumRemote/1"

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        send_security_headers(self, PLAIN_POLICY)
        super().end_headers()

    def credential(self, header, name):
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        return legacy.header(self.headers, header) or (query.get(name) or [""])[0]

    def pin_ok(self):
        """With sign-in on, a session token from /api/sign-in; otherwise the PIN."""
        hub = self.server.hub
        if hub.accounts is not None:
            return hub.accounts.session_user(self.credential("Token", "token")) is not None
        return hub.check_pin(self.client_address[0], self.credential("Pin", "pin"))

    def refused(self):
        hub = self.server.hub
        if hub.accounts is not None:
            return send_json(self, {"error": "Sign in again.", "signIn": "account"}, 401)
        return send_json(self, {"error": "Wrong PIN.", "signIn": "pin"}, 401)

    def sign_in(self):
        store = self.server.hub.accounts
        if store is None:
            return send_json(self, {"error": "This remote uses a PIN."}, 404)
        data = read_json(self)
        data = data if isinstance(data, dict) else {}
        name, password = data.get("username"), data.get("password")
        if not isinstance(name, str) or not isinstance(password, str) or len(name) > 64 or len(password) > 1024:
            return send_json(self, {"error": "Enter your name and password."}, 400)
        try:
            user = store.login(name, password, client=self.client_address[0])
        except AccountError as e:
            return send_json(self, {"error": str(e)}, e.status)
        return send_json(self, {"token": store.start_session(user, "Phone remote, " + device_name(self.headers.get("User-Agent"))), "name": user["name"]})

    def static(self, name):
        target = ROOT / name
        try:
            data = target.read_bytes()
        except OSError:
            return self.send_error(404, "Not found")
        self.send_response(200)
        self.send_header("Content-Type", REMOTE_FILES[name])
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        hub = self.server.hub
        path = urllib.parse.urlsplit(self.path).path
        if path in ("/", "/index.html"):
            return self.static("control.html")
        if path == "/" + tls_cert.CA_FILE and self.server.ca_pem:
            self.send_response(200)
            self.send_header("Content-Type", "application/x-x509-ca-cert")
            self.send_header("Content-Length", str(len(self.server.ca_pem)))
            self.end_headers()
            return self.wfile.write(self.server.ca_pem)
        if path.lstrip("/") in REMOTE_FILES:
            return self.static(path.lstrip("/"))
        if not path.startswith("/api/"):
            return self.send_error(404, "Not found")
        if path == "/api/language":
            return send_json(self, site_language.site.info())
        if path == "/api/sign-in-kind":
            return send_json(self, {"signIn": "account" if hub.accounts is not None else "pin"})
        if not self.pin_ok():
            return self.refused()
        if path.startswith("/api/machine/"):
            return self.edited("GET", path[13:])
        if path == "/api/state":
            return send_json(self, hub.state)
        if path == "/api/surfaces":
            return send_json(self, dict(hub.surfaces, version=hub.surfaces_version))
        if path == "/api/prompter":
            return send_json(self, {"script": hub.prompter, "version": hub.prompter_version})
        if path == "/api/stream":
            server, pin, store = self.server, hub.pin, hub.accounts
            token = self.credential("Token", "token")
            signed_in = recheck(lambda: store is None or store.session_user(token) is not None)
            def opened():
                hub.count_remote(1)
            def closed():
                hub.count_remote(-1)
            def alive():
                # Turning the remote off, changing the PIN, or signing out (or
                # removing the person) signs phones out.
                if hub.remote_server is not server or hub.pin != pin or hub.accounts is not store:
                    return False
                return signed_in()
            return stream(self, hub, state_stream(hub), on_open=opened, on_close=closed, alive=alive)
        if path == "/api/preview.jpg":
            data = hub.preview
            if not data:
                return self.send_error(404, "No preview yet")
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return self.wfile.write(data)
        return self.send_error(404, "Not found")

    def edited(self, method, op):
        """Another computer edits the show here (machine.py)."""
        hub = self.server.hub
        if op == "preview" and method == "GET":
            hub.machine.preview_wanted = time.monotonic()
            return machine.send_bytes(self, hub.preview, "image/jpeg")
        return machine.serve(self, hub.machine, method, op, send_json, read_json, here=False)

    def receive_media(self):
        """A photo or video from the phone, into the next free clip slot."""
        mime = self.headers.get("Content-Type", "").split(";")[0].strip().lower()
        if mime not in PHONE_MEDIA_TYPES:
            return send_json(self, {"error": "Send a JPEG, PNG or WebP photo, or an MP4, WebM or MOV video."}, 415)
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        name = "".join(ch for ch in (query.get("name") or ["Phone media"])[0] if ch.isprintable())[:128].strip() or "Phone media"
        try:
            layer = int((query.get("layer") or [""])[0]) - 1
        except ValueError:
            layer = None
        if layer is not None and not 0 <= layer < MAX_CLIP_LAYERS:
            layer = None
        data = read_body(self, phone_media_limit())
        if not data:
            return send_json(self, {"error": "The file is empty or too large."}, 413)
        mid = self.server.hub.add_phone_media(data, mime, name, layer, (query.get("show") or ["0"])[0] == "1")
        return send_json(self, {"ok": bool(mid)}, 200 if mid else 400)

    def receive_lead(self, path):
        """The lead studio sends its state, or a whole show."""
        hub = self.server.hub
        if hub.studios.role not in ("follow", "backup"):
            return send_json(self, {"error": "It is not set to follow or stand by."}, 409)
        if not hub.studio_streams:
            return send_json(self, {"error": "Eidolarium is not open on that computer."}, 409)
        if path == "/api/follow-show":
            data = read_body(self, SHOW_LIMIT)
            if not data or not data.startswith(b"PK"):
                return send_json(self, {"error": "Expected a show package."}, 400)
            hub.add_show(data)
            return send_json(self, {"ok": True})
        return send_json(self, hub.studios.follow(read_json(self), hub.state))

    def receive_camera(self):
        """A phone offers its camera: the studio's answer goes back to it."""
        data = read_json(self)
        data = data if isinstance(data, dict) else {}
        sdp, name = data.get("sdp"), data.get("name")
        if not isinstance(sdp, str) or not sdp.startswith("v=0") or len(sdp) > stream_out.SDP_LIMIT:
            return send_json(self, {"error": "Expected a camera offer."}, 400)
        name = "".join(c for c in name if c.isprintable())[:40].strip() if isinstance(name, str) else ""
        answer = self.server.hub.offer_camera(with_address(sdp, self.client_address[0]), name or "Phone")
        if "sdp" not in answer:
            return send_json(self, {"error": answer["error"]}, 503)
        # The studio on this computer is found at the address the phone already uses.
        here = self.connection.getsockname()[0] if answer["local"] else None
        return send_json(self, {"sdp": with_address(answer["sdp"], here)})

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        if path in ("/api/follow", "/api/follow-show"):
            if not self.pin_ok():
                return self.refused()
            return self.receive_lead(path)
        if path.startswith("/api/machine/"):
            if self.server.hub.accounts is not None:
                return send_json(self, {"error": "Sign-in is on at that computer. Save the show in My shows there and edit it together instead."}, 409)
            if not self.pin_ok():
                return self.refused()
            return self.edited("POST", path[13:])
        if path == "/api/camera":
            if not self.pin_ok():
                return self.refused()
            return self.receive_camera()
        if path == "/api/sign-in":
            return self.sign_in()
        if path == "/api/sign-out":
            store = self.server.hub.accounts
            if store is not None:
                store.end_session(self.credential("Token", "token"))
            return send_json(self, {"ok": True})
        if path == "/api/media":
            if not self.pin_ok():
                return self.refused()
            return self.receive_media()
        if path != "/api/command":
            return self.send_error(404, "Not found")
        if not self.pin_ok():
            return self.refused()
        ok = self.server.hub.push(read_json(self), "remote")
        return send_json(self, {"ok": ok}, 200 if ok else 400)
