# Eidolarium

_Formerly Prism Stage. Environment variables (`PRISM_*`) and saved-show files keep their old names, so existing installs keep working. Releases after v0.3.1 publish the same image as both `cephyrixzyth/prism-stage` and `cephyrixzyth/eidolarium` (GHCR and Docker Hub)._

Eidolarium is a browser studio for audio-reactive visuals, live cue lists and projection mapping. The image serves the studio to browsers on your network; rendering happens in the browser with WebGL. Linux AMD64 and ARM64.

![Eidolarium Workshop](https://raw.githubusercontent.com/cephyrixzyth/Prism-Stage/main/docs/workshop-container.webp)

## Quick start

```sh
docker run -d --name prism-stage --restart unless-stopped -p 4863:4863 cephyrixzyth/prism-stage:0.3.1
```

Open `http://SERVER:4863/` from your workstation. In Unraid, use bridge networking and map host TCP port 4863 to container TCP port 4863. Export shows with their media for backups. Browser storage is scoped to the address, port, and protocol you use to open the studio.

## What's inside

- Thousands of audio-reactive presets (MilkDrop-style, shader, flame, field, kinetic, and the new Flow & form families), with MilkDrop, ISF and Shadertoy import.
- Cue lists, A/B decks with a preview monitor, macros, snapshots, audio-following LFOs, master effects and show preflight.
- Projection mapping with a calibration grid, plus output windows for each projector.
- A WebXR control panel for VR and AR (early).

## HTTPS

Camera, microphone, Web MIDI and WebRTC need HTTPS or workstation localhost. Turn on built-in HTTPS by setting `PRISM_TLS=self-signed`, and map `/config` to keep the certificate. Or put an HTTPS reverse proxy (Nginx Proxy Manager, Caddy, Tailscale Serve) in front of port 4863.

## Workstation features

Run the workstation launcher from the portable download for hardware bridge features: NDI, Spout and Syphon in and out, Windows computer audio, Ableton Link, Pro DJ Link, OSC, Art-Net, sACN, PJ-Link and the phone remote.

## Tags

`latest` is the newest release. Pin a version such as `0.3.1` for repeatable installs. The same images are on `ghcr.io/cephyrixzyth/prism-stage`.

[Docker and Unraid guide](https://github.com/cephyrixzyth/Prism-Stage/blob/main/docs/docker-unraid.md) · [Release notes and portable download](https://github.com/cephyrixzyth/Prism-Stage/releases/latest) · [Source](https://github.com/cephyrixzyth/Prism-Stage) · [MIT license](https://github.com/cephyrixzyth/Prism-Stage/blob/main/LICENSE) · [Report an issue](https://github.com/cephyrixzyth/Prism-Stage/issues)
