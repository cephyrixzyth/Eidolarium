#!/usr/bin/env python3
"""Turn a Resolume composition (.avc) into an Eidolarium show package.

    python tools/import_resolume.py "My Pack/My Pack.avc" -o my-pack.zip

Reads the composition's layers and clip slots, converts every clip it uses with
ffmpeg into a video a browser can play (Resolume's DXV and other codecs cannot
play in a browser), and writes a "show with media" package: open it in Eidolarium
Stage with Open show, and the clips arrive in the Clip layers panel in the same
layers and columns, with the layer names, opacity, blend modes, sizes and effects.

Everything runs on this computer, from your own copy of the composition. The
converted clips are kept in a folder beside the package (<package>-clips), so a
second run only converts what changed.

What does not carry over is listed in a report printed at the end and saved as
<package>.report.txt: generators, some effects and other settings Eidolarium's
clip layers do not have. Resolume does not publish how its effects are calculated,
so the ones that do carry over are close matches, not copies.

Needs ffmpeg and ffprobe on PATH (or --ffmpeg / --ffprobe). Python 3.9+, no
other packages.
"""

import argparse
import base64
import concurrent.futures
import hashlib
import json
import ntpath
import os
import re
import shutil
import subprocess
import sys
import threading
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

# The clip grid's limits (clip-layers.js MAX_CLIP_LAYERS / MAX_CLIP_SLOTS).
MAX_LAYERS = 32
MAX_COLUMNS = 32
# show-package.js reads plain zips without ZIP64: each entry and the whole file under 4 GiB.
ZIP_LIMIT = 0xFFFFFFFE
# Eidolarium's show formats (project.js FORMATS).
FORMATS = {
    "hd": (1280, 720),
    "full": (1920, 1080),
    "uhd": (3840, 2160),
    "dual": (3840, 1080),
    "portrait": (1080, 1920),
    "dome": (2048, 2048),
    "dome4k": (4096, 4096),
}
# Resolume mixers and the canvas blend modes Eidolarium's clip layers use (clip-layers.js CLIP_BLENDS).
BLENDS = {
    "add": "lighter",
    "screen": "screen",
    "alpha": "source-over",
    "multiply": "multiply",
    "overlay": "overlay",
    "difference": "difference",
    "lighten": "lighten",
}
BLEND_NAMES = {
    "lighter": "Add",
    "screen": "Screen",
    "source-over": "Normal",
    "multiply": "Multiply",
    "overlay": "Overlay",
    "difference": "Difference",
    "lighten": "Lighten",
}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp", ".gif", ".tif", ".tiff", ".tga", ".webp"}
# Resolume's Transport "Play Mode": Loop, Bounce, Random, Play Once and Clear, Play Once and Hold.
PLAY_MODES = {0: "loop", 1: "pingpong", 3: "stop", 4: "hold"}
# A layer's "Auto Size" (Off, Fill, Fit, Stretch) as the clip's fit (clip-layers.js CLIP_FITS).
AUTO_SIZES = {0: "original", 1: "fill", 2: "fit", 3: "stretch"}
# A layer's "Mask Mode"; 0, the default, is off. The file has only the number: 1 is read as One Below.
MASK_MODES = {1: "mask-one", 2: "mask-all"}
# Effect mixers clip-fx.js has (FX_BLENDS).
FX_BLENDS = {"alpha": "normal", "add": "add", "screen": "screen", "lighten": "lighten"}
MAX_CLIP_FX = 12
MASK_WIDTH = 960
MAX_MASK_IMAGE = 300000
# Resolume effects and the clip-fx.js effect each becomes: {Resolume setting: (ours, factor, lowest, highest)}.
# Lowest and highest are the setting's whole range in Resolume, used when it is animated over all of it.
EFFECTS = {
    "Levels": ("levels", {"Base": ("base", 1, 0, 1), "Ratio": ("ratio", 1, 0, 1)}),
    "HueRotate": ("hue", {"Hue Rotate": ("hue", 1, 0, 1), "Sat. Scale": ("sat", 2, 0, 1)}),
    "Colorize": ("colorize", {"Color": ("color",), "Contrast": ("contrast", 1, 0, 1)}),
    "Mirror": ("mirror", {"X": ("x", 1, 0, 1), "Flip X": ("flip",)}),
    "Slide": ("slide", {"X": ("x", 1, 0, 1), "Y": ("y", 1, 0, 1)}),
    "AutoMask": ("automask", {"Contrast": ("contrast", 1, 0, 1)}),
    "RoundMask": ("roundmask", {"Size": ("size", 1, 0, 1), "Blur": ("blur", 1, 0, 1), "Invert": ("invert",)}),
    "Mask": ("mask", {"Invert": ("invert",)}),
    "EdgeDetection": ("edges", {"Multiplier": ("amount", 1, 0, 1), "Color": ("color",)}),
    "Polkadot": ("polkadot", {"Dot Size": ("size", 1, 0, 0.5)}),
    "Triangulate": ("triangles", {"Scale": ("size", 1, 0, 0.5)}),
    "Blur": ("blur", {"Gaussian": ("amount", 1, 0, 1)}),
    "Trails": ("trails", {"Feedback": ("feedback", 1, 0, 1)}),
    "FrameBlend": ("frameblend", {"Mix": ("amount", 1, 0, 1)}),
}
STILL_SECONDS = 2
CLIP_CHUNK = 4 * 1024 * 1024


class ImportError_(Exception):
    """A problem the person can fix: a missing file, a broken composition, no ffmpeg."""


# ── Reading the composition ─────────────────────────────────────────────────


def _param(node, name, tag=None):
    """The value attribute of a direct child parameter called `name`, or None."""
    if node is None:
        return None
    for p in node:
        if p.get("name") == name and (tag is None or p.tag == tag):
            return p.get("value")
    return None


def _number(text, default=None):
    try:
        return float(text)
    except (TypeError, ValueError):
        return default


def _mixer(track):
    """The blend mixer's name (Add, Screen, Alpha…) of a video track, or None."""
    if track is None:
        return None
    for mixer in track.findall("ChoosableMixer"):
        if mixer.get("name") == "Blend":
            for rp in mixer.findall("RenderPass"):
                return rp.get("name")
    return None


def _duration(param, phase, tempo):
    """Seconds one run of an animated setting takes."""
    source = param.find("DurationSource")
    source = source.attrib if source is not None else {}
    beats = phase.find("Beats_double")
    beats = _number(beats.get("numManualBeats") if beats is not None else None, 4)
    user = _number(source.get("userDuration"))
    if user and phase.get("defaultBeatsDuration") is None:
        seconds = user
    elif re.fullmatch(r"[\d.]+s", source.get("defaultDuration", "")) and phase.get("defaultBeatsDuration") is None:
        seconds = float(source["defaultDuration"][:-1])
    else:
        seconds = beats * 60 / tempo
    speed = _number(_param(phase.find("Params"), "Speed"), 1.0) or 1.0
    return min(3600.0, max(0.05, seconds / speed))


def _settings(node, tempo):
    """An effect's own settings: {name: value}, and {name: movement} for the animated ones."""
    values, moves = {}, {}
    params = node.find("Params")
    for p in params if params is not None else ():
        name = p.get("name")
        if p.tag == "ParamPixels":
            values[name] = p.get("fileName") or ""
            continue
        if not name or p.get("value") is None:
            continue
        values[name] = _number(p.get("value"), p.get("value"))
        phase = next((c for c in p if c.tag in ("PhaseSourceTimeline", "PhaseSourceTransportTimeline")), None)
        if phase is None:
            continue
        inside = phase.find("Params")
        direction = _number(_param(inside, "PlayDirection"), 2)
        if direction == 1:
            continue  # paused: it stays at its value
        ends = next((c for c in p.findall("ValueRange") if c.get("name") == "startStop"), None)
        moves[name] = {
            "from": _number(ends.get("min")) if ends is not None else None,
            "to": _number(ends.get("max")) if ends is not None else None,
            "seconds": round(_duration(p, phase, tempo), 3),
            "mode": {1: "pingpong", 2: "random"}.get(int(_number(_param(inside, "PlayMode"), 0)), "loop"),
            "back": direction == 0,
        }
    return values, moves


def _chain(track, tempo=120.0):
    """The effects on a video track, in the order Resolume applies them."""
    chain = track.find("RenderPass") if track is not None else None
    out = []
    for rp in chain.findall("RenderPass") if chain is not None else ():
        name = rp.get("name") or rp.get("type") or "Effect"
        inner = rp.find("RenderPass")
        values, moves = _settings(inner if inner is not None else rp, tempo)
        outer = rp.find("Params")
        mixer = rp.find("ChoosableMixer/RenderPass")
        out.append({
            "name": name,
            "values": values,
            "moves": moves,
            "off": _param(outer, "Bypassed") == "1",
            "mix": min(1.0, max(0.0, _number(_param(outer, "Opacity"), 1.0))) if inner is not None else 1.0,
            "blend": (mixer.get("name") if mixer is not None else None) or "Alpha",
        })
    return out


def _effect_names(chain):
    """The chain's effects without an untouched Transform."""
    return [e["name"] for e in chain
            if e["name"] != "RenderPassChain" and (e["name"] not in ("Transform", "ScreenLayerTransform") or e["values"])]


def _hex(value):
    """Resolume keeps a colour as one number: alpha, blue, green, red from the top byte down."""
    n = int(value)
    return "#%02x%02x%02x" % (n & 255, n >> 8 & 255, n >> 16 & 255)


def _transform(effect, width, height, lost, where):
    """Resolume's Transform (pixels, percent, degrees) as a Position effect."""
    v, moves = effect["values"], effect["moves"]
    get = lambda name, default: _number(v.get(name), default)  # noqa: E731
    fx = {"type": "transform"}
    size = {"scaleX": get("Scale W", 100) / 100, "scaleY": get("Scale H", 100) / 100}
    for axis, key in (("Rotation Y", "scaleX"), ("Rotation X", "scaleY")):
        turn = get(axis, 0)
        if abs(abs(turn) - 180) < 0.5:
            size[key] = -size[key]  # seen from behind: mirrored
        elif abs(turn) > 0.5 or axis in moves:
            lost.append("%s: Transform's %s (Eidolarium's clips stay flat)" % (where, axis))
    for name in ("Anchor X", "Anchor Y"):
        if abs(get(name, 0)) > 0.5:
            lost.append("%s: Transform's %s" % (where, name))
    turn = get("Rotation Z", 0) % 180
    if "Rotation Z" not in moves and abs(turn - 90) < 0.5:
        # Width and height are the frame's, after the turn; Eidolarium's are the picture's own.
        size = {"scaleX": size["scaleY"], "scaleY": size["scaleX"]}
    elif abs(size["scaleX"]) != abs(size["scaleY"]) and ("Rotation Z" in moves or min(turn, 180 - turn) > 0.5):
        lost.append("%s: Transform's separate width and height may be turned differently" % where)
    for key, factor in size.items():
        fx[key] = round(get("Scale", 100) / 100 * factor, 5)
    fx["x"] = round(get("Position X", 0) / width, 5)
    fx["y"] = round(get("Position Y", 0) / height, 5)
    fx["rotate"] = round(get("Rotation Z", 0), 3)
    anim = {}
    for name, targets in (("Scale", {k: f / 100 for k, f in size.items()}), ("Rotation Z", {"rotate": 1}),
                          ("Position X", {"x": 1 / width}), ("Position Y", {"y": 1 / height})):
        move = moves.get(name)
        if not move:
            continue
        whole = {"Rotation Z": (-180, 180)}.get(name)
        lo, hi = (move["from"], move["to"]) if move["from"] is not None else whole or (None, None)
        if lo is None:
            lost.append("%s: the movement of Transform's %s" % (where, name))
            continue
        for key, factor in targets.items():
            anim[key] = {"from": round(lo * factor, 5), "to": round(hi * factor, 5), "seconds": move["seconds"], "mode": move["mode"]}
            if move["back"]:
                anim[key]["back"] = True
    if anim:
        fx["anim"] = anim
    neutral = {"scaleX": 1, "scaleY": 1}
    return {k: x for k, x in fx.items() if x != neutral.get(k, 0)}


def convert_effects(chain, width, height, where, lost, mask_image=lambda name: None):
    """Eidolarium's effects (clip-fx.js) for a Resolume chain. What has no match is added to lost."""
    out = []
    for effect in chain:
        name = effect["name"]
        if name == "RenderPassChain":
            continue
        note = " (switched off in Resolume)" if effect["off"] or effect["mix"] == 0 else ""
        if name == "Transform":
            fx = _transform(effect, width, height, lost, where)
            # An untouched Transform still marks where the clip is placed among its effects.
            if fx == {"type": "transform"} and (not out or any(f["type"] == "transform" for f in out)):
                continue
        elif name in EFFECTS:
            kind, settings = EFFECTS[name]
            if name == "FrameBlend" and effect["values"].get("Type"):
                # Its default type mixes frames. The others are read as keeping the brightest of both,
                # because a plain mix at the high settings used with them would hide the clip.
                kind, settings = "trails", {"Mix": ("feedback", 1, 0, 1), "Type": None}
                lost.append("%s: FrameBlend's Type is read as keeping the brightest, as Trails does%s" % (where, note))
            fx, anim = {"type": kind}, {}
            if name == "Mirror" and not effect["values"].get("X") and "X" not in effect["moves"]:
                lost.append("%s: Mirror without a left and right line%s" % (where, note))
                continue
            for extra in effect["values"]:
                if extra not in settings and extra != "Image":
                    lost.append("%s: %s's %s setting%s" % (where, name, extra, note))
            for theirs, target in settings.items():
                if target is None:
                    continue
                ours, *how = target
                value = effect["values"].get(theirs)
                if value is None:
                    continue
                if not how:
                    fx[ours] = _hex(value) if ours == "color" else value == 1
                    continue
                factor, lo, hi = how
                fx[ours] = round(value * factor, 5)
                move = effect["moves"].get(theirs)
                if move:
                    if move["from"] is not None:
                        lo, hi = move["from"], move["to"]
                    anim[ours] = {"from": round(lo * factor, 5), "to": round(hi * factor, 5), "seconds": move["seconds"], "mode": move["mode"]}
                    if move["back"]:
                        anim[ours]["back"] = True
            if name == "Mirror":
                # Resolume repeats the right side over the left one, and Flip X swaps them.
                fx["flip"] = not fx.get("flip", False)
            if anim:
                fx["anim"] = anim
            if kind == "mask":
                fx["image"] = mask_image(effect["values"].get("Image"))
                if not fx["image"]:
                    lost.append("%s: Mask, its picture %s was not found%s" % (where, effect["values"].get("Image") or "", note))
                    continue
        else:
            if effect["values"] or name != "ScreenLayerTransform":
                lost.append("%s: %s%s" % (where, name, note))
            continue
        if effect["off"]:
            fx["off"] = True
        if effect["mix"] < 1:
            fx["mix"] = round(effect["mix"], 4)
        blend = FX_BLENDS.get(effect["blend"].lower())
        if blend is None:
            lost.append("%s: %s's own blend mode %s; it is mixed normally" % (where, name, effect["blend"]))
        elif blend != "normal":
            fx["blend"] = blend
        out.append(fx)
    if len(out) > MAX_CLIP_FX:
        lost.append("%s: effects after the first %d" % (where, MAX_CLIP_FX))
    return out[:MAX_CLIP_FX]


def parse_composition(path, deck=None):
    """Read an .avc file. Returns a dict describing the deck's layers and clips."""
    try:
        root = ET.parse(path).getroot()
    except (ET.ParseError, OSError) as exc:
        raise ImportError_("Could not read %s as a Resolume composition: %s" % (path, exc))
    if root.tag != "Composition":
        raise ImportError_("%s is not a Resolume composition (.avc)." % path)
    version = root.find("versionInfo")
    info = root.find("CompositionInfo")
    width = int(_number(info.get("width") if info is not None else None, 1920))
    height = int(_number(info.get("height") if info is not None else None, 1080))
    tempo = next((_number(p.get("value")) for p in root.iter("ParamRange") if p.get("name") == "Tempo"), None) or 120.0
    name = (info.get("name") if info is not None else None) or _param(root.find("Params"), "Name") or Path(path).stem

    decks = root.findall("Deck")
    if not decks:
        raise ImportError_("The composition has no deck of clips.")
    deck_names = [_param(d.find("Params"), "Name") or "Deck %d" % (i + 1) for i, d in enumerate(decks)]
    if deck is None:
        current = int(_number(root.get("currentDeckIndex"), 0))
        chosen = next((d for d in decks if int(_number(d.get("deckIndex"), -1)) == current), decks[0])
    else:
        matches = [d for i, (d, n) in enumerate(zip(decks, deck_names))
                   if str(deck) == str(i + 1) or str(deck).lower() == n.lower()]
        if not matches:
            raise ImportError_("There is no deck %r. Decks: %s." % (deck, ", ".join(deck_names)))
        chosen = matches[0]
    deck_name = deck_names[decks.index(chosen)]

    layers = []
    for node in root.findall("Layer"):
        index = int(_number(node.get("layerIndex"), len(layers)))
        track = node.find("VideoTrack")
        settings = track.find("Params") if track is not None else None
        # Resolume leaves settings at their default out of the file, and a layer's opacity starts at half.
        opacity = _number(_param(settings, "Opacity"), 0.5)
        chain = _chain(track, tempo)
        layers.append({
            "index": index,
            "name": (_param(node.find("Params"), "Name") or "").strip(),
            "opacity": min(1.0, max(0.0, opacity)),
            "blend": _mixer(track),
            "effects": _effect_names(chain),
            "chain": chain,
            "fit": AUTO_SIZES.get(int(_number(_param(settings, "Auto Size"), 0)), "original"),
            "mask": MASK_MODES.get(int(_number(_param(node.find("Params"), "Mask Mode"), 0))),
        })
    layers.sort(key=lambda l: l["index"])

    clips = []
    for node in chosen.findall("Clip"):
        track = node.find("VideoTrack")
        source = track.find("PrimarySource/VideoSource") if track is not None else None
        clip_name = (_param(node.find("Params"), "Name") or "").strip()
        settings = track.find("Params") if track is not None else None
        chain = _chain(track, tempo)
        clip = {
            "layer": int(_number(node.get("layerIndex"), 0)),
            "column": int(_number(node.get("columnIndex"), 0)),
            "name": clip_name,
            "blend": _mixer(track),
            "effects": _effect_names(chain),
            "chain": chain,
            "opacity": min(1.0, max(0.0, _number(_param(settings, "Opacity"), 1.0))),
            # The clip's R, G, B and A buttons.
            "channels": [_number(_param(settings, k + "Scale"), 1.0) > 0 for k in "RGBA"],
        }
        if source is None:
            # An empty slot, or a slot holding only effects (a strobe, a colour).
            if clip["effects"]:
                clip.update(kind="effect")
                clips.append(clip)
            continue
        reader = source.find("VideoFormatReaderSource")
        if reader is not None and reader.get("fileName"):
            clip.update(kind="file", file=reader.get("fileName"))
        else:
            kind = source.get("type") or "source"
            clip.update(kind="router" if "Router" in kind else "generator")
        transport = node.find("Transport")
        timeline = transport.find(".//PhaseSourceTransportTimeline") if transport is not None else None
        tparams = timeline.find("Params") if timeline is not None else None
        clip["tempo_synced"] = _param(tparams, "TempoSynced") == "1" or _param(node.find("Params"), "TransportType") == "1"
        clip["speed"] = _number(_param(tparams, "Speed"), 1.0)
        direction = _param(tparams, "PlayDirection")
        clip["direction"] = int(direction) if direction is not None and direction.isdigit() else 2
        mode = _param(tparams, "PlayMode")
        clip["play_mode"] = int(mode) if mode is not None and mode.isdigit() else 0
        beats = timeline.find("Beats_double") if timeline is not None else None
        clip["beats"] = _number(beats.get("numManualBeats") if beats is not None else None)
        clips.append(clip)
    clips.sort(key=lambda c: (c["layer"], c["column"]))
    return {
        "name": name.strip() or "Imported composition",
        "width": width,
        "height": height,
        "tempo": tempo,
        "effects": [e for e in _chain(root.find("VideoTrack"), tempo) if e["name"] in _effect_names([e])],
        "program": (version.get("name") + " " + ".".join(version.get(k, "0") for k in ("majorVersion", "minorVersion", "microVersion")))
        if version is not None and version.get("name") else "Resolume",
        "deck": deck_name,
        "decks": deck_names,
        "layers": layers,
        "clips": clips,
    }


# ── Finding the media ──────────────────────────────────────────────────────


def _windows_parts(path):
    """Path components of a stored path, which may be a Windows or POSIX path."""
    drive, rest = ntpath.splitdrive(path)
    return [p for p in re.split(r"[\\/]+", rest) if p]


class MediaFinder:
    """Finds a clip's file now that the folder may have moved: first where the
    composition says, then by the end of that path under the composition's own
    folder (and each --media folder), then by file name anywhere under them."""

    def __init__(self, avc_path, extra=()):
        self.roots = [Path(avc_path).resolve().parent] + [Path(p).resolve() for p in extra]
        self._names = None

    def _index(self):
        if self._names is None:
            self._names = {}
            for root in self.roots:
                for dirpath, _dirs, files in os.walk(root):
                    for f in files:
                        self._names.setdefault(f.lower(), Path(dirpath) / f)
        return self._names

    def find(self, stored):
        direct = Path(stored)
        if direct.is_file():
            return direct
        parts = _windows_parts(stored)
        for root in self.roots:
            for start in range(len(parts)):
                candidate = root.joinpath(*parts[start:])
                if candidate.is_file():
                    return candidate
        return self._index().get(parts[-1].lower()) if parts else None


# ── Probing and converting ─────────────────────────────────────────────────


def probe(ffprobe, path):
    """Width, height, duration, alpha and audio of a video or image."""
    cmd = [ffprobe, "-v", "error", "-show_entries",
           "stream=codec_type,codec_name,codec_tag_string,width,height,pix_fmt,color_space:stream_tags=alpha_mode:format=duration",
           "-of", "json", str(path)]
    try:
        out = subprocess.run(cmd, capture_output=True, check=True, text=True).stdout
    except (OSError, subprocess.CalledProcessError) as exc:
        raise ImportError_("ffprobe could not read %s: %s" % (path, getattr(exc, "stderr", exc)))
    data = json.loads(out or "{}")
    video = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), None)
    if not video:
        raise ImportError_("%s has no video in it." % path)
    pix = video.get("pix_fmt") or ""
    alpha = (
        bool(re.match(r"(yuva|rgba|bgra|argb|abgr|gbrap|ya\d|pal8)", pix))
        or (video.get("tags") or {}).get("alpha_mode") == "1"
        # DXV's "DXDI" frames are RGBA even when ffprobe reports another layout.
        or video.get("codec_tag_string") == "DXDI"
    )
    return {
        "width": int(video.get("width") or 0),
        "height": int(video.get("height") or 0),
        "duration": _number((data.get("format") or {}).get("duration"), 0.0) or 0.0,
        "alpha": alpha,
        "audio": any(s.get("codec_type") == "audio" for s in data.get("streams", [])),
        "codec": video.get("codec_name") or "",
        "pix_fmt": pix,
        "color_space": video.get("color_space") or "",
    }


RGB_FORMATS = re.compile(r"(rgb|bgr|argb|abgr|0rgb|0bgr|gbr|x2rgb|x2bgr|pal8)")


def colour_filters(info, scale):
    """The scaling filter with whatever brings the clip's colours to BT.709, the
    matrix browsers assume for video. DXV's high quality frames are full range YCgCo:
    ffmpeg's scaler refuses that matrix, and VP9 cannot label it, so zscale converts it.
    The scaler only resizes there, so the frames carry another label while it runs."""
    if info.get("color_space") == "ycgco":
        resize = "setparams=colorspace=bt709:range=pc,%s:in_range=pc:out_range=pc" % scale
        convert = "setparams=colorspace=ycgco:range=pc,zscale=matrixin=ycgco:rangein=full:matrix=709:range=limited"
        if not info["alpha"]:
            return "%s,%s" % (resize, convert)
        # zscale garbles the alpha plane of yuva420p, so alpha goes around it.
        return ("%s,format=yuva420p,split[colour][alpha];[alpha]alphaextract[key];"
                "[colour]%s[converted];[converted][key]alphamerge" % (resize, convert))
    if RGB_FORMATS.match(info.get("pix_fmt") or ""):
        return scale + ":out_color_matrix=bt709:out_range=tv"
    return scale


def encode_settings(info, still, args):
    """The ffmpeg output settings for one clip: (extension, mime type, arguments)."""
    width = info["width"]
    scale_w = min(width, args.max_width) if args.max_width else width
    # Even sizes, and no wider than --max-width (the height follows).
    vf = "scale='trunc(min(iw,%d)/2)*2':-2" % scale_w if scale_w else "scale=trunc(iw/2)*2:trunc(ih/2)*2"
    vf = colour_filters(info, vf)
    if info["alpha"]:
        return "webm", "video/webm", [
            "-vf", vf + ",format=yuva420p", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p",
            "-b:v", "0", "-crf", str(args.alpha_crf), "-row-mt", "1", "-deadline", "good",
            "-cpu-used", str(args.vp9_speed), "-auto-alt-ref", "0",
        ]
    return "mp4", "video/mp4", [
        "-vf", vf + ",format=yuv420p", "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-crf", str(args.crf), "-preset", args.preset, "-movflags", "+faststart",
    ] + (["-tune", "stillimage"] if still else [])


def convert(ffmpeg, src, info, still, args, cache_dir):
    """Converts one clip into cache_dir (once per source and settings). Returns (path, mime)."""
    ext, mime, settings = encode_settings(info, still, args)
    stat = src.stat()
    key = hashlib.sha256(json.dumps([str(src.resolve()), stat.st_size, int(stat.st_mtime), settings, still]).encode()).hexdigest()[:12]
    stem = re.sub(r"[^\w.-]+", "-", src.stem).strip("-") or "clip"
    out = cache_dir / ("%s-%s.%s" % (stem, key, ext))
    if out.is_file() and out.stat().st_size > 0:
        return out, mime
    part = out.with_name(out.name + ".part")
    head = [ffmpeg, "-v", "error", "-y"]
    head += ["-loop", "1", "-t", str(STILL_SECONDS), "-i", str(src), "-r", "30"] if still else ["-i", str(src)]
    cmd = head + settings + ["-an", "-f", "webm" if ext == "webm" else "mp4", str(part)]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0 or not part.is_file():
        part.unlink(missing_ok=True)
        raise ImportError_("ffmpeg could not convert %s: %s" % (src.name, (result.stderr or "").strip()[-400:]))
    os.replace(part, out)
    return out, mime


def mask_picture(ffmpeg, path):
    """A mask effect's picture as a small data URL for the show file: only its brightness
    matters, and clear parts count as black."""
    width = MASK_WIDTH
    while width >= 240:
        vf = "format=gbrap,premultiply=inplace=1,format=gbrp,scale='trunc(min(iw,%d)/2)*2':-2" % width
        result = subprocess.run([ffmpeg, "-v", "error", "-i", str(path), "-vf", vf, "-frames:v", "1", "-q:v", "4",
                                 "-f", "image2pipe", "-c:v", "mjpeg", "-pix_fmt", "yuvj420p", "-"], capture_output=True)
        if result.returncode != 0 or not result.stdout:
            return None
        url = "data:image/jpeg;base64," + base64.b64encode(result.stdout).decode()
        if len(url) <= MAX_MASK_IMAGE:
            return url
        width //= 2
    return None


def clip_digest(path):
    """The studio's clip hash (clipDigest in media-assets.js): SHA-256 over a
    size prefix and the SHA-256 of each 4 MiB chunk."""
    size = os.path.getsize(path)
    outer = hashlib.sha256(b"prism-stage-video-tree-v1:%d:" % size)
    with open(path, "rb") as f:
        while True:
            chunk = f.read(CLIP_CHUNK)
            if not chunk:
                break
            outer.update(hashlib.sha256(chunk).digest())
    return outer.hexdigest()


# ── Building the show ──────────────────────────────────────────────────────


def pick_resolution(width, height):
    aspect = width / height if height else 16 / 9
    if aspect >= 2.4:
        return "dual"
    if aspect <= 0.75:
        return "portrait"
    if 0.9 <= aspect <= 1.1:
        return "dome" if max(width, height) <= 2048 else "dome4k"
    return "uhd" if height > 1080 else "full"


def _speed(clip, notes, where, duration=0.0, tempo=120.0):
    speed = clip.get("speed") or 1.0
    if clip.get("tempo_synced"):
        beats = clip.get("beats")
        if not beats or not duration:
            notes.append("%s: BPM-synced in Resolume; Eidolarium plays it at its own speed." % where)
            return 1.0
        speed = duration / (beats * 60 / tempo)
        notes.append("%s: BPM-synced in Resolume (%g beats); its speed is set for %g BPM and does not follow the tempo." % (where, beats, tempo))
    if speed < 0.1 or speed > 4:
        notes.append("%s: speed %.2fx is outside Eidolarium's 0.1x to 4x; set to %.2fx." % (where, speed, min(4, max(0.1, speed))))
    return round(min(4.0, max(0.1, speed)), 3)


def clip_effects(clip, info, asset, fit, comp, where, report, mask_image=lambda name: None):
    """A clip's effects: its colour buttons, then its Resolume chain."""
    fx = convert_effects(clip["chain"], comp["width"], comp["height"], where, report["effects"], mask_image)
    if fx and clip["effects"]:
        report["carried"].append("%s: %s" % (where, ", ".join(clip["effects"])))
    red, green, blue, alpha = clip["channels"]
    channels = {k: False for k, on in (("red", red), ("green", green), ("blue", blue), ("alpha", alpha or not info["alpha"])) if not on}
    # A clip shown at its own size keeps that size when it was converted smaller.
    shrunk = info["width"] / asset["width"] if fit == "original" and asset["width"] else 1
    resize = abs(shrunk - 1) > 0.01
    if (channels or resize) and not any(f["type"] == "transform" and not f.get("off") for f in fx):
        fx.insert(0, {"type": "transform"})
    if resize:
        place = next(f for f in fx if f["type"] == "transform" and not f.get("off"))
        for key in ("scaleX", "scaleY"):
            place[key] = round(place.get(key, 1) * shrunk, 5)
            move = place.get("anim", {}).get(key)
            if move:
                move.update({"from": move["from"] * shrunk, "to": move["to"] * shrunk})
    if channels:
        fx.insert(0, dict(type="channels", **channels))
    return fx[:MAX_CLIP_FX]


def build_grid(comp, assets, args, report, mask_image=lambda name: None):
    """The show's clipGrid from the composition and the converted clips.
    assets maps a (layer, column) to the clip's asset dict."""
    by_index = {l["index"]: l for l in comp["layers"]}
    used = {layer for layer, _ in assets}
    # A mask for one layer needs that layer right below it, even when it is empty.
    used |= {i - 1 for i in used if i - 1 in by_index and by_index.get(i, {}).get("mask") == "mask-one"}
    used_layers = sorted(used)
    if args.keep_empty_layers:
        source_layers = [l["index"] for l in comp["layers"]]
    else:
        source_layers = used_layers
    if len(source_layers) > MAX_LAYERS:
        dropped = source_layers[MAX_LAYERS:]
        report["skipped"].append("Resolume layers %s: Eidolarium's clip grid holds %d layers." % (
            ", ".join(str(i + 1) for i in dropped), MAX_LAYERS))
        source_layers = source_layers[:MAX_LAYERS]
    columns = max([c for _, c in assets] + [-1]) + 1
    if args.keep_empty_layers:
        columns = max(columns, max([c["column"] for c in comp["clips"]] + [-1]) + 1)
    if columns > MAX_COLUMNS:
        report["skipped"].append("Columns %d and up: Eidolarium's clip grid holds %d columns." % (MAX_COLUMNS + 1, MAX_COLUMNS))
        columns = MAX_COLUMNS
    columns = max(1, columns)

    layers = []
    for target, index in enumerate(source_layers):
        source = by_index.get(index, {"name": "", "opacity": 1.0, "blend": None, "chain": []})
        label = "Resolume layer %d%s" % (index + 1, " (%s)" % source["name"] if source["name"] else "")
        blend = BLENDS.get((source["blend"] or "add").lower())
        if blend is None:
            report["notes"].append("%s: blend mode %s is not in Eidolarium; it uses Add." % (label, source["blend"]))
            blend = "lighter"
        if source.get("mask"):
            blend = source["mask"]
        fx = convert_effects(source["chain"], comp["width"], comp["height"], label, report["effects"], mask_image)
        if index != target:
            report["moved"].append("%s is Eidolarium layer %d." % (label, target + 1))
        layer = {
            "opacity": round(source["opacity"], 4),
            "blend": blend,
            "slots": [assets.get((index, c)) for c in range(columns)],
        }
        if source["name"]:
            layer["name"] = source["name"][:48]
        if fx:
            layer["fx"] = fx
            report["carried"].append("%s: %s" % (label, ", ".join(source["effects"])))
        layers.append(layer)
    if not layers:
        layers = [{"opacity": 1, "blend": "screen", "slots": [None] * columns}]
    grid = {"launch": "now", "columns": columns, "layers": layers}
    if args.fit == "auto":
        # Sizes, positions and effects are measured in a frame of the composition's shape.
        grid["frame"] = [comp["width"], comp["height"]]
    return grid


# One output showing the whole picture (projection.js layoutConfig('solo')).
SOLO_PROJECTION = {
    "version": 1, "layout": "solo", "overlap": 0.12, "selected": 0, "grid": False,
    "outputs": [{
        "mesh": None, "masks": [], "tone": {"brightness": 1, "gamma": 1, "red": 1, "green": 1, "blue": 1},
        "pattern": "grid", "crop": [0, 0, 1, 1], "corners": [[0, 0], [1, 0], [1, 1], [0, 1]],
        "feather": {"left": 0, "right": 0, "top": 0, "bottom": 0},
    }],
}


def build_show(comp, grid, args):
    resolution = args.resolution or pick_resolution(comp["width"], comp["height"])
    return {
        "format": "eidolarium",
        "version": 1,
        "name": (args.name or comp["name"])[:72].strip() or "Imported composition",
        "resolution": resolution,
        "fade": 1.5,
        "cueOrder": "ordered",
        "scene": args.scene,
        "controls": {"intensity": 0.65, "scale": 0.5, "motion": 0.4, "hue": 0},
        "cues": [],
        "assets": [],
        "projection": SOLO_PROJECTION,
        "clipGrid": grid,
    }


def write_package(show, files, out_path):
    """A stored zip in the layout show-package.js reads: show.eidolarium.json, then
    clips/<hash>.<ext> and clips/<hash>.json. files: [(hash, path, name, mime)]."""
    total = sum(os.path.getsize(p) for _, p, _, _ in files) + 1024 * (len(files) + 2)
    if total > ZIP_LIMIT:
        raise ImportError_(
            "The converted clips come to %.1f GB, and a show package holds up to 4 GB. "
            "Run again with a smaller --max-width or a higher --crf, or import part of the "
            "composition with --layers." % (total / 1e9))
    part = out_path.with_name(out_path.name + ".part")
    with zipfile.ZipFile(part, "w", compression=zipfile.ZIP_STORED, allowZip64=False) as z:
        z.writestr("show.eidolarium.json", json.dumps(show, indent=1))
        for digest, path, name, mime in files:
            ext = {"video/webm": "webm", "video/mp4": "mp4"}[mime]
            z.write(path, "clips/%s.%s" % (digest, ext))
            z.writestr("clips/%s.json" % digest, json.dumps({"name": name, "type": mime}))
    os.replace(part, out_path)


# ── The import ─────────────────────────────────────────────────────────────


def _layer_filter(text):
    """--layers 1-5,9 → the 0-based layer indexes to import."""
    out = set()
    for part in text.split(","):
        part = part.strip()
        if not part:
            continue
        m = re.fullmatch(r"(\d+)(?:-(\d+))?", part)
        if not m:
            raise ImportError_("--layers takes numbers and ranges such as 1-5,9.")
        lo, hi = int(m.group(1)), int(m.group(2) or m.group(1))
        out.update(range(lo - 1, hi))
    return out


def run(args, log=print):
    avc = Path(args.composition)
    if not avc.is_file():
        raise ImportError_("There is no file %s." % avc)
    ffmpeg = args.ffmpeg or shutil.which("ffmpeg")
    ffprobe = args.ffprobe or shutil.which("ffprobe")
    if not ffmpeg or not ffprobe:
        raise ImportError_("This needs ffmpeg and ffprobe. Install ffmpeg (https://ffmpeg.org) or pass --ffmpeg and --ffprobe.")
    comp = parse_composition(avc, args.deck)
    out_path = Path(args.output) if args.output else avc.with_suffix(".eidolarium.zip")
    if out_path.suffix.lower() != ".zip":
        out_path = out_path.with_name(out_path.name + ".zip")
    cache_dir = Path(args.cache) if args.cache else out_path.with_name(out_path.name.removesuffix(".zip") + "-clips")
    cache_dir.mkdir(parents=True, exist_ok=True)
    finder = MediaFinder(avc, args.media or [])
    wanted = _layer_filter(args.layers) if args.layers else None

    report = {"skipped": [], "missing": [], "effects": [], "carried": [], "notes": [], "moved": [], "failed": []}
    log("%s, deck %s: %d layers, %d clips (%s, %dx%d)." % (
        comp["name"], comp["deck"], len(comp["layers"]), len(comp["clips"]), comp["program"], comp["width"], comp["height"]))
    if len(comp["decks"]) > 1:
        report["notes"].append("Only deck %s was imported; the composition also has %s. Use --deck to pick another." % (
            comp["deck"], ", ".join(d for d in comp["decks"] if d != comp["deck"])))

    # Which clips to convert, each source file once.
    jobs = {}
    slots = []
    for clip in comp["clips"]:
        where = "Layer %d, column %d (%s)" % (clip["layer"] + 1, clip["column"] + 1, clip["name"] or "clip")
        if wanted is not None and clip["layer"] not in wanted:
            continue
        if clip["kind"] == "effect":
            report["skipped"].append("%s: an effect-only clip (%s)." % (where, ", ".join(clip["effects"])))
            continue
        if clip["kind"] in ("generator", "router"):
            report["skipped"].append("%s: a Resolume %s, not a video file." % (
                where, "generator" if clip["kind"] == "generator" else "composition feedback source"))
            continue
        path = finder.find(clip["file"])
        if path is None:
            report["missing"].append("%s: %s" % (where, clip["file"]))
            continue
        jobs.setdefault(path, None)
        slots.append((clip, path, where))

    log("Converting %d files with ffmpeg into %s …" % (len(jobs), cache_dir))
    lock = threading.Lock()
    done = [0]

    def work(path):
        info = probe(ffprobe, path)
        still = path.suffix.lower() in IMAGE_EXTENSIONS or info["duration"] <= 0
        converted, mime = convert(ffmpeg, path, info, still, args, cache_dir)
        out_info = probe(ffprobe, converted)
        result = {
            "info": info,
            "still": still,
            "path": converted,
            "mime": mime,
            "hash": clip_digest(converted),
            "asset": {
                "name": (path.stem + "." + ("webm" if mime == "video/webm" else "mp4"))[:128],
                "width": out_info["width"],
                "height": out_info["height"],
                "duration": round(out_info["duration"], 3),
                "bytes": os.path.getsize(converted),
            },
        }
        with lock:
            done[0] += 1
            log("  [%d/%d] %s → %s (%s%s)" % (done[0], len(jobs), path.name, converted.name,
                                              "with alpha, " if info["alpha"] else "",
                                              "%.1f MB" % (result["asset"]["bytes"] / 1e6)))
        return result

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        futures = {pool.submit(work, p): p for p in jobs}
        for future in concurrent.futures.as_completed(futures):
            path = futures[future]
            try:
                jobs[path] = future.result()
            except ImportError_ as exc:
                report["failed"].append(str(exc))

    pictures = {}

    def mask_image(name):
        if name and name not in pictures:
            path = finder.find(name)
            pictures[name] = mask_picture(ffmpeg, path) if path else None
        return pictures.get(name)

    layer_fits = {l["index"]: l["fit"] for l in comp["layers"]}
    assets, files = {}, {}
    for clip, path, where in slots:
        job = jobs.get(path)
        if not job:
            continue
        asset = dict(job["asset"], hash=job["hash"])
        fit = layer_fits.get(clip["layer"], "original") if args.fit == "auto" else args.fit
        opts = {"fit": fit} if fit != "fill" else {}
        if clip["opacity"] < 1:
            opts["opacity"] = round(clip["opacity"], 4)
        speed = _speed(clip, report["notes"], where, job["info"]["duration"], comp["tempo"])
        if speed != 1:
            opts["speed"] = speed
        mode = PLAY_MODES.get(clip.get("play_mode", 0))
        if mode is None:
            report["notes"].append("%s: Random play mode is not in Eidolarium; it loops." % where)
        elif mode != "loop":
            opts["end"] = mode
        if clip.get("direction") == 0:
            report["notes"].append("%s: plays backwards in Resolume; Eidolarium plays it forwards." % where)
        elif clip.get("direction") == 1:
            report["notes"].append("%s: paused in Resolume; Eidolarium plays it." % where)
        if clip.get("blend"):
            blend = BLENDS.get(clip["blend"].lower())
            if blend:
                opts["blend"] = blend
            else:
                report["notes"].append("%s: blend mode %s is not in Eidolarium; it uses the layer's." % (where, clip["blend"]))
        fx = clip_effects(clip, job["info"], job["asset"], fit, comp, where, report, mask_image)
        if fx:
            opts["fx"] = fx
        if job["info"]["audio"]:
            report["notes"].append("%s: the clip's sound is left out." % where)
        if opts:
            asset["opts"] = opts
        assets[(clip["layer"], clip["column"])] = asset
        files[job["hash"]] = (job["hash"], job["path"], asset["name"], job["mime"])

    grid = build_grid(comp, assets, args, report, mask_image)
    report["effects"] += ["The whole composition: %s%s" % (e["name"], " (switched off in Resolume)" if e["off"] or not e["mix"] else "")
                          for e in comp["effects"]]
    show = build_show(comp, grid, args)
    write_package(show, list(files.values()), out_path)

    lines = [
        "Imported %s (%s, deck %s) into %s." % (comp["name"], comp["program"], comp["deck"], out_path.name),
        "%d clips from %d files in %d layers x %d columns. Show format: %s (%dx%d); the composition is %dx%d." % (
            len(assets), len(files), len(grid["layers"]), grid["columns"], show["resolution"],
            *FORMATS[show["resolution"]], comp["width"], comp["height"]),
        "Open it in Eidolarium with Open show. The clips are in the Clip layers panel on the Live stage; "
        "the show has no cues and plays the %s scene under them until you choose another." % args.scene,
    ]
    sections = (
        ("Layers that moved (empty layers are left out; --keep-empty-layers keeps them)", "moved"),
        ("Missing media (pass the folder with --media)", "missing"),
        ("Could not convert", "failed"),
        ("Not imported", "skipped"),
        ("Effects carried over (close matches; Resolume does not publish how its own are calculated)", "carried"),
        ("Effects that are not carried over", "effects"),
        ("Other differences", "notes"),
    )
    for title, key in sections:
        if report[key]:
            lines += ["", "%s: %d" % (title, len(report[key]))] + ["  " + item for item in report[key]]
    text = "\n".join(lines) + "\n"
    report_path = out_path.with_name(out_path.name.removesuffix(".zip") + ".report.txt")
    report_path.write_text(text, encoding="utf-8")
    log("")
    log(text)
    log("Report saved as %s" % report_path)
    return {"package": out_path, "report": report, "report_path": report_path, "show": show}


def parser():
    p = argparse.ArgumentParser(
        description="Turn a Resolume composition (.avc) into an Eidolarium show package with its clips.")
    p.add_argument("composition", help="the .avc file")
    p.add_argument("-o", "--output", help="the package to write (default: beside the .avc, .eidolarium.zip)")
    p.add_argument("--media", action="append", help="another folder to look for clips in (repeatable)")
    p.add_argument("--deck", help="the deck to import, by number or name (default: the open deck)")
    p.add_argument("--layers", help="only these Resolume layers, such as 1-5,9")
    p.add_argument("--keep-empty-layers", action="store_true", help="keep layers with nothing to import, so numbers match Resolume")
    p.add_argument("--max-width", type=int, default=3840, help="scale clips down to at most this width (0 keeps every size; default 3840)")
    p.add_argument("--crf", type=int, default=20, help="H.264 quality for clips without alpha (lower is better; default 20)")
    p.add_argument("--alpha-crf", type=int, default=30, help="VP9 quality for clips with alpha (lower is better; default 30)")
    p.add_argument("--preset", default="medium", help="x264 preset (default medium)")
    p.add_argument("--vp9-speed", type=int, default=4, help="VP9 -cpu-used, 0 slowest to 8 fastest (default 4)")
    p.add_argument("--jobs", type=int, default=max(1, min(4, (os.cpu_count() or 2) // 2)), help="clips converted at once")
    p.add_argument("--fit", choices=["auto", "fill", "fit", "stretch", "original"], default="auto",
                   help="how clips fit the output (default auto: as each Resolume layer sizes them)")
    p.add_argument("--resolution", choices=sorted(FORMATS), help="the show's output format (default: closest to the composition)")
    p.add_argument("--scene", default="eclipse-array", help="the built-in scene under the clips (default eclipse-array)")
    p.add_argument("--name", help="the show's name (default: the composition's)")
    p.add_argument("--cache", help="folder for converted clips (default: <package>-clips)")
    p.add_argument("--ffmpeg", help="path to ffmpeg")
    p.add_argument("--ffprobe", help="path to ffprobe")
    return p


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        run(args)
    except ImportError_ as exc:
        print("Import stopped: %s" % exc, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
