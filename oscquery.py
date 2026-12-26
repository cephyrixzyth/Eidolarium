"""OSCQuery for the OSC listener: a JSON description of every /eidolarium address,
served over HTTP on the same port number as OSC (TCP instead of UDP), so
TouchDesigner, Chataigne, Vezér and Open Stage Control can list and browse
Eidolarium's controls without typing addresses. Spec:
https://github.com/Vidvox/OSCQueryProposal

Optional: when the `zeroconf` package is installed, the service is also
announced on the network as _oscjson._tcp so tools find it on their own.
"""

import http.server
import json
import threading
import urllib.parse

# Mirrors TARGETS in performance-model.js; tests/test_oscquery.py keeps them in step.
SET_TARGETS = (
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
)
BUTTONS = (
    ("go", "Next cue with the crossfade"), ("cut", "Cut to the next cue"), ("back", "Previous cue"),
    ("blackout", "Blackout on or off"), ("play", "Pause or resume"), ("freeze", "Freeze frame"),
    ("fade", "Fade to black and back"), ("strobe", "Strobe on or off"), ("autopilot", "Autopilot on or off"),
    ("tap", "Tap tempo"),
)
AUDIO = ("level", "bass", "mid", "treble", "hit", "kick", "snare", "hat", "sub", "lowMid", "highMid", "air",
         "percussive", "harmonic", "drums", "bassline", "voice", "build", "drop", "section")
READ, WRITE, READ_WRITE = 1, 2, 3


def _node(path, kind=None, access=None, description=None, value=None, lo=None, hi=None):
    node = {"FULL_PATH": path}
    if kind:
        node["TYPE"] = kind
    if access is not None:
        node["ACCESS"] = access
    if description:
        node["DESCRIPTION"] = description
    if value is not None:
        node["VALUE"] = [value]
    if lo is not None:
        node["RANGE"] = [{"MIN": lo, "MAX": hi}]
    return node


def _container(path, description, contents):
    return {"FULL_PATH": path, "DESCRIPTION": description, "CONTENTS": contents}


def build_tree(state=None, actions=None):
    """The whole /eidolarium namespace, with current values from the studio state."""
    state = state if isinstance(state, dict) else {}
    num = lambda v: v if isinstance(v, (int, float)) and not isinstance(v, bool) else None
    flag = lambda k: (1 if state.get(k) else 0) if k in state else None
    feedback = {"blackout": "blackout", "play": "playing", "freeze": "frozen", "strobe": "strobe", "autopilot": "autopilot"}
    eidolarium = {}
    for name, text in BUTTONS:
        eidolarium[name] = _node("/eidolarium/" + name, "i", READ_WRITE if name in feedback else WRITE, text,
                            flag(feedback[name]) if name in feedback else None, 0, 1)
    eidolarium["bpm"] = _node("/eidolarium/bpm", "f", READ_WRITE, "Tempo in BPM", num(state.get("bpm")), 20, 300)
    eidolarium["beat"] = _node("/eidolarium/beat", "i", READ_WRITE, "Beat count (send to mark a downbeat, or 1-12 for a beat of the bar)",
                          num(state.get("beat")))
    beat, per = state.get("beat"), state.get("beatsPerBar")
    counted = isinstance(beat, int) and isinstance(per, int) and per > 0
    eidolarium["bar"] = _node("/eidolarium/bar", "i", READ, "Bar count, from 1", beat // per + 1 if counted else None)
    eidolarium["beatInBar"] = _node("/eidolarium/beatInBar", "i", READ, "Beat of the bar, from 1", beat % per + 1 if counted else None)
    eidolarium["text"] = _node("/eidolarium/text", "s", WRITE, "Show a line on the text overlay")
    eidolarium["overlay"] = _container("/eidolarium/overlay", "Overlays, by their place in the list", {
        str(i): _node("/eidolarium/overlay/%d" % i, "f", WRITE, "Switch overlay %d on or off" % i, None, 0, 1) for i in range(1, 25)})
    track = state.get("track") if isinstance(state.get("track"), dict) else {}
    eidolarium["track"] = _node("/eidolarium/track", "sss", READ_WRITE, "The track now playing: title, artist, album")
    if track:
        eidolarium["track"]["VALUE"] = [str(track.get(k) or "") for k in ("title", "artist", "album")]
    for key in ("scene", "cue"):
        value = state.get(key)
        eidolarium[key] = _node("/eidolarium/" + key, "s", READ, "Current " + key, value if isinstance(value, str) else None)
    for key, text in (("dimmer", "Master dimmer"), ("crossfader", "A/B crossfader"), ("speed", "Speed")):
        eidolarium[key] = _node("/eidolarium/" + key, "f", READ, text, num(state.get(key)))
    macros = state.get("macros") if isinstance(state.get("macros"), list) else []
    eidolarium["macro"] = _container("/eidolarium/macro", "Macros", {
        str(i + 1): _node("/eidolarium/macro/%d" % (i + 1), "f", READ_WRITE,
                          (macros[i].get("name") if i < len(macros) and isinstance(macros[i], dict) else None) or "Macro %d" % (i + 1),
                          num(macros[i].get("value")) if i < len(macros) and isinstance(macros[i], dict) else None, 0, 1)
        for i in range(8)
    })
    params = state.get("params") if isinstance(state.get("params"), list) else []
    contents = {}
    for i, p in enumerate(params[:64]):
        if not isinstance(p, dict) or isinstance(p.get("v"), str):
            continue
        path, label = "/eidolarium/param/%d" % (i + 1), str(p.get("label") or "Parameter %d" % (i + 1))
        if isinstance(p.get("v"), list):
            contents[str(i + 1)] = _container(path, label, {
                axis: _node(path + "/" + axis, "f", READ_WRITE, label + " " + axis.upper(), num(v), 0, 1)
                for axis, v in zip("xy", p["v"])})
        else:
            contents[str(i + 1)] = _node(path, "f", READ_WRITE, label, num(p.get("v")), 0, 1)
    eidolarium["param"] = _container("/eidolarium/param", "The running scene's own parameters, 0 to 1", contents)
    eidolarium["set"] = _container("/eidolarium/set", "Controls, 0 to 1 across their range", {
        key: _node("/eidolarium/set/" + key, "f", WRITE, label + " (0 to 1)", None, 0, 1) for key, label, _, _ in SET_TARGETS
    })
    eidolarium["raw"] = _container("/eidolarium/raw", "Controls in their own units", {
        key: _node("/eidolarium/raw/" + key, "f", WRITE, label, None, lo, hi) for key, label, lo, hi in SET_TARGETS
    })
    eidolarium["scene"] = dict(eidolarium["scene"], CONTENTS={
        name: _node("/eidolarium/scene/" + name, "i", WRITE, text, None, 0, 1)
        for name, text in (("next", "Next scene in the library"), ("prev", "Previous scene"), ("random", "Random scene"))
    })
    cues = state.get("cues") if isinstance(state.get("cues"), list) else []
    eidolarium["cue"] = dict(eidolarium["cue"], CONTENTS={
        str(i + 1): _node("/eidolarium/cue/%d" % (i + 1), "i", WRITE, "Take cue %d%s" % (i + 1, ": " + c if isinstance(c, str) and c else ""), None, 0, 1)
        for i, c in enumerate(cues[:99])
    })
    clips = {}
    # The studio reports its grid size; before it has, a new grid's 3 x 8.
    def size(key, default):
        n = state.get(key)
        return n if isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= 32 else default
    columns = size("clipColumns", 8)
    for layer in range(1, size("clipLayers", 3) + 1):
        slots = {str(s): _node("/eidolarium/clip/%d/%d" % (layer, s), "i", WRITE, "Play layer %d slot %d" % (layer, s), None, 0, 1) for s in range(1, columns + 1)}
        slots["stop"] = _node("/eidolarium/clip/%d/stop" % layer, "i", WRITE, "Stop layer %d" % layer, None, 0, 1)
        clips[str(layer)] = _container("/eidolarium/clip/%d" % layer, "Clip layer %d" % layer, slots)
    clips["stop"] = _node("/eidolarium/clip/stop", "i", WRITE, "Stop every clip layer", None, 0, 1)
    clips["column"] = _container("/eidolarium/clip/column", "Launch a whole column", {
        str(c): _node("/eidolarium/clip/column/%d" % c, "i", WRITE, "Launch column %d on every layer" % c, None, 0, 1)
        for c in range(1, columns + 1)})
    eidolarium["clip"] = _container("/eidolarium/clip", "Clip layers", clips)
    audio = state.get("audio") if isinstance(state.get("audio"), dict) else {}
    eidolarium["audio"] = _container("/eidolarium/audio", "What the studio hears (sent as feedback)", {
        key: _node("/eidolarium/audio/" + key, "f", READ, key, num(audio.get(key)), 0, 1) for key in AUDIO
    })
    action_list = actions if actions is not None else state.get("actions")
    if isinstance(action_list, list):
        eidolarium["action"] = _container("/eidolarium/action", "Studio actions", {
            a["id"]: _node("/eidolarium/action/" + a["id"], "i", WRITE, a.get("label") or a["id"], None, 0, 1)
            for a in action_list if isinstance(a, dict) and isinstance(a.get("id"), str) and a["id"].isidentifier()
        })
    return _container("/", "Eidolarium", {"eidolarium": _container("/eidolarium", "Eidolarium controls", eidolarium)})


def host_info(osc_port, name="Eidolarium"):
    return {
        "NAME": name,
        "OSC_PORT": osc_port,
        "OSC_TRANSPORT": "UDP",
        "EXTENSIONS": {"ACCESS": True, "VALUE": True, "RANGE": True, "DESCRIPTION": True, "TYPE": True,
                       "CLIPMODE": False, "UNIT": False, "TAGS": False, "LISTEN": False, "PATH_CHANGED": False},
    }


def find(tree, path):
    """The node at an OSC path, or None."""
    node = tree
    for part in [p for p in path.split("/") if p]:
        node = (node.get("CONTENTS") or {}).get(part)
        if node is None:
            return None
    return node


def answer(tree, path, query, osc_port):
    """(status, body) for an OSCQuery GET."""
    if "HOST_INFO" in query:
        return 200, host_info(osc_port)
    node = find(tree, urllib.parse.unquote(path))
    if node is None:
        return 404, None
    attr = next((q for q in query if q in ("VALUE", "TYPE", "RANGE", "ACCESS", "DESCRIPTION", "FULL_PATH", "CONTENTS")), None)
    if attr:
        if attr not in node:
            return 204, None
        return 200, {attr: node[attr]}
    return 200, node


class _Handler(http.server.BaseHTTPRequestHandler):
    server_version = "EidolariumOSCQuery/1"

    def log_message(self, fmt, *args):
        pass

    def do_GET(self):  # noqa: N802 (http.server naming)
        parts = urllib.parse.urlsplit(self.path)
        query = [q.split("=")[0] for q in parts.query.split("&") if q]
        status, body = answer(self.server.tree(), parts.path or "/", query, self.server.osc_port)
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", "*")
        if body is None:
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        data = json.dumps(body).encode()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class OscQueryServer:
    """Serves the tree on TCP `port`; `tree` is a function returning it fresh."""

    def __init__(self, port, tree, osc_port=None):
        self.httpd = http.server.ThreadingHTTPServer(("0.0.0.0", port), _Handler)
        self.httpd.daemon_threads = True
        self.httpd.tree = tree
        self.httpd.osc_port = osc_port or port
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.zeroconf = None
        self._announce()

    def _announce(self):
        try:
            import socket
            from zeroconf import ServiceInfo, Zeroconf
        except ImportError:
            return
        try:
            address = socket.gethostbyname(socket.gethostname())
            info = ServiceInfo("_oscjson._tcp.local.", "Eidolarium._oscjson._tcp.local.",
                               addresses=[socket.inet_aton(address)], port=self.port)
            self.zeroconf = Zeroconf()
            self.zeroconf.register_service(info)
            self.info = info
        except Exception:
            self.zeroconf = None

    def close(self):
        if self.zeroconf:
            try:
                self.zeroconf.unregister_service(self.info)
                self.zeroconf.close()
            except Exception:
                pass
        self.httpd.shutdown()
        self.httpd.server_close()
