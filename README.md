# Eidolarium

_Formerly Prism Stage. Settings, saved shows, clips, shader names and OSC addresses from before the rename still work; see [Coming from Prism Stage](docs/renamed.md). The same image is also published under its old name, `cephyrixzyth/prism-stage`, so existing installs keep updating._

Eidolarium is a browser studio for audio-reactive visuals, live cue lists and projection mapping. It runs on your own computer with `python launch.py`, or on a server or NAS from a Docker image, and renders in the browser with WebGL.

**Latest release: [v0.6.0](https://github.com/cephyrixzyth/Eidolarium/releases/tag/v0.6.0)** (portable zip, plus Docker images on GHCR and Docker Hub).

![Eidolarium Workshop](docs/workshop-container.webp)

## What it does

- **Artwork.** A preset library of thousands of audio-reactive presets across MilkDrop-style, shader, flame, field and kinetic engines, plus the Flow & form families (Ink Currents, Feedback Halls, Lathe Forms, Resonant Knots, Cells & Grain) and the Atlas, 10,000 looks that each join their own subject, space and finish. Import MilkDrop, ISF and Shadertoy material, or build your own in the labs.
- **Performance.** Cue lists with timing, transitions, nested timelines, video montages and undo, A/B decks with a preview monitor, macros and snapshots, audio-following LFOs, master effects, lyrics, an XY pad and a phone remote. **Show preflight** checks outputs, render health, cue timing and the tempo source before a show and reopens closed outputs.
- **Together.** With sign-in on, share saved shows, edit one at the same time and write shaders together. A shared library passes looks and shows on, by link or through the [community library](library/README.md). See [`docs/together.md`](docs/together.md).
- **Projection.** Output windows with projection mapping, a calibration grid and undo.
- **Inputs.** Microphone, Windows computer audio, browser-tab audio, an Audiotheca feed, NDI video and audio, Spout (Windows) and Syphon (macOS) video, cameras with person segmentation, chroma key and body control.
- **Sync and control.** Ableton Link (follow a session with nothing extra installed), Pioneer Pro DJ Link, LTC and MTC timecode, MIDI, gamepads, OSC in and out, and an MCP server so AI assistants can run a show.
- **Outputs.** NDI, Spout and Syphon video out, DMX pixel strips over Art-Net or sACN, PJ-Link and maker-specific projector control, Philips Hue, Nanoleaf, LIFX, Govee, and A/V recording.
- **VR and AR.** Run cues and looks from a WebXR panel with controllers or hands, place it in your room, and drag projection corners on the real wall (early: tried in an emulated headset only).

## Getting started

Run `python launch.py` and open `http://127.0.0.1:4863/`. **Start** in the sidebar has starter shows by genre, example shows, venue layouts and a walkthrough for users and administrators, also offered on the first visit ([`docs/start.md`](docs/start.md)). To run a show on one computer, press **Present here** (or **P**); see [`docs/single-machine.md`](docs/single-machine.md). Cue timing, scene ratings and playlists, master effects, lyrics, gamepads, LTC and the OBS/NDI route are in [`docs/performing.md`](docs/performing.md). Ableton Link, Pioneer Pro DJ Link, NDI, Spout and Syphon, camera person, depth and face effects, body control and the AI video round trip are in [`docs/integrations.md`](docs/integrations.md). AI assistants that speak MCP can run a show through `eidolarium_mcp.py`; see [AI assistants](docs/control-bridge.md#ai-assistants-mcp). Clip packs made for Resolume can be brought in with `tools/import_resolume.py`; see [`docs/resolume-import.md`](docs/resolume-import.md). Updates, shows that start by themselves, players, kiosks, alerts and the command line are in [`docs/installs.md`](docs/installs.md). Rooms with projectors, screens, LED walls and lights are planned in 3D on the Plan page; see [`docs/plan.md`](docs/plan.md). Laser projectors, off until armed by hand, are in [`docs/laser.md`](docs/laser.md). The **Settings** page holds every preference for this machine. See `docs/` for artist and operator guides and `tests/` for automated checks.

## Docker and Unraid

Run the browser studio with `docker run -d --name eidolarium -p 4863:4863 ghcr.io/cephyrixzyth/eidolarium:latest` (also on Docker Hub as `cephyrixzyth/eidolarium`), then open port 4863. Images are built for Linux AMD64 and ARM64. An Unraid template is in [`unraid/`](unraid/eidolarium.xml).

Camera, microphone, MIDI and network receivers need HTTPS. v0.3.1 and later have built-in HTTPS: set `EIDOLARIUM_TLS=self-signed` (or `launch.py --tls self-signed`), or bring your own certificate with `EIDOLARIUM_TLS_CERT` and `EIDOLARIUM_TLS_KEY`. To have people sign in and keep their shows on the server, set `EIDOLARIUM_ACCOUNTS=on` (or `launch.py --accounts`). To drive DMX lights, OSC, Link and NDI from the server, add `EIDOLARIUM_BRIDGE=lan` with sign-in on and host networking. See [Docker and Unraid setup](docs/docker-unraid.md) for HTTPS, sign-in, LAN bridge mode, browser storage, and workstation integrations.

## Verification

```sh
node --test tests/*.test.mjs
```

Browser checks in `tests/*.cjs` run against a started studio (`python3 launch.py --no-browser`). They wait for the studio's ready marker, up to 120 s by default; set `EIDOLARIUM_READY_TIMEOUT` (milliseconds) on slow machines. Set `EIDOLARIUM_URL` to point them at a studio on another address.

The [CI workflow](.github/workflows/ci.yml) runs the unit tests and a core set of browser checks on every push to `main` and every pull request.

## Local server

`launch.py` listens on loopback only and serves just the studio's runtime assets: top-level pages, scripts, styles and data, plus `docs/`, `evidence/`, `examples/`, `fonts/`, `preset-thumbs/`, `thumbs/` and `vendor/`. Git metadata, dotfiles, `tests/`, `tools/`, archived history, directory listings and any other file in the checkout return 404. The MediaPipe runtime and models in `vendor/mediapipe/` are served by name from `RUNTIME_FILES`. A new runtime folder or file type has to be added to `RUNTIME_DIRS`, `RUNTIME_SUFFIXES` or `RUNTIME_FILES` in `launch.py`.

## Portable release

The portable release folder holds `START HERE.html`, `SHA256SUMS.txt`, `Documentation/`, `Reference Apps/`, the editable `eidolarium/` folder and `Eidolarium.zip`. From an up-to-date, clean checkout, rebuild and verify it with:

```sh
python3 tools/build-portable.py "/path/to/Eidolarium"      # Windows: py -3 tools\build-portable.py "C:\Apps\Eidolarium"
```

This replaces `eidolarium/` with the committed files (without `docs/history/`), writes `Eidolarium.zip`, regenerates `SHA256SUMS.txt` (skipping macOS `._*` files and any Git working copy inside the folder) and checks every checksum and every local link in `START HERE.html`. Add `--check` to verify an existing copy without changing it; the shipped `eidolarium/tools/build-portable.py` can verify the release it sits in.

Copies of this folder update themselves from the GitHub releases ([Updates](docs/installs.md#updates)). For that, each release needs `VERSION` to hold its number, which the release workflow checks against the tag, and a file named `Eidolarium-v1.2.3-portable.zip` on its release page. `tools/sign-release.py` can sign releases so that installed copies accept no others.

The [Microsoft Store package](docs/microsoft-store.md) is built by the Windows app workflow. What the studio sends and keeps is in [Privacy](docs/privacy.md).

## Third-party materials and licensing

[CREDITS.md](CREDITS.md) lists whose work is included and how to ask for something to be removed. Original Eidolarium code and artwork are available under the [MIT License](LICENSE). Third-party material retains its own terms. This repository includes bundled playback libraries with their upstream MIT notices in `vendor/`, and the MediaPipe Tasks Vision runtime and two models (Apache License 2.0) in `vendor/mediapipe/`. Factory artwork, example presets, fonts, and imported format samples may have separate authorship or license terms. Review `RESEARCH.md`, `docs/`, and source attribution before redistribution. No blanket license is granted for third-party materials by this project README.

The comparison with the earlier Zonefire project and its preserved scaffold are kept in local copies under `docs/history/zonefire/`, which Git ignores and this repository does not publish.
