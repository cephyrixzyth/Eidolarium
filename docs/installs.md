# Installations, kiosks and scripts

For a lobby wall, a museum room or a signage screen that should start by itself, keep running and tell you when it does not. Everything here needs `launch.py`.

## Start on a show

```
python3 launch.py --show lobby.zip                 opens the studio on that show and plays from cue 1
python3 launch.py --show lobby.zip --kiosk         the program alone, full screen
python3 launch.py --show lobby.zip --kiosk --start-at-login
```

- `--show` takes a show file or an exported show package with its clips. It is read again at every start, so replacing the file changes the show. The show saved in the browser is not touched, and nothing is saved while the show from the file is open.
- `--kiosk` needs Chrome, Edge or Chromium. It uses its own browser profile and opens the window again when it closes. Set `EIDOLARIUM_BROWSER` to use another browser. Hold Esc for two seconds to leave the program and reach the studio.
- `--start-at-login` writes a start-up entry for your user account with the same options (the Startup folder on Windows, a LaunchAgent on macOS, `~/.config/autostart` on Linux). `--no-start-at-login` removes it. The computer must sign in by itself for a start without anyone there.

A new kiosk profile has the default settings. Leave the program once, import your settings file under Settings, and start again. The first use of the camera, microphone or extra screens asks for permission in that window.

## Links

The same options work in the studio's address, for signage players and bookmarks:

| Part | Meaning |
| --- | --- |
| `show=boot` | The file given with `--show` |
| `show=five-windows` | An example show |
| `scene=Night City` | A scene, by name or id |
| `cue=3` | Take a cue |
| `play=1` or `play=0` | Play or pause |
| `exhibit=1` | The program alone, without controls |
| `view=1` | Nothing is saved, and the cue list is locked |

For example `http://127.0.0.1:4863/?show=boot&cue=1&play=1&exhibit=1`. A link with a show, `exhibit` or `view` never changes the show saved in that browser.

## Alerts

**Settings › Alerts** sends a message through ntfy, Discord, Slack, Telegram or any web address when the studio page closes or stops responding, an output window closes, the picture stays slow for 30 seconds, or no sound comes in for a time you set. It tells you once, and once more when it is over. The launcher sends it, so a stuck page is noticed too; a computer that is off cannot say so. Try it with **Send a test alert** under **This computer**.

## Metrics

`http://127.0.0.1:4863/api/metrics` gives frame rate, outputs, cue, tempo, sound level, processor, memory and NVIDIA graphics figures for Prometheus. Like the rest of the API it answers only on this computer, so run the Prometheus agent there. **Settings › This computer** shows the same figures as graphs.

## Command line

`eidolarium_cli.py` runs the show from a script. `python3 eidolarium_cli.py --help` lists the commands, such as `go`, `cue 4`, `scene "Night City"`, `set look.dimmer 0.5`, `snapshot out.jpg` and `wait`. The exit code is 1 when something did not work.

## Without a network

**Settings › Interface › Keep a copy for offline use** keeps the studio's files in this browser, so it opens when the server can't be reached. Chrome and Edge can also install the studio as an app from the address bar.

`launch.py --ndi-discovery 10.0.0.5` uses an NDI discovery server, for venue networks where NDI devices can't find each other. Your other NDI settings are kept.
