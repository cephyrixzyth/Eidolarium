# Eidolarium

_Formerly Prism Stage. Settings, saved shows, clips, shader names and OSC addresses from before the rename still work; see [Coming from Prism Stage](https://github.com/cephyrixzyth/Eidolarium/blob/main/docs/renamed.md). The same image is also published under its old name, `cephyrixzyth/prism-stage`, so existing installs keep updating._

Eidolarium is a browser studio for audio-reactive visuals, live cue lists and projection mapping. The image serves the studio to browsers on your network; rendering happens in the browser with WebGL. Linux AMD64 and ARM64.

![Eidolarium Workshop](https://raw.githubusercontent.com/cephyrixzyth/Eidolarium/main/docs/workshop-container.webp)

## Quick start

```sh
docker run -d --name eidolarium --restart unless-stopped -p 4863:4863 cephyrixzyth/eidolarium:0.7.0
```

Open `http://SERVER:4863/` from your workstation. In Unraid, use bridge networking and map host TCP port 4863 to container TCP port 4863. Export shows with their media for backups. Browser storage is scoped to the address, port, and protocol you use to open the studio.

## What's inside

- Thousands of audio-reactive presets (MilkDrop-style, shader, flame, field, kinetic, and the new Flow and form families), with MilkDrop, ISF and Shadertoy import.
- Cue lists, A/B decks with a preview monitor, macros, snapshots, audio-following LFOs, master effects and show preflight.
- Projection mapping with a calibration grid, plus output windows for each projector.
- A WebXR workspace for VR and AR: cues, looks and projection corners (early).

## HTTPS

Camera, microphone, Web MIDI and WebRTC need HTTPS or workstation localhost. Turn on built-in HTTPS by setting `EIDOLARIUM_TLS=self-signed`, and map `/config` to keep the certificate. Or put an HTTPS reverse proxy (Nginx Proxy Manager, Caddy, Tailscale Serve) in front of port 4863.

## Workstation features

Run the workstation launcher from the portable download for hardware bridge features: NDI, Spout and Syphon in and out, Windows computer audio, Ableton Link, Pro DJ Link, OSC, Art-Net, sACN, PJ-Link and the phone remote.

## Tags

`latest` is the newest release. Pin a version such as `0.7.0` for repeatable installs. The same images are on `ghcr.io/cephyrixzyth/eidolarium`.

[Docker and Unraid guide](https://github.com/cephyrixzyth/Eidolarium/blob/main/docs/docker-unraid.md) · [Release notes and portable download](https://github.com/cephyrixzyth/Eidolarium/releases/latest) · [Source](https://github.com/cephyrixzyth/Eidolarium) · [MIT license](https://github.com/cephyrixzyth/Eidolarium/blob/main/LICENSE) · [Report an issue](https://github.com/cephyrixzyth/Eidolarium/issues)
