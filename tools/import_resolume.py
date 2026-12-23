#!/usr/bin/env python3
"""Turn a Resolume composition (.avc) into an Eidolarium show package.

    python tools/import_resolume.py "My Pack/My Pack.avc" -o my-pack.zip

Reads the composition's layers and clip slots, converts every clip it uses with
ffmpeg into a video a browser can play (Resolume's DXV and other codecs cannot
play in a browser), and writes a "show with media" package: open it in Eidolarium
Stage with Open show, and the clips arrive in the Clip layers panel in the same
layers and columns, with the layer names, opacity and blend modes.

Everything runs on this computer, from your own copy of the composition. The
converted clips are kept in a folder beside the package (<package>-clips), so a
second run only converts what changed.

What does not carry over is listed in a report printed at the end and saved as
<package>.report.txt: Resolume effects, generators, mask layers, BPM-synced
playback and other settings Eidolarium's clip layers do not have.

Needs ffmpeg and ffprobe on PATH (or --ffmpeg / --ffprobe). Python 3.9+, no
other packages.
"""

import argparse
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
# Effects that only place the clip in the composition; at their defaults they change nothing.
QUIET_EFFECTS = {"Transform", "RenderPassChain", "ScreenLayerTransform"}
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


def _effects(track):
    """Names of the effects on a video track, in order, without Transform."""
    if track is None:
        return []
    chain = track.find("RenderPass")
    if chain is None:
        return []
    out = []
    for rp in chain.findall("RenderPass"):
        name = rp.get("name") or rp.get("type") or "Effect"
        if name not in QUIET_EFFECTS:
            out.append(name)
    return out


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
        opacity = _number(_param(track.find("Params") if track is not None else None, "Opacity"), 1.0)
        layers.append({
            "index": index,
            "name": (_param(node.find("Params"), "Name") or "").strip(),
            "opacity": min(1.0, max(0.0, opacity)),
            "blend": _mixer(track),
            "effects": _effects(track),
        })
    layers.sort(key=lambda l: l["index"])

    clips = []
    for node in chosen.findall("Clip"):
        track = node.find("VideoTrack")
        source = track.find("PrimarySource/VideoSource") if track is not None else None
        clip_name = (_param(node.find("Params"), "Name") or "").strip()
        clip = {
            "layer": int(_number(node.get("layerIndex"), 0)),
            "column": int(_number(node.get("columnIndex"), 0)),
            "name": clip_name,
            "blend": _mixer(track),
            "effects": _effects(track),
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


def _speed(clip, notes, where):
    speed = clip.get("speed") or 1.0
    if clip.get("tempo_synced"):
        beats = clip.get("beats")
        notes.append("%s: BPM-synced in Resolume%s; Eidolarium plays it at its own speed." % (
            where, " (%g beats)" % beats if beats else ""))
        return 1.0
    if speed < 0.1 or speed > 4:
        notes.append("%s: speed %.2fx is outside Eidolarium's 0.1x to 4x; set to %.2fx." % (where, speed, min(4, max(0.1, speed))))
    return round(min(4.0, max(0.1, speed)), 3)


def build_grid(comp, assets, args, report):
    """The show's clipGrid from the composition and the converted clips.
    assets maps a (layer, column) to the clip's asset dict."""
    used_layers = sorted({layer for layer, _ in assets})
    by_index = {l["index"]: l for l in comp["layers"]}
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
        source = by_index.get(index, {"name": "", "opacity": 1.0, "blend": None, "effects": []})
        label = "Resolume layer %d%s" % (index + 1, " (%s)" % source["name"] if source["name"] else "")
        blend = BLENDS.get((source["blend"] or "add").lower())
        if blend is None:
            report["notes"].append("%s: blend mode %s is not in Eidolarium; it uses Add." % (label, source["blend"]))
            blend = "lighter"
        if source["effects"]:
            report["effects"].append("%s: %s" % (label, ", ".join(source["effects"])))
        if index != target:
            report["moved"].append("%s is Eidolarium layer %d." % (label, target + 1))
        layer = {
            "opacity": round(source["opacity"], 4),
            "blend": blend,
            "slots": [assets.get((index, c)) for c in range(columns)],
        }
        if source["name"]:
            layer["name"] = source["name"][:48]
        layers.append(layer)
    if not layers:
        layers = [{"opacity": 1, "blend": "screen", "slots": [None] * columns}]
    return {"launch": "now", "columns": columns, "layers": layers}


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

    report = {"skipped": [], "missing": [], "effects": [], "notes": [], "moved": [], "failed": []}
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

    assets, files = {}, {}
    for clip, path, where in slots:
        job = jobs.get(path)
        if not job:
            continue
        asset = dict(job["asset"], hash=job["hash"])
        opts = {"fit": args.fit} if args.fit != "fill" else {}
        speed = _speed(clip, report["notes"], where)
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
        if clip["effects"]:
            report["effects"].append("%s: %s" % (where, ", ".join(clip["effects"])))
        if job["info"]["audio"]:
            report["notes"].append("%s: the clip's sound is left out." % where)
        if opts:
            asset["opts"] = opts
        assets[(clip["layer"], clip["column"])] = asset
        files[job["hash"]] = (job["hash"], job["path"], asset["name"], job["mime"])

    grid = build_grid(comp, assets, args, report)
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
    p.add_argument("--fit", choices=["fill", "fit", "stretch", "original"], default="fit",
                   help="how clips fit the output (default fit: the whole clip shows)")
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
