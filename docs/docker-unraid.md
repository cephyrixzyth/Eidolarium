# Eidolarium on Docker and Unraid

Run on a trusted LAN with `docker run -d --name eidolarium --restart unless-stopped -p 4863:4863 ghcr.io/cephyrixzyth/eidolarium:latest`. Open `http://SERVER:4863/` for the browser studio. In Unraid, use bridge networking and map host TCP port 4863 to container TCP port 4863. The same image runs as a non-root user with no special devices or volume mounts.

Docker Hub also publishes the same image as `cephyrixzyth/eidolarium:latest`, or pin a release such as `cephyrixzyth/eidolarium:0.7.0`. Release numbers are listed under the repository's tags. The settings below start with `EIDOLARIUM_`. Releases up to v0.4.0 only know them as `PRISM_`, and later ones accept both.

The browser does the rendering and keeps shows, media, and settings in its own storage. Export shows with media for backup or transfer. Use one consistent browser address. A change of hostname, port, or protocol creates a separate storage origin.

For camera, microphone, Web MIDI, WebRTC receivers, and local clip storage, the browser needs HTTPS (or localhost). There are two ways to get it: the server's built-in HTTPS, or a reverse proxy in front of plain HTTP. Turn on [sign-in](#sign-in-and-saved-shows), or use access control at a proxy, before sharing the studio beyond a trusted network.

## Built-in HTTPS

Built-in HTTPS is off by default. Turn it on with environment variables:

| Variable | What it does |
| --- | --- |
| `EIDOLARIUM_TLS=self-signed` | Serve HTTPS with Eidolarium's own certificate. |
| `EIDOLARIUM_TLS_NAMES` | Comma-separated addresses browsers use for the studio, for example `192.168.1.20,nas.local`. They go into the self-signed certificate. `localhost` is always included. |
| `EIDOLARIUM_TLS_CERT` and `EIDOLARIUM_TLS_KEY` | Use your own PEM certificate chain and private key instead, for example from Let's Encrypt. Mount them into the container read-only. |

Map a host folder to `/config` so the certificate survives container updates. On Unraid the template uses `/mnt/user/appdata/eidolarium`. The container runs as user 10001, so make the folder writable for it once, with `chown 10001 /mnt/user/appdata/eidolarium` from the Unraid terminal. If the folder is not writable, HTTPS still works, but the certificate changes at every restart.

```
docker run -d --name eidolarium --restart unless-stopped -p 4863:4863 \
  -e EIDOLARIUM_TLS=self-signed -e EIDOLARIUM_TLS_NAMES=192.168.1.20 \
  -v /srv/eidolarium:/config ghcr.io/cephyrixzyth/eidolarium:latest
```

Then open `https://SERVER:4863/`. The same port serves HTTPS, and a plain `http://` address on it is redirected to `https://`.

In self-signed mode, Eidolarium makes a small certificate authority of its own the first time it starts and signs the server certificate with it. Until a device trusts that authority, the browser shows a certificate warning that you can click through. Camera and microphone still work after you click through, but to remove the warning, download `https://SERVER:4863/eidolarium-ca.crt` on each device and install it:

- **Windows:** open the file, choose **Install Certificate**, pick **Local Machine**, and place it in **Trusted Root Certification Authorities**.
- **macOS:** open it in Keychain Access, then set it to **Always Trust**.
- **iPhone and iPad:** install the downloaded profile in Settings, then turn it on under **General > About > Certificate Trust Settings**.
- **Android:** install it under **Settings > Security > Encryption & credentials > Install a certificate > CA certificate**.
- **Firefox** keeps its own list: **Settings > Privacy & Security > Certificates > View Certificates > Authorities > Import**.

Only install it on devices you control. Anyone holding the `eidolarium-ca.key` file in the config folder could make certificates those devices trust, so keep that folder private. The authority lasts ten years. The server certificate lasts 397 days and is renewed automatically on a start within 30 days of expiry, or when `EIDOLARIUM_TLS_NAMES` changes. Devices do not need to install anything again for either.

Changing from `http://` to `https://` gives the browser a new storage origin, so export your shows first and import them at the new address.

## Sign-in and saved shows

Sign-in is off by default. Turn it on when several people use one server, or when the studio is reachable by people who should not use it. Every page then asks for a name and password, and each person gets **My shows** in the side bar: shows they save there are kept on the server, so they can open them again from any browser.

| Variable | What it does |
| --- | --- |
| `EIDOLARIUM_ACCOUNTS=on` | Ask everyone to sign in, and keep each person's shows on the server. |
| `EIDOLARIUM_ADMIN_USER` and `EIDOLARIUM_ADMIN_PASSWORD` | Create the first administrator at startup, when nobody has an account yet. Ignored after that, so you can remove them once you have signed in. |
| `EIDOLARIUM_SIGNUP` | Whether people can make their own account on the sign-in page. `off` (the default), `approve` (an administrator lets each one in) or `on`. See below. |
| `EIDOLARIUM_LANGUAGE` | The language for everyone until an administrator chooses one in Settings, such as `es-MX` or `de`. `auto` follows each browser. The default is American English. |
| `EIDOLARIUM_TRUSTED_PROXIES` | Behind a reverse proxy: its address or network as the container sees it, for example `172.17.0.1` or `172.16.0.0/12` (comma separated for several). See below. |

Accounts and saved shows are kept in `/config/accounts.db`, and video clips in `/config/clips`, so map `/config` to a host folder (see above) or they are lost when the container is updated. Back them up with your appdata.

If you do not set an administrator, the server log shows a setup code such as `Sign-in is on and nobody has an account yet. Open the studio and use setup code 4F2A-91C0-7B3E`. Open the studio, enter that code, and choose the administrator name and password.

The administrator adds people under **My shows > Manage people**, or lets people make their own account:

- `EIDOLARIUM_SIGNUP=approve` puts **Create an account** on the sign-in page. A new person can't sign in until an administrator presses **Let in** under **Manage people**, which shows how many are waiting. **Remove** turns somebody away.
- `EIDOLARIUM_SIGNUP=on` lets them in right away. Everybody who can reach the server can then use the studio, see shows shared with **Everybody here**, and fill their share of the disk. In LAN bridge mode they can also drive the lights and outputs. Use it only on a network you trust.

People who sign up are never administrators. One address can try 10 new accounts in an hour. Without `EIDOLARIUM_TRUSTED_PROXIES`, everybody behind a reverse proxy counts as one address.

The administrator can give someone a new password or remove them (with their saved shows). Everyone can change their own password there. Passwords are stored as scrypt hashes, sign-ins last 30 days or until a browser has not been used for 14 days, and eight wrong passwords within 15 minutes make the server pause sign-ins for that name. The sign-in page warns before that happens and says how long is left. One address pauses as a whole only after 40 failures, so one person's mistakes do not lock out the household. If the only administrator forgets their password, set a new one from the Unraid console:

```
docker exec -it eidolarium python accounts.py reset-password NAME
```

`python accounts.py create-user NAME --admin` and `python accounts.py list` work the same way.

An administrator who opens the studio for the first time is offered a [walkthrough](start.md#walkthrough) of running the server. It stays under **Start**.

**My shows > Signed-in devices** lists the browsers and phone remotes signed in as you, with when each was last used. Sign out one of them, or all the others at once, for example after using a borrowed laptop. A signed-out tab loses the lights and other bridge outputs within a few seconds.

The server log records sign-ins, failed and paused sign-ins with the address they came from, password changes, and people added or removed.

Behind a reverse proxy, every request reaches the server from the proxy's address. The address the proxy passes on (`X-Forwarded-For`) is used only when `EIDOLARIUM_TRUSTED_PROXIES` names that proxy, because anyone who can reach the server directly could write a false one. Without it sign-in still works, but everyone behind the proxy shares the 40-failure limit. The first request through an unnamed proxy logs a line with the address to use.

Things to know:

- People can share saved shows, edit one at the same time and offer looks to each other; see [Working together](together.md). Behind a reverse proxy, let requests to `/account/live/` stay open for at least 30 seconds (the usual 60 is fine).
- Saved shows hold the show itself: scenes, cues, imported presets, projection and network settings.
- Video clips are copied to your account as you import or use them, and kept in `/config/clips`. Open a saved show in another browser and its clips download from the server the first time they play. **My shows** lists how much clip space you use and can remove clips that none of your saved shows use. One clip can be up to 2 GB and each person can keep 20 GB; change these with `EIDOLARIUM_CLIP_MAX_MB` and `EIDOLARIUM_CLIP_QUOTA_MB` (sizes in MB).
- The show you are working on is copied to your account a few seconds after each change, without a name and without pressing Save. Sign in with another browser and it opens as you left it. If you changed it in two browsers, the studio asks which one to go on with. The other one is kept under **Restore previous** when you open the newer one. Turn this off for a browser under **My shows > Keep the show I am working on in my account**.
- The browser keeps its own copy too, separately for each person, so you can go on when the server is away and two people sharing one computer do not see each other's work. A show this browser kept before sign-in was turned on can be opened once from **My shows**.
- Projector receivers and output windows on other devices are pages of the studio too, so each of those devices signs in once.
- The phone remote (bridge mode only) asks for a name and password instead of the PIN. It stays signed in until you tap **Sign out** on the phone, or as long as any other sign-in. Its own port has no HTTPS, so on an untrusted network use it only through a VPN such as Tailscale.
- Use sign-in together with HTTPS (built-in or a proxy), so passwords are not sent in plain text.

The workstation launcher takes `--accounts`, `--signup`, `--accounts-db FILE` (default `~/.eidolarium/accounts.db`) and `--backups FOLDER`.

## Automatic backups

With sign-in on, the server backs itself up: everybody's accounts, saved shows, working copies, the library and video clips. An administrator sets it up under **Settings > Automatic backups**. It starts with one every day at 04:00 by the server's clock, and keeps seven.

- **How often** is every day, week or month, at the hour you choose. A backup that was missed because the server was off is made when it is back.
- **How many to keep** removes older ones. Backups made with **Back up now** are counted apart, so they never push out the regular ones.
- **Include video clips** keeps each clip once for all backups. On the same disk they are hard links and take no extra room.
- **Put back…** returns accounts, passwords, saved shows, the library and clips to how they were, for everybody. What is there at that moment is backed up first, so it can be undone. Everybody signs in again afterwards.

If a backup fails, administrators are told when they open the studio, and the server tries again after an hour. It never uses the last 256 MB of a disk.

Backups go in `/config/backups`, on the same disk as everything else. To be safe from a failed disk, map a folder on another one and name it in `EIDOLARIUM_BACKUPS`:

```
  -v /mnt/user/backups/eidolarium:/backups -e EIDOLARIUM_BACKUPS=/backups
```

In Unraid, add a path for `/backups` and fill in **Backup folder**. Make the folder writable for user 10001, as for `/config`. Give each server a folder of its own. Keep it private: a backup holds everybody's shows and their password hashes. Sign-ins and the HTTPS certificate files are not in it.

To move to a new server, start it with the same backup folder, make an administrator with the setup code, and press **Put back…**.

## Lights, OSC, Link and NDI from Docker (LAN bridge mode)

By default the image serves only the browser studio. The hardware bridge, which sends DMX lights, talks OSC and PJ-Link, follows Ableton Link or Pro DJ Link, runs the phone remote and moves NDI video, is off, because it lets a page drive equipment on your network.

LAN bridge mode turns the bridge on for signed-in studio pages on any computer. It needs sign-in, and the container should use host networking so Art-Net and sACN broadcasts, OSC, Link and NDI reach your show network directly.

| Variable | What it does |
| --- | --- |
| `EIDOLARIUM_BRIDGE=lan` | Run the bridge for signed-in studio pages on other computers. The server refuses to start in this mode unless `EIDOLARIUM_ACCOUNTS=on`. |
| `EIDOLARIUM_NDI_LIBRARY` | Path inside the container to the NDI runtime (`libndi.so.6`), for NDI output and input. The image does not include it; mount it from the host. |

```
docker run -d --name eidolarium --restart unless-stopped --network host \
  -e EIDOLARIUM_BRIDGE=lan -e EIDOLARIUM_ACCOUNTS=on \
  -e EIDOLARIUM_ADMIN_USER=admin -e EIDOLARIUM_ADMIN_PASSWORD='choose a password' \
  -e EIDOLARIUM_TLS=self-signed -e EIDOLARIUM_TLS_NAMES=192.168.1.20 \
  -v /srv/eidolarium:/config ghcr.io/cephyrixzyth/eidolarium:latest
```

On Unraid, set **Network Type** to **Host** in the template, set **Bridge mode** to `lan`, and turn on sign-in. With host networking the port mapping is ignored and the studio is at port 4863 of the server itself; the phone remote uses 4864, OSC listens on 9000, and Pro DJ Link uses 50000 to 50002, so keep those ports free on the server.

How it behaves:

- Every request to the bridge from another computer must carry a valid sign-in, come from the studio's own address, and pass the same same-site checks as on a workstation. A page on another website gets nothing.
- Requests that arrive through a reverse proxy on the same server must sign in too, even though they come from the server itself.
- One studio tab at a time is in charge of the lights and outputs, as on a workstation. Another signed-in tab shows "Another studio tab is sending the lights".
- Use HTTPS (built-in or a proxy) so passwords and the session cookie are not sent in plain text.

What works from Docker on Linux: DMX over Art-Net and sACN, OSC in and out, PJ-Link, the phone remote, Pro DJ Link, and following an Ableton Link session with the built-in listener. NDI works once the runtime is mounted and `EIDOLARIUM_NDI_LIBRARY` points at it; if sources do not appear, give NDI the senders' addresses with an `ndi-config.v1.json` in a folder named by `NDI_CONFIG_DIR`. Spout, Syphon and desktop audio capture need the Windows or macOS launcher.

The workstation launcher takes `--bridge-lan` (with `--accounts` and `--host 0.0.0.0`) for the same mode.

### Web pages in Docker

The image has no browser, so [web page layers](workshop.md#web-pages) need one in a container of its own beside it, for example [chromedp/headless-shell](https://hub.docker.com/r/chromedp/headless-shell):

```
docker run -d --name eidolarium-browser --restart unless-stopped --shm-size 1g \
  -p 127.0.0.1:9222:9222 chromedp/headless-shell:stable
```

Then add `-e EIDOLARIUM_BROWSER_URL=http://127.0.0.1:9222` to Eidolarium (with host networking, as above). Keep the port on `127.0.0.1`: whoever reaches it controls that browser. Each account has its own sign-ins on pages, kept until the browser is no longer in use. Addresses on the server itself (`localhost`, `127.0.0.1`) are refused for people on other computers; use the server's network address.

## HTTPS through a reverse proxy

Leave `EIDOLARIUM_TLS` off and point a proxy such as Nginx Proxy Manager, Caddy, or Tailscale Serve at `http://SERVER:4863`, with WebSockets enabled. With sign-in on, raise the proxy's upload limit so video clips can reach the server: in Nginx Proxy Manager add `client_max_body_size 2048m;` under the host's **Advanced** tab. A proxy is the better choice when you have a real domain name, because its certificate is trusted everywhere without installing anything. You can also open the studio at localhost when Docker runs on your workstation.

## When presets or effects do not draw

The pictures are drawn by the browser you open the studio in, not by the server, so the server needs no graphics card. A yellow bar in the studio says what is wrong:

- **No WebGL 2, or drawing without the graphics card.** In Chrome or Edge, open Settings, System, turn on "Use graphics acceleration when available" and restart the browser. If it is already on, restart the browser and update the graphics driver.
- **Opened over plain http.** The browser then blocks the camera, microphone, MIDI, screen capture, stored video clips and depth effects on the graphics card. Use one of the HTTPS ways above.

## Browser security headers

Every page tells the browser to run only Eidolarium's own scripts, never to guess file types, and not to let other sites show the studio inside a frame. The studio can still connect to stream, audio and Audiotheca addresses you type in. If you embed the studio in another site's page (an `iframe` in a dashboard, for example), it no longer appears there; open it in its own tab.

## Workstation launcher

`launch.py` takes the same settings as command-line options: `--tls self-signed`, `--tls-names`, `--tls-cert`, `--tls-key`, and `--tls-dir`. Without `--tls-dir`, certificates are kept in `~/.eidolarium/tls`.

## Bridge features

For OSC, the phone remote, Art-Net, sACN, PJ-Link, Ableton Link, Pro DJ Link, and native video sharing, run the workstation launcher as described in the [control bridge guide](control-bridge.md) and [integration guide](integrations.md). The container serves browser assets and has no hardware bridge.

## Release maintenance

The [Container release workflow](../.github/workflows/container-release.yml) runs the unit tests and starts a read-only, web-only container on the GitHub runner. Run it manually on the main branch for a smoke test without publishing. A stable tag such as `v0.2.0` publishes both architectures to GHCR, mirrors the version to Docker Hub, verifies its digest, then updates Docker Hub's `latest` tag.

The mirror job uses the `DOCKERHUB_TOKEN` Actions secret in the `DOCKERHUB` environment. Use a Docker Hub access token with read and write access for the publishing account. The same job then copies [`dockerhub-overview.md`](dockerhub-overview.md) to the Docker Hub overview, which needs read, write and delete access; if the token lacks it, that step fails without affecting the images. Run the workflow manually with `mirror_version` set to the current release to refresh the overview between releases.
