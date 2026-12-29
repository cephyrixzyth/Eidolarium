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

### Shut the computer down at night

Start the launcher with `--allow-shutdown` and add the time *Close the show and shut this computer down* to the schedule. The show fades out, and a message counts one minute in which **Keep it on** calls it off. Without that option the schedule only closes the show. A computer that was asleep at that time is not shut down when it wakes. Use the BIOS or a smart plug to switch it on again in the morning. On Linux the user needs permission to run `systemctl poweroff`; macOS asks once whether the launcher may control System Events.

## Wallpaper and screen saver

`python3 launch.py --wallpaper` puts the program behind the desktop icons, and `python3 launch.py --screensaver 10` shows it over all displays once nobody has touched the computer for ten minutes. A key or a movement ends it. Both can run together, and `--start-at-login` keeps them for the next time you sign in.

| Option | Meaning |
| --- | --- |
| `--wallpaper 2`, `--wallpaper all` | On display 2, or one picture across all of them. Without a word it is the main display. |
| `--show "My show.eidolshow.zip"` | Runs this show from its first cue |
| `--look "Night City"` | Stays on one look |
| `--change 120` | Another look every two minutes. Without a show or a look they change each minute. |
| `--sound mic` | Moves to the microphone. On Windows the computer's own sound is used, elsewhere a steady pulse. |

They need Chrome, Edge or Chromium. The wallpaper stops drawing while a maximised or full-screen window covers it, so games and films have the graphics card to themselves. The screen saver waits while a film, game or presentation fills the screen, and does not lock the computer or keep it awake.

The wallpaper works on Windows and on Linux desktops that use X11. macOS and Wayland do not let a program do this: use a wallpaper app that shows web pages there, start the studio with `--no-browser`, and give the app the address `http://127.0.0.1:4863/?exhibit=window&play=1&change=60`. The screen saver works on them too, on the main display.

To work in the studio while the wallpaper runs, open its address in your browser as usual.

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
| `exhibit=window` | The same, filling its window instead of the screen, and letting the display sleep |
| `change=60` | A new look every 60 seconds |
| `sound=desktop` | Move to the computer's sound (Windows), `mic` or `pulse` |
| `view=1` | Nothing is saved, and the cue list is locked |

For example `http://127.0.0.1:4863/?show=boot&cue=1&play=1&exhibit=1`. A link with a show, `exhibit` or `view` never changes the show saved in that browser.

## Alerts

**Settings › Alerts** sends a message through ntfy, Discord, Slack, Telegram or any web address when the studio page closes or stops responding, an output window closes, the picture stays slow for 30 seconds, or no sound comes in for a time you set. It tells you once, and once more when it is over. The launcher sends it, so a stuck page is noticed too; a computer that is off cannot say so. Try it with **Send a test alert** under **This computer**.

## Metrics

`http://127.0.0.1:4863/api/metrics` gives frame rate, outputs, cue, tempo, sound level, processor, memory and NVIDIA graphics figures for Prometheus. Like the rest of the API it answers only on this computer, so run the Prometheus agent there. **Settings › This computer** shows the same figures as graphs.

## Command line

`eidolarium_cli.py` runs the show from a script. `python3 eidolarium_cli.py --help` lists the commands, such as `go`, `cue 4`, `scene "Night City"`, `set look.dimmer 0.5`, `snapshot out.jpg` and `wait`. The exit code is 1 when something did not work.

## A player for one show

`python3 tools/build-player.py "My show.eidolshow.zip" "/Volumes/USB/My show"` makes a folder with the studio, the show and one start file each for Windows, macOS and Linux. Hand it to a client or a venue: the start file opens the show full screen from its first cue, locked. The computer needs Python 3.9 or newer and Chrome, Edge or Chromium. `python3 tools/build-player.py --check FOLDER` says whether any file was changed since. The show inside is not encrypted: anyone with the folder can open it in Eidolarium.

Add `--with-python` and Windows needs nothing installed: Python travels in the folder, and Edge is already there.

**A signed player** starts only when nothing in it was changed since you signed it, so a venue can't run a damaged copy or a swapped show by accident.

```
python3 tools/build-player.py --new-key my-key.json
python3 tools/build-player.py "My show.eidolshow.zip" "/Volumes/USB/My show" --sign my-key.json
python3 tools/build-player.py --replace-show "New show.eidolshow.zip" "/Volumes/USB/My show" --sign my-key.json
python3 tools/build-player.py --check "/Volumes/USB/My show" --key PUBLIC-KEY
```

- The first line is needed once. Keep `my-key.json` to yourself and keep a copy. It shows the public key, which you can give to anyone.
- `--replace-show` puts a new show in a player you signed. It needs the same key.
- `--check` with your public key says whether a folder is still exactly yours. Run it from your own computer: someone who rewrites the programs in the folder could also remove the check the player does by itself.

## A window of its own

`python3 launch.py --app` opens the studio in a window without tabs, and stops the launcher when that window and its outputs are closed. It has its own browser profile, so shows saved in your usual browser are not in it: export them there and open them here.

## Updates

The portable studio updates itself. About once a day it looks at the project's releases, and **Settings › Version** says when there is a new one. Press **Download the update**. It goes in the next time the studio starts, or right away with **Restart with the update**. Nothing changes under a running show.

- **Settings › Updates** can download new versions by themselves, or stop looking. In a kiosk no message appears on the picture.
- The version before is kept. A new version that fails to start twice is taken back by itself. `launch.py --undo-update` goes back by hand, after you close the studio.
- Files of the studio you changed yourself are replaced. Files you added stay.
- `launch.py --update` updates from the command line. `EIDOLARIUM_UPDATES=off` turns all of it off on that computer.
- Each download is checked against the checksum GitHub publishes for it, and against the project's own signature once it has one.
- Players never update. The Microsoft Store, Docker and Git copies are updated there. Copies of v0.5.0 and older have no updater: download the next version once by hand.

## Edit the show from another computer

The computer at the projectors shows the picture, and you edit its show from a laptop at the desk. Both run `launch.py`.

1. On the show machine, turn on **Phone and tablet remote** and set a **Remote PIN**. Under *Settings › Edit from another computer*, set **This computer** to *Is the show machine*.
2. On the laptop, choose *Edits a show machine* there and enter the address and the PIN.
3. Press **Open its show here**. The show that was open on the laptop is kept under **Restore previous**.

Each change arrives on the show machine a moment later, without stopping the picture. The label at the top of the laptop opens a small panel with the machine's picture, its cue, and buttons for **Back**, **Go**, **Pause** and **Blackout**. **Take my cue there** puts the cue you are looking at on the machine. Running cues on the laptop alone does not change what the machine shows. The output size, the live sliders and the network video settings stay each computer's own.

**Put the show open here on it** replaces the show on the machine with yours in one go, once all its videos have arrived. The projector set-up of the machine stays, unless you untick that. The show that was there is kept under **Revisions** on the machine.

- **Videos, sounds and models** go over by themselves. A cue that needs a new video appears on the machine only when the whole file is there and its checksum is right. After a lost connection, or a restart, the transfer goes on where it stopped.
- **When the connection drops**, go on editing. Your changes are sent when it is back. The machine keeps playing.
- **One computer edits at a time.** A second laptop that connects can watch. **Take over editing** hands the show to it, and **Edit here** does so on the machine itself. The other one is told. If it had changes that were not sent yet, it is disconnected and keeps its own version with them; otherwise it goes on watching. Changes made where nobody is editing are undone.
- A laptop that has been silent for 45 seconds no longer counts as the editor, so the machine can be changed on site again.
- If the machine opened its show with `--show` or a view link, changes last only until it is closed. The laptop says so. Export the show there to keep them.

Anyone with the PIN can edit the show, so give the PIN only to people who may change it, and use a network you trust. With sign-in on at the show machine, use [Edit together](together.md) instead.

## Several studios as one

Under *Settings › Linked studios*, one computer **leads** and the others **follow** it: they copy its cue, scene, play, freeze, blackout, sliders, macros and tempo. Use it for a wall that needs more than one computer, or rooms that run the same show.

1. On each other computer, turn on **Phone and tablet remote** and set the same **Remote PIN** on all of them. Set **This studio** to *Follows the lead* or *Stands by as a backup*.
2. On the lead, choose *Leads the others*, enter that PIN, and press **Find studios** (or type the addresses).
3. Press **Send this show to them**. It goes over with its clips and replaces the open show there. Do this again after each change to the show.

**A backup** follows in the dark: its picture is black, and it sends no light levels and no cue messages. When it has not heard from the lead for the seconds you set, it lights up on the same cue. It then stays in charge until you press **Stand by again**, even when the lead comes back. Connect both computers to a video switcher that mixes or adds the two, or to one that changes to the input with a picture. A backup that never heard from a lead waits a minute before it takes over.

The studios are not locked frame to frame: expect a few hundredths of a second between them, and random or simulated looks differ in detail. For one seamless picture over several projectors use one computer, or [network receivers](projection-calibration.md). Linked studios do not work with sign-in (`--accounts`), because the remote has no PIN then.

## Ableton Live (Max for Live)

`ableton/Eidolarium.amxd` is a MIDI effect for Ableton Live Suite, or Standard with Max for Live. Drag it onto a MIDI track, and turn on *Settings › Remote control and OSC › Listen for OSC* in Eidolarium.

- Eight dials move macros 1 to 8. They can be automated and mapped in Live like any other parameter.
- **Back**, **Go** and **Blackout** press those buttons.
- **Notes take cues**: a clip on the track takes cues at exact times. C1 (note 36) is cue 1, C#1 is cue 2, and so on. The notes also pass through to the next device.
- **Send tempo and beat** sends the tempo of the Live set and its beat while it plays. For tighter sync use Ableton Link instead, and do not use both.
- **OSC port** has to match the port in Eidolarium's settings.

The device sends to this computer. For another one, open it in Max and change the address in `udpsend 127.0.0.1 9000`. It is built by `tools/build-max-device.py` from standard Max objects. It has not been opened in Live yet, only checked for its file format and its messages.

## Ableton Live scenes start looks

The `ableton/Eidolarium` folder is a small script for Live 11 and 12, any edition, without Max. When you start a scene in Live, the look that belongs to it starts here too, on the beat on which Live starts the scene.

1. Copy the folder `Eidolarium` from `ableton` into `Remote Scripts` in Live's User Library. Make the `Remote Scripts` folder if there is none. Start Live again.
2. In Live, open *Settings › Link, Tempo & MIDI* and choose **Eidolarium** as a **Control Surface**. Input and output stay on *None*.
3. In Eidolarium, turn on *Settings › Remote control and OSC › Listen for OSC*.

**A scene that starts in Ableton Live takes** chooses what happens: the cue with the same name, or else the same number, or a column of clips. Names match whatever their capitals, and a tempo in the scene's name is left out. A scene that you click and then replace before it starts does nothing.

Live sends to this computer. For another one, put its address and OSC port in a file named `address.txt` in the script's folder, such as `192.168.1.20 9000`. The script was tested with a stand-in for Live, not in Live yet.

## Stream Deck (Bitfocus Companion)

The `companion/` folder is a Companion module with actions, button colours and variables for the show, scene, cue and tempo. In Companion's settings, point the **developer modules path** at a folder that holds a copy of it, run `npm install` in that copy, then add an *Eidolarium* connection. [HELP.md](../companion/companion/HELP.md) says what to enter. Without the module, Companion's generic OSC and HTTP connections work too.

## Without a network

**Settings › Interface › Keep a copy for offline use** keeps the studio's files in this browser, so it opens when the server can't be reached. Chrome and Edge can also install the studio as an app from the address bar.

`launch.py --ndi-discovery 10.0.0.5` uses an NDI discovery server, for venue networks where NDI devices can't find each other. Your other NDI settings are kept. `launch.py --omt-discovery 10.0.0.5:6399` does the same for OMT.
