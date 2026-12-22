#!/usr/bin/env python3
"""Runs the show from a terminal or a script, through the launcher's local REST API.

    python3 eidolarium_cli.py state             what is playing now (JSON)
    python3 eidolarium_cli.py go                next cue
    python3 eidolarium_cli.py cue 4             take cue 4
    python3 eidolarium_cli.py action blackout   press a button (see: actions)
    python3 eidolarium_cli.py scene "Night city"
    python3 eidolarium_cli.py set look.dimmer 0.5
    python3 eidolarium_cli.py macro 1 0.8
    python3 eidolarium_cli.py text "Doors at nine"
    python3 eidolarium_cli.py tempo 128
    python3 eidolarium_cli.py snapshot out.jpg --width 1920
    python3 eidolarium_cli.py wait              until a studio page is open
    python3 eidolarium_cli.py send '{"type":"clip","layer":0,"slot":2}'

Set EIDOLARIUM_URL if the studio is not on http://127.0.0.1:4863/. The exit code
is 0 when it worked and 1 when it did not."""
import argparse
import json
import os
import sys
import time

from eidolarium_mcp import ACTIONS, CONTROL_RANGES, Studio, ToolError, run_tool


def parser():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--url", default=os.environ.get("EIDOLARIUM_URL") or "http://127.0.0.1:4863/", help="Where the studio runs.")
    sub = p.add_subparsers(dest="what", required=True, metavar="COMMAND")
    for name in ("state", "go", "back", "actions", "controls"):
        sub.add_parser(name)
    sub.add_parser("cue").add_argument("number", type=int)
    sub.add_parser("action").add_argument("name")
    sub.add_parser("scene").add_argument("name")
    s = sub.add_parser("set")
    s.add_argument("control")
    s.add_argument("value", type=float)
    s.add_argument("--normalized", action="store_true", help="The value runs from 0 to 1 instead of in the control's own units.")
    m = sub.add_parser("macro")
    m.add_argument("number", type=int)
    m.add_argument("value", type=float)
    sub.add_parser("text").add_argument("text")
    sub.add_parser("tempo").add_argument("bpm", type=float)
    s = sub.add_parser("snapshot")
    s.add_argument("file")
    s.add_argument("--width", type=int, default=1920)
    sub.add_parser("wait").add_argument("--seconds", type=float, default=60)
    sub.add_parser("send").add_argument("command", help="A command as JSON, see docs/control-bridge.md.")
    return p


def scene_id(state, name):
    scenes = (state.get("state") or {}).get("scenes") or []
    for s in scenes:
        if name == s.get("id") or name.lower() == str(s.get("name", "")).lower():
            return s["id"]
    return name


def run(studio, args, out=print, sleep=time.sleep):
    what = args.what
    if what == "state":
        return out(json.dumps(studio.state(), indent=1))
    if what == "actions":
        return out("\n".join(ACTIONS))
    if what == "controls":
        return out("\n".join("%-20s %g to %g" % (k, *v) for k, v in CONTROL_RANGES.items()))
    if what == "wait":
        end = time.monotonic() + args.seconds
        while True:
            try:
                if studio.connected():
                    return None
            except ToolError:
                pass
            if time.monotonic() >= end:
                raise ToolError("No studio page opened within %g seconds." % args.seconds)
            sleep(0.5)
    if what == "snapshot":
        data = studio.snapshot(args.width)
        with open(args.file, "wb") as f:
            f.write(data)
        return None
    if what == "send":
        try:
            command = json.loads(args.command)
        except ValueError:
            raise ToolError("The command is not JSON.")
        answer = studio.send(command)
    else:
        name, values = {
            "go": ("run_action", {"action": "nextCue"}),
            "back": ("run_action", {"action": "prevCue"}),
            "cue": ("go_to_cue", {"cue": getattr(args, "number", None)}),
            "action": ("run_action", {"action": getattr(args, "name", None)}),
            "set": ("set_control", {"control": getattr(args, "control", None), "value": getattr(args, "value", None),
                                    "units": "normalized" if getattr(args, "normalized", False) else "native"}),
            "macro": ("set_macro", {"macro": getattr(args, "number", None), "value": getattr(args, "value", None)}),
            "text": ("show_text", {"text": getattr(args, "text", None)}),
            "tempo": ("set_tempo", {"bpm": getattr(args, "bpm", None)}),
            "scene": ("load_scene", None),
        }[what]
        if values is None:
            values = {"scene_id": scene_id(studio.state(), args.name)}
        answer = run_tool(studio, name, values)
    if answer != "Done.":
        raise ToolError(answer)
    return None


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        run(Studio(args.url), args)
        return 0
    except (ToolError, OSError) as e:
        print(e, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
