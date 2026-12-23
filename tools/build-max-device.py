"""Writes ableton/Eidolarium.amxd, the Max for Live device: python3 tools/build-max-device.py

The device is a MIDI effect that sends OSC to the launcher. It has no code of
its own; everything is standard Max objects, laid out below.
"""
import json
import struct
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "ableton" / "Eidolarium.amxd"
WIDTH = 420

boxes, lines = [], []


def box(name, text=None, maxclass="newobj", at=None, inlets=1, outlets=1, **more):
    n = len(boxes)
    b = {"id": name, "maxclass": maxclass, "numinlets": inlets, "numoutlets": outlets, "outlettype": [""] * outlets,
         "patching_rect": [30.0 + 190 * (n % 6), 40.0 + 34 * (n // 6), 170.0, 22.0], **more}
    if text is not None:
        b["text"] = text
    if at:
        b |= {"presentation": 1, "presentation_rect": [float(v) for v in at]}
    boxes.append({"box": b})
    return name


def wire(*path):
    """Joins objects in a row; ("name", 1) is the second outlet or inlet."""
    ends = [p if isinstance(p, tuple) else (p, 0) for p in path]
    lines.extend({"patchline": {"source": list(a), "destination": list(b)}} for a, b in zip(ends, ends[1:]))


def parameter(name, short, kind, **more):
    return {"parameter_enable": 1, "varname": name, "saved_attribute_attributes": {"valueof": {
        "parameter_longname": name, "parameter_shortname": short, "parameter_type": kind, **more}}}


def toggle(name, at, on):
    return box(name, maxclass="live.toggle", at=at, **parameter(name, name, 2, parameter_enum=["off", "on"], parameter_mmax=1, parameter_initial_enable=1, parameter_initial=[on]))


def label(text, at):
    box("label " + text, text, "comment", at, 1, 0, fontsize=10.0)


def build():
    box("send", "udpsend 127.0.0.1 9000", outlets=0)
    box("midi in", "midiin")
    box("midi out", "midiout", outlets=0)
    wire("midi in", "midi out")

    label("Eidolarium", (8, 4, 90, 18))
    for i in range(8):
        name = f"Macro {i + 1}"
        box(name, maxclass="live.dial", at=(8 + 50 * i, 24, 44, 48), outlets=2, **parameter(name, name, 0, parameter_mmax=1.0, parameter_unitstyle=1))
        wire(name, box(f"to {name}", f"prepend /eidolarium/macro/{i + 1}"), "send")

    for i, (name, address) in enumerate((("Back", "/eidolarium/back"), ("Go", "/eidolarium/go"), ("Blackout", "/eidolarium/blackout"))):
        box(name, maxclass="live.text", at=(8 + 66 * i, 82, 60, 18), outlets=2, mode=0, text=name, texton=name, **parameter(name, name, 2, parameter_enum=["off", "on"], parameter_mmax=1))
        wire(name, box(f"{name} pressed", "t b"), box(f"{name} message", f"{address} 1", "message", inlets=2), "send")

    # Notes: C1 (36) takes cue 1, C#1 cue 2 and so on.
    toggle("Notes take cues", (8, 110, 15, 15), 1)
    label("Notes take cues (C1 = cue 1)", (26, 108, 170, 18))
    box("notes", "notein", outlets=3)
    box("pressed", "stripnote", inlets=2, outlets=2)
    box("notes gate", "gate", inlets=2)
    box("cue", "- 35", inlets=2)
    box("cue range", "split 1 92", inlets=3, outlets=2)
    # The velocity comes first, from the right.
    wire(("notes", 1), ("pressed", 1))
    wire("notes", "pressed", ("notes gate", 1))
    wire("notes gate", "cue", "cue range", box("to cue", "prepend /eidolarium/cue"), "send")
    wire("Notes take cues", "notes gate")

    # The Live set's tempo when it changes, and the beat while it plays.
    toggle("Send tempo and beat", (212, 110, 15, 15), 0)
    label("Send tempo and beat", (230, 108, 120, 18))
    box("ready", "live.thisdevice", outlets=3)
    box("start", "t b b", outlets=2)
    box("song", "path live_set", "message", inlets=2)
    box("what", "property tempo", "message", inlets=2)
    box("path", "live.path", outlets=3)
    box("tempo", "live.observer", inlets=2, outlets=2)
    box("tempo gate", "gate", inlets=2)
    wire("ready", "start", "song", "path", ("tempo", 1))
    wire(("start", 1), "what", "tempo", ("tempo gate", 1))
    wire("tempo gate", box("to tempo", "prepend /eidolarium/bpm"), "send")
    box("every beat", "metro 4n @quantize 4n", inlets=2)
    box("clock", "transport", inlets=2, outlets=9)
    wire("Send tempo and beat", "tempo gate")
    wire("Send tempo and beat", "every beat", "clock")
    wire(("clock", 1), box("to beat", "prepend /eidolarium/beat"), "send")

    label("OSC port", (300, 82, 56, 18))
    box("Port", maxclass="live.numbox", at=(356, 82, 52, 15), outlets=2, **parameter("Port", "Port", 0, parameter_mmin=1024.0, parameter_mmax=65535.0, parameter_unitstyle=0, parameter_initial_enable=1, parameter_initial=[9000.0], parameter_invisible=1))
    wire("Port", box("whole port", "i", inlets=2), box("to port", "prepend port"), "send")

    patcher = {"patcher": {
        "fileversion": 1, "appversion": {"major": 8, "minor": 5, "revision": 5, "architecture": "x64", "modernui": 1}, "classnamespace": "box",
        "rect": [80.0, 80.0, 1200.0, 640.0], "openinpresentation": 1, "default_fontsize": 12.0, "default_fontname": "Arial", "gridsize": [15.0, 15.0],
        "devicewidth": float(WIDTH), "description": "Moves Eidolarium from Ableton Live over OSC", "boxes": boxes, "lines": lines, "autosave": 0}}
    text = json.dumps(patcher, indent=1).encode() + b"\n\0"
    # A MIDI effect, not frozen.
    return b"ampf" + struct.pack("<I", 4) + b"mmmm" + b"meta" + struct.pack("<II", 4, 0) + b"ptch" + struct.pack("<I", len(text)) + text


if __name__ == "__main__":
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_bytes(build())
    print(OUT)
