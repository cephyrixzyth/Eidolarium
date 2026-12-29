#!/usr/bin/env python3
"""Eidolarium MCP server: lets an AI assistant run the show through the control bridge.

Start Eidolarium with launch.py and open the studio, then register this file with an
MCP client as a stdio server, for example:

    claude mcp add eidolarium -- python3 /path/to/eidolarium/eidolarium_mcp.py

It speaks the Model Context Protocol over standard input and output, uses only the
Python standard library, and forwards each tool call to the launcher's local REST API
(see docs/control-bridge.md). Set EIDOLARIUM_URL if the studio is not on
http://127.0.0.1:4863/.
"""

import base64
import json
import os
import pathlib
import re
import sys
import urllib.error
import urllib.request

SERVER_INFO = {"name": "eidolarium", "version": "1.0.0"}
PROTOCOL_VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
TIMEOUT = 5
# The studio may be asking its operator first (Settings, AI assistants).
ASK_TIMEOUT = 40
MAX_SHADER = 128000

# Actions a remote controller may run. Opening windows, fullscreen, Learn, Settings
# and help need a click in the studio, so they are left out (REMOTE_BLOCKED in
# bridge-client.js).
ACTIONS = [
    "togglePlay", "blackout", "fadeBlack", "freeze", "nextCue", "cutCue", "prevCue", "nextSong", "prevSong",
    "nextScene", "prevScene", "randomScene", "speedUp", "speedDown", "speedReset",
    "dimUp", "dimDown", "tap", "autopilot", "strobe", "xfadeAuto", "swapAB",
    "knobPage", "nextLayer", "textNext", "textPrev", "textClear", "logoHit", "fxReset", "laserStop", "still", "record", "replay", "replayClip",
]
# [id, label, min, max], matching TARGETS in performance-model.js.
CONTROLS = [
    ("control.intensity", "Intensity", 0, 1),
    ("control.scale", "Scale", 0, 1),
    ("control.motion", "Motion", 0, 1),
    ("control.hue", "Hue shift", 0, 1),
    ("playback.speed", "Speed", 0.1, 4),
    ("look.dimmer", "Master dimmer", 0, 1),
    ("look.brightness", "Brightness", 0, 2),
    ("look.contrast", "Contrast", 0, 2),
    ("look.saturation", "Saturation", 0, 3),
    ("look.hue", "Hue rotate", -180, 180),
    ("look.blur", "Soften", 0, 12),
    ("audio.gain", "Audio sensitivity", 0, 4),
    ("perf.crossfader", "A/B crossfader", 0, 1),
    ("strobe.rate", "Strobe rate", 0.5, 20),
    ("strobe.duty", "Strobe length", 0.05, 0.9),
    ("fx.zoom", "Zoom", 0.5, 3),
    ("fx.kaleido", "Kaleidoscope segments", 0, 16),
    ("fx.kaleidoSpin", "Kaleidoscope spin", -2, 2),
    ("fx.split", "RGB split", 0, 1),
    ("fx.pixel", "Pixelate", 1, 64),
    ("fx.trails", "Trails", 0, 0.97),
    ("fx.slice", "Glitch slices", 0, 1),
    ("fx.blocks", "Glitch blocks", 0, 1),
    ("fx.vhs", "VHS tape", 0, 1),
    ("fx.crt", "CRT screen", 0, 1),
    ("fx.themeMix", "Colour theme amount", 0, 1),
    ("play.length", "Play: length", 0, 1),
    ("play.size", "Play: size", 0, 1),
    ("play.count", "Play: how many", 0, 1),
    ("play.spread", "Play: reach", 0, 1),
    ("play.speed", "Play: speed", 0, 1),
    ("play.wobble", "Play: wobble", 0, 1),
    ("play.roam", "Play: how far it goes", 0, 1),
    ("play.hue", "Play: colour", 0, 1),
    ("play.hueSpread", "Play: colour range", 0, 1),
    ("play.copies", "Play: copies", 1, 12),
    ("play.driftX", "Play: scroll sideways", -1, 1),
    ("play.driftY", "Play: scroll up and down", -1, 1),
    ("play.zoom", "Play: pull in, push out", -1, 1),
    ("play.twist", "Play: twist", -1, 1),
    ("play.turn", "Play: colours change", 0, 1),
    ("play.opacity", "Play: opacity", 0, 1),
]
CONTROL_RANGES = {c[0]: (c[2], c[3]) for c in CONTROLS}


def _schema(properties, required=()):
    return {"type": "object", "properties": properties, "required": list(required), "additionalProperties": False}


TOOLS = [
    {
        "name": "get_show_state",
        "title": "Get show state",
        "description": "Read what Eidolarium is doing now: show name, live scene, current cue, cue names, "
        "tempo, dimmer, macros and the scene grid (scene ids usable with load_scene). "
        "Also says whether a studio tab is open to act on commands.",
        "inputSchema": _schema({}),
        "annotations": {"readOnlyHint": True},
    },
    {
        "name": "go_to_cue",
        "title": "Take a cue",
        "description": "Take a cue from the cue list by its number, counting from 1, with its crossfade.",
        "inputSchema": _schema({"cue": {"type": "integer", "minimum": 1, "maximum": 10000}}, ["cue"]),
    },
    {
        "name": "run_action",
        "title": "Run a studio action",
        "description": "Press a studio button: playback (togglePlay, freeze), blackout and fades, cue and scene "
        "stepping, speed and dimmer nudges, tap tempo, autopilot, strobe, the A/B crossfade (xfadeAuto, swapAB), "
        "text overlay lines, resetting master effects, stopping the laser, saving a still or starting and stopping a recording.",
        "inputSchema": _schema({"action": {"type": "string", "enum": ACTIONS}}, ["action"]),
    },
    {
        "name": "set_control",
        "title": "Set a control",
        "description": "Set a live control. By default value runs from 0 to 1 across the control's range; "
        "set units to 'native' to give the control's own units. Ranges: "
        + "; ".join("%s (%s) %g to %g" % c for c in CONTROLS) + ".",
        "inputSchema": _schema(
            {
                "control": {"type": "string", "enum": [c[0] for c in CONTROLS]},
                "value": {"type": "number"},
                "units": {"type": "string", "enum": ["normalized", "native"], "default": "normalized"},
            },
            ["control", "value"],
        ),
    },
    {
        "name": "set_macro",
        "title": "Set a macro",
        "description": "Move one of the eight performance macro faders, numbered 1 to 8, to a position from 0 to 1.",
        "inputSchema": _schema(
            {"macro": {"type": "integer", "minimum": 1, "maximum": 8}, "value": {"type": "number", "minimum": 0, "maximum": 1}},
            ["macro", "value"],
        ),
    },
    {
        "name": "load_scene",
        "title": "Load a scene",
        "description": "Make a scene from the library live, by the id get_show_state lists for it.",
        "inputSchema": _schema({"scene_id": {"type": "string", "minLength": 1, "maxLength": 200}}, ["scene_id"]),
    },
    {
        "name": "show_text",
        "title": "Show text",
        "description": "Show a line on the text overlay, up to 400 characters. An empty string hides the overlay.",
        "inputSchema": _schema({"text": {"type": "string", "maxLength": 400}}, ["text"]),
    },
    {
        "name": "get_program_snapshot",
        "title": "See the program",
        "description": "Take a JPEG still of what the program output shows right now, to check the look before or after a change.",
        "inputSchema": _schema({"width": {"type": "integer", "minimum": 64, "maximum": 1920,
                                          "description": "Image width in pixels. Default 960."}}),
        "annotations": {"readOnlyHint": True},
    },
    {
        "name": "set_tempo",
        "title": "Set the tempo",
        "description": "Set the show tempo in beats per minute, from 20 to 300.",
        "inputSchema": _schema({"bpm": {"type": "number", "minimum": 20, "maximum": 300}}, ["bpm"]),
    },
    {
        "name": "preview_scene",
        "title": "Try a scene out of sight",
        "description": "Draw a scene from the library, or ISF or Shadertoy shader source, away from the program and "
        "return a picture. The audience sees nothing. A shader that does not compile returns the compiler's error with "
        "its line numbers. Do this before load_scene or add_shader.",
        "inputSchema": _schema({
            "scene_id": {"type": "string", "minLength": 1, "maxLength": 200},
            "shader_source": {"type": "string", "maxLength": MAX_SHADER},
            "seconds": {"type": "number", "minimum": 0, "maximum": 20, "description": "How far into the scene. Default 2."},
        }),
        "annotations": {"readOnlyHint": True},
    },
    {
        "name": "add_shader",
        "title": "Add a shader to the show",
        "description": "Save ISF or Shadertoy shader source as a new scene in this show, without making it live. "
        "Returns the scene id for load_scene.",
        "inputSchema": _schema({
            "name": {"type": "string", "minLength": 1, "maxLength": 96},
            "shader_source": {"type": "string", "minLength": 1, "maxLength": MAX_SHADER},
        }, ["name", "shader_source"]),
    },
    {
        "name": "list_scene_parameters",
        "title": "List the live scene's parameters",
        "description": "List the parameters of the scene that is live, with their number, range and current value.",
        "inputSchema": _schema({}),
        "annotations": {"readOnlyHint": True},
    },
    {
        "name": "set_scene_parameter",
        "title": "Move a scene parameter",
        "description": "Move a parameter of the live scene, by its number from list_scene_parameters, to a position "
        "from 0 to 1 across its range.",
        "inputSchema": _schema(
            {"parameter": {"type": "integer", "minimum": 1, "maximum": 1000}, "value": {"type": "number", "minimum": 0, "maximum": 1}},
            ["parameter", "value"],
        ),
    },
    {
        "name": "get_diagnostics",
        "title": "Read messages and errors",
        "description": "Read the studio's latest notices and errors, the picture size and the graphics chip. "
        "Use it when a change did not do what was expected.",
        "inputSchema": _schema({}),
        "annotations": {"readOnlyHint": True},
    },
    {
        "name": "search_docs",
        "title": "Search the manual",
        "description": "Search Eidolarium's own documentation and return the sections that fit best. Works without a studio open.",
        "inputSchema": _schema({"query": {"type": "string", "minLength": 2, "maxLength": 200}}, ["query"]),
        "annotations": {"readOnlyHint": True},
    },
]


class ToolError(Exception):
    pass


class Studio:
    def __init__(self, base):
        self.base = base.rstrip("/") + "/"

    def _call(self, method, path, body=None, timeout=TIMEOUT):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("X-Eidolarium-Bridge", "1")
        req.add_header("X-Eidolarium-Client", "mcp")
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                return json.loads(res.read() or b"null")
        except urllib.error.HTTPError as e:
            if e.code in (429, 503, 504):
                try:
                    raise ToolError(str(json.loads(e.read())["error"]))
                except (ValueError, KeyError, TypeError):
                    pass
            if e.code == 400:
                raise ToolError("Eidolarium rejected the command.")
            if e.code in (403, 404):
                raise ToolError(
                    "Eidolarium at %s refused the request (HTTP %d). Start it with python launch.py, "
                    "not in Docker or with --web-only, and use a 127.0.0.1 or localhost EIDOLARIUM_URL." % (self.base, e.code)
                )
            raise ToolError("Eidolarium answered HTTP %d." % e.code)
        except (urllib.error.URLError, OSError) as e:
            raise ToolError("Eidolarium is not running at %s (%s). Start it with python launch.py." % (self.base, getattr(e, "reason", e)))

    def snapshot(self, width):
        req = urllib.request.Request(self.base + "api/snapshot.jpg?width=%d" % width)
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT + 2) as res:
                return res.read()
        except urllib.error.HTTPError as e:
            if e.code == 503:
                raise ToolError("No studio tab answered. Open the studio in a browser.")
            if e.code in (403, 404):
                raise ToolError("Eidolarium at %s refused the request (HTTP %d)." % (self.base, e.code))
            raise ToolError("Eidolarium answered HTTP %d." % e.code)
        except (urllib.error.URLError, OSError) as e:
            raise ToolError("Eidolarium is not running at %s (%s). Start it with python launch.py." % (self.base, getattr(e, "reason", e)))

    def connected(self):
        info = self._call("GET", "api/info")
        return bool(isinstance(info, dict) and info.get("studioConnected"))

    def state(self):
        return {"studioConnected": self.connected(), "state": self._call("GET", "api/state")}

    def send(self, command):
        answer = self._call("POST", "api/command", command, ASK_TIMEOUT)
        if isinstance(answer, dict) and answer.get("error"):
            raise ToolError(str(answer["error"]))
        if not self.connected():
            return "Sent, but no studio tab is open, so nothing will happen until one is. Open the studio in a browser."
        return "Done."

    def ask(self, kind, **details):
        answer = self._call("POST", "api/ask", dict(details, kind=kind), ASK_TIMEOUT)
        if not isinstance(answer, dict):
            raise ToolError("The studio's answer could not be read.")
        if answer.get("error"):
            raise ToolError(str(answer["error"]))
        return answer


# Notes about other programs and pages about publishing, not the manual.
NOT_MANUAL = re.compile(r"competitor|-review|dockerhub|renamed|local-reference")
SMALL_WORDS = set("a an and are can do does for from how in is it my of on or set the to up use using what with you".split())


def doc_sections(folder):
    """(page, heading, text) for each section of the manual."""
    root = pathlib.Path(folder)
    for page in [root / "README.md"] + sorted((root / "docs").glob("*.md")):
        if NOT_MANUAL.search(page.name):
            continue
        try:
            text = page.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        heading, lines = page.stem, []
        for line in text.splitlines():
            if re.match(r"#{1,4} ", line):
                if any(x.strip() for x in lines):
                    yield page.name, heading, "\n".join(lines).strip()
                heading, lines = line.lstrip("# ").strip(), []
            else:
                lines.append(line)
        if any(x.strip() for x in lines):
            yield page.name, heading, "\n".join(lines).strip()


def search_docs(query, folder=None, limit=4, length=1800):
    words = {w for w in re.findall(r"[\w-]+", query.lower()) if len(w) > 1} - SMALL_WORDS
    # "projectors" should find "projector" as well.
    stems = {w[:-1] if len(w) > 4 and w.endswith("s") else w for w in words}
    sections = list(doc_sections(folder or pathlib.Path(__file__).resolve().parent))
    rarity = {w: sum(w in (h + " " + t).lower() for _, h, t in sections) for w in stems}
    ranked = []
    for page, heading, text in sections:
        low, title = text.lower(), heading.lower()
        score = 0.0
        for w in stems:
            if rarity[w]:
                hits = low.count(w)
                score += (hits / (hits + 2.0) + (2 if w in title else 0)) * (len(sections) / rarity[w]) ** 0.5
        if score:
            ranked.append((score, page, heading, text, low))
    ranked.sort(key=lambda r: -r[0])
    found = []
    for _, page, heading, text, low in ranked[:limit]:
        if len(text) > length:
            # The part of a long section around its first match.
            first = min((low.find(w) for w in stems if w in low), default=0)
            start = max(0, min(first - length // 4, len(text) - length))
            text = ("..." if start else "") + text[start:start + length] + ("..." if start + length < len(text) else "")
        found.append("# %s (%s)\n%s" % (heading, page, text))
    return "\n\n".join(found)


def _number(args, key, lo=None, hi=None):
    v = args.get(key)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v:
        raise ToolError("%s must be a number." % key)
    if (lo is not None and v < lo) or (hi is not None and v > hi):
        raise ToolError("%s must be between %g and %g." % (key, lo, hi))
    return v


def _integer(args, key, lo, hi):
    v = args.get(key)
    if isinstance(v, bool) or not isinstance(v, int) or not lo <= v <= hi:
        raise ToolError("%s must be a whole number from %d to %d." % (key, lo, hi))
    return v


def run_tool(studio, name, args):
    if not isinstance(args, dict):
        raise ToolError("Arguments must be an object.")
    if name == "get_show_state":
        return json.dumps(studio.state(), indent=1)
    if name == "go_to_cue":
        return studio.send({"type": "cue", "index": _integer(args, "cue", 1, 10000) - 1})
    if name == "run_action":
        if args.get("action") not in ACTIONS:
            raise ToolError("action must be one of: " + ", ".join(ACTIONS) + ".")
        return studio.send({"type": "action", "id": args["action"]})
    if name == "set_control":
        control = args.get("control")
        if control not in CONTROL_RANGES:
            raise ToolError("control must be one of: " + ", ".join(CONTROL_RANGES) + ".")
        units = args.get("units", "normalized")
        if units not in ("normalized", "native"):
            raise ToolError("units must be normalized or native.")
        lo, hi = (0, 1) if units == "normalized" else CONTROL_RANGES[control]
        value = _number(args, "value", lo, hi)
        return studio.send({"type": "set", "target": control, "value": value, "normalized": units == "normalized"})
    if name == "set_macro":
        macro = _integer(args, "macro", 1, 8)
        return studio.send({"type": "macro", "index": macro - 1, "value": _number(args, "value", 0, 1)})
    if name == "load_scene":
        scene = args.get("scene_id")
        if not isinstance(scene, str) or not 0 < len(scene) <= 200:
            raise ToolError("scene_id must be a scene id from get_show_state.")
        return studio.send({"type": "scene", "id": scene})
    if name == "show_text":
        text = args.get("text")
        if not isinstance(text, str) or len(text) > 400:
            raise ToolError("text must be a string of up to 400 characters.")
        return studio.send({"type": "text", "text": text})
    if name == "get_program_snapshot":
        width = 960 if args.get("width") is None else _integer(args, "width", 64, 1920)
        jpeg = studio.snapshot(width)
        return [{"type": "image", "data": base64.b64encode(jpeg).decode("ascii"), "mimeType": "image/jpeg"}]
    if name == "set_tempo":
        return studio.send({"type": "tempo", "bpm": _number(args, "bpm", 20, 300)})
    if name == "preview_scene":
        scene, source = args.get("scene_id"), args.get("shader_source")
        if isinstance(source, str) and source:
            question = {"source": source}
        elif isinstance(scene, str) and 0 < len(scene) <= 200:
            question = {"sceneId": scene}
        else:
            raise ToolError("Give a scene_id from get_show_state, or shader_source.")
        if len(source or "") > MAX_SHADER:
            raise ToolError("The shader is too long.")
        question["seconds"] = 2 if args.get("seconds") is None else _number(args, "seconds", 0, 20)
        head, _, data = str(studio.ask("preview", **question).get("image")).partition(",")
        if head != "data:image/jpeg;base64" or not data:
            raise ToolError("The studio could not draw that scene.")
        return [{"type": "image", "data": data, "mimeType": "image/jpeg"}]
    if name == "add_shader":
        title, source = args.get("name"), args.get("shader_source")
        if not isinstance(title, str) or not 0 < len(title.strip()) <= 96:
            raise ToolError("name must be a string of 1 to 96 characters.")
        if not isinstance(source, str) or not 0 < len(source) <= MAX_SHADER:
            raise ToolError("shader_source must be shader code of up to %d characters." % MAX_SHADER)
        answer = studio.ask("add_shader", name=title, source=source)
        return "Added. Its scene id is %s." % answer.get("sceneId")
    if name == "list_scene_parameters":
        return json.dumps(studio.ask("parameters").get("parameters"), indent=1)
    if name == "set_scene_parameter":
        index = _integer(args, "parameter", 1, 1000)
        return studio.send({"type": "param", "index": index - 1, "value": _number(args, "value", 0, 1)})
    if name == "get_diagnostics":
        return json.dumps(studio.ask("diagnostics"), indent=1)
    if name == "search_docs":
        query = args.get("query")
        if not isinstance(query, str) or not 2 <= len(query.strip()) <= 200:
            raise ToolError("query must be a string of 2 to 200 characters.")
        return search_docs(query) or "Nothing in the manual matches that."
    raise KeyError(name)


def handle(studio, message):
    """Return the response for one JSON-RPC message, or None for a notification."""
    if not isinstance(message, dict) or message.get("jsonrpc") != "2.0":
        return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid request"}}
    method, mid = message.get("method"), message.get("id")
    if "id" not in message:
        return None
    params = message.get("params")
    if not isinstance(params, dict):
        params = {}

    def ok(result):
        return {"jsonrpc": "2.0", "id": mid, "result": result}

    if method == "initialize":
        asked = params.get("protocolVersion")
        return ok({
            "protocolVersion": asked if asked in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0],
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": SERVER_INFO,
            "instructions": "Controls a running Eidolarium show. "
            "Call get_show_state first to see the cues and scenes, and preview_scene before putting anything live. "
            "The operator may be asked to allow each change; do not repeat a change they refused.",
        })
    if method == "ping":
        return ok({})
    if method == "tools/list":
        return ok({"tools": TOOLS})
    if method == "tools/call":
        name = params.get("name")
        try:
            result = run_tool(studio, name, params.get("arguments") or {})
            content = result if isinstance(result, list) else [{"type": "text", "text": result}]
            return ok({"content": content, "isError": False})
        except ToolError as e:
            return ok({"content": [{"type": "text", "text": str(e)}], "isError": True})
        except KeyError:
            return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32602, "message": "Unknown tool: %s" % name}}
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "Method not found: %s" % method}}


def main():
    studio = Studio(os.environ.get("EIDOLARIUM_URL") or os.environ.get("PRISM_URL") or "http://127.0.0.1:4863/")
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except ValueError:
            reply = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
        else:
            reply = handle(studio, message)
        if reply is not None:
            sys.stdout.write(json.dumps(reply) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
