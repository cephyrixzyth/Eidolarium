# Prism Stage on Docker and Unraid

Run on a trusted LAN with `docker run -d --name prism-stage --restart unless-stopped -p 4863:4863 ghcr.io/cephyrixzyth/prism-stage:latest`. Open `http://SERVER:4863/` for the browser studio. In Unraid, use bridge networking and map host TCP port 4863 to container TCP port 4863. The same image runs as a non-root user with no special devices or volume mounts.

Docker Hub also publishes the same image as `cephyrixzyth/prism-stage:latest`, or pin a release such as `cephyrixzyth/prism-stage:0.3.1`. Release numbers are listed under the repository's tags.

The browser does the rendering and keeps shows, media, and settings in its own storage. Export shows with media for backup or transfer. Use one consistent browser address. A change of hostname, port, or protocol creates a separate storage origin.

For camera, microphone, Web MIDI, WebRTC receivers, and local clip storage, the browser needs HTTPS (or localhost). There are two ways to get it: the server's built-in HTTPS, or a reverse proxy in front of plain HTTP. Use access control at a proxy before sharing the studio beyond a trusted network.

## Built-in HTTPS

Built-in HTTPS is off by default. Turn it on with environment variables:

| Variable | What it does |
| --- | --- |
| `PRISM_TLS=self-signed` | Serve HTTPS with Prism Stage's own certificate. |
| `PRISM_TLS_NAMES` | Comma-separated addresses browsers use for the studio, for example `192.168.1.20,nas.local`. They go into the self-signed certificate. `localhost` is always included. |
| `PRISM_TLS_CERT` and `PRISM_TLS_KEY` | Use your own PEM certificate chain and private key instead, for example from Let's Encrypt. Mount them into the container read-only. |

Map a host folder to `/config` so the certificate survives container updates. On Unraid the template uses `/mnt/user/appdata/prism-stage`. The container runs as user 10001, so make the folder writable for it once, with `chown 10001 /mnt/user/appdata/prism-stage` from the Unraid terminal. If the folder is not writable, HTTPS still works, but the certificate changes at every restart.

```
docker run -d --name prism-stage --restart unless-stopped -p 4863:4863 \
  -e PRISM_TLS=self-signed -e PRISM_TLS_NAMES=192.168.1.20 \
  -v /srv/prism-stage:/config ghcr.io/cephyrixzyth/prism-stage:latest
```

Then open `https://SERVER:4863/`. The same port serves HTTPS, and a plain `http://` address on it is redirected to `https://`.

In self-signed mode, Prism Stage makes a small certificate authority of its own the first time it starts and signs the server certificate with it. Until a device trusts that authority, the browser shows a certificate warning that you can click through. Camera and microphone still work after you click through, but to remove the warning, download `https://SERVER:4863/prism-stage-ca.crt` on each device and install it:

- **Windows:** open the file, choose **Install Certificate**, pick **Local Machine**, and place it in **Trusted Root Certification Authorities**.
- **macOS:** open it in Keychain Access, then set it to **Always Trust**.
- **iPhone and iPad:** install the downloaded profile in Settings, then turn it on under **General > About > Certificate Trust Settings**.
- **Android:** install it under **Settings > Security > Encryption & credentials > Install a certificate > CA certificate**.
- **Firefox** keeps its own list: **Settings > Privacy & Security > Certificates > View Certificates > Authorities > Import**.

Only install it on devices you control. Anyone holding the `prism-stage-ca.key` file in the config folder could make certificates those devices trust, so keep that folder private. The authority lasts ten years. The server certificate lasts 397 days and is renewed automatically on a start within 30 days of expiry, or when `PRISM_TLS_NAMES` changes. Devices do not need to install anything again for either.

Changing from `http://` to `https://` gives the browser a new storage origin, so export your shows first and import them at the new address.

## HTTPS through a reverse proxy

Leave `PRISM_TLS` off and point a proxy such as Nginx Proxy Manager, Caddy, or Tailscale Serve at `http://SERVER:4863`, with WebSockets enabled. A proxy is the better choice when you have a real domain name, because its certificate is trusted everywhere without installing anything. You can also open the studio at localhost when Docker runs on your workstation.

## Workstation launcher

`launch.py` takes the same settings as command-line options: `--tls self-signed`, `--tls-names`, `--tls-cert`, `--tls-key`, and `--tls-dir`. Without `--tls-dir`, certificates are kept in `~/.prism-stage/tls`.

## Bridge features

For OSC, the phone remote, Art-Net, sACN, PJ-Link, Ableton Link, Pro DJ Link, and native video sharing, run the workstation launcher as described in the [control bridge guide](control-bridge.md) and [integration guide](integrations.md). The container serves browser assets and has no hardware bridge.

## Release maintenance

The [Container release workflow](../.github/workflows/container-release.yml) runs the unit tests and starts a read-only, web-only container on the GitHub runner. Run it manually on the main branch for a smoke test without publishing. A stable tag such as `v0.2.0` publishes both architectures to GHCR, mirrors the version to Docker Hub, verifies its digest, then updates Docker Hub's `latest` tag.

The mirror job uses the `DOCKERHUB_TOKEN` Actions secret in the `DOCKERHUB` environment. Use a Docker Hub access token with read and write access for the publishing account. The same job then copies [`dockerhub-overview.md`](dockerhub-overview.md) to the Docker Hub overview, which needs read, write and delete access; if the token lacks it, that step fails without affecting the images. Run the workflow manually with `mirror_version` set to the current release to refresh the overview between releases.
