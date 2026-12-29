# Remote control, lights and projectors

Eidolarium can be driven from other devices and can drive lights and projectors. All of this goes through the small control bridge built into `launch.py`, so start the studio with `python launch.py` (or the launch shortcut) on the computer running the show. Without the launcher, for example when the files are opened from another web server, the panels say the bridge is not running and nothing else changes.

Open **Settings** and scroll to **Connection status**, **Remote control and OSC**, **Projectors**, **Light fixtures** and **Lights (DMX)**. Every option is saved on this computer and travels in an exported rig file.

## More than one studio tab

Only one studio tab runs the bridge at a time: the one opened first. It takes
the remote, OSC and REST commands and sends the lights, the video share, the
phone's state and tempo changes to Link. Other studio tabs say "another studio
tab is in charge" under Settings › Connection status. Close the first tab and
the next one takes over within about a second.

If the launcher restarts while the studio is open, the studio sends its
settings again on its own; there is no need to reload.

## Phone and tablet remote

1. Turn on **Phone and tablet remote**. The default port is 4864.
2. **Connection status** shows the address to open, such as `http://192.168.1.20:4864/`, and the PIN. The PIN changes each time Eidolarium starts unless you set your own **Remote PIN** (4 to 12 digits).
3. On the phone, open the address on the same Wi-Fi network and enter the PIN, or scan the **QR code** under the address with the phone's camera: it opens the remote already paired with the current PIN (the PIN travels in the part of the address after `#`, which the phone keeps to itself and clears once read). With sign-in on, the code opens the sign-in page.

The remote has Go, Back and Cut, blackout, fade, freeze, play, tap tempo, autopilot, strobe, scene stepping, the A/B decks, the master dimmer and crossfader, all eight macros, every cue, a scene grid and a text field for the lyrics overlay. **Every action** lists the remaining keyboard actions. The scene grid shows the active playlist, else scenes rated three stars or more, else the scenes in the cue list. A small picture of the program refreshes up to the rate set in **Picture on the remote**.

**Control surface:** pages laid out under *Live stage › Control surface* appear on the remote too. **Fill the screen** shows just the page, and several fingers can move several widgets at once.

**Phone sensors:** tick **Send tilt and compass** on the remote (an iPhone asks for permission first) and drag on the **touch pad**. Tilt left-right, tilt forward-back, the compass heading and the pad's X and Y arrive in the studio as values from 0 to 1, about 15 times a second. Use them as LFO shapes (*Follow phone tilt*, *Follow phone pad X* and so on) or as sources on the Performance panel (**Phone tilt left-right**, **Phone pad X**…). They hold their last value when the phone stops sending. REST and MCP clients can send the same thing: `{"type":"sensor","values":{"padX":0.5}}`.

**Send a photo or video:** pick a photo or video on the phone, choose a clip layer (or *Any layer*) and tap **Send**. It goes into the next empty slot of that layer, and **Play it now** starts it at once. Photos become a 4-second still clip at up to 1920 × 1080; the phone turns HEIC and very large photos into JPEG before sending. Videos go as they are (MP4, WebM or MOV; the browser has to be able to play them). The limit is 100 MB per file (`EIDOLARIUM_PHONE_MEDIA_MB`); behind a reverse proxy, raise its body size limit too. The clip is stored like any other clip, so it is saved with the show.

**Phone camera:** press **Start** under *Phone camera* on the remote and the phone's camera arrives in the studio as live video: choose *Any phone camera*, or the phone by name, in the menu above **Enable camera** of a Media layer. The picture goes straight from phone to studio over WebRTC, so both must be on the same network.

**Secure remote (HTTPS):** phones share their camera, and iPhones their tilt sensors, only with a secure page. Turn on **Secure remote (HTTPS)** under *Settings › Remote control and OSC*; the address then starts with `https://`. The certificate is made on your computer, so the phone warns the first time. To get rid of the warning, open `https://your-address:4864/eidolarium-ca.crt` on the phone and install it as a trusted certificate (on iPhone also switch it on under *Settings › General › About › Certificate Trust Settings*). It is the same certificate the studio's own HTTPS uses.

**Mapping nudge:** stand at the wall and move a corner of the selected projector output from the phone, in steps of 0.25, 1 or 5 output pixels; hold an arrow to repeat. *Selected corner* is the corner picked on the Mapping page. Over REST: `{"type":"nudge","dx":1,"dy":0,"px":0.25,"corner":0}` (corners count from 0, top left, clockwise). Nudges are part of the mapping undo history.

**VR and AR:** on a headset, or a phone with AR, the remote also offers **Enter VR** and **Enter AR**, to run the show and drag projection corners on the real wall. It needs **Secure remote (HTTPS)**. See [Projection mapping from a headset](performing.md#projection-mapping-from-a-headset). Over REST: `{"type":"mapping","op":"move","shape":0,"index":0,"x":0.1,"y":0.05,"done":true}` moves a point of the selected output to a position from 0 to 1. Shape 0 is its corners and 1 onward its surfaces; `done` closes the undo step. The other operations are `output` (`by`: 1 or -1), `grid`, `undo` and `raster` (`on`), the plain test grid used for marking, which turns itself off after 3 minutes.

When sign-in is on (`--accounts`), the remote asks for an Eidolarium name and password instead of the PIN, and **Connection status** says so instead of showing a PIN. The phone stays signed in until you tap **Sign out** on it, and anyone with an account can run the show from it. Eight wrong passwords for one name pause sign-in for that name for up to 15 minutes. Without **Secure remote (HTTPS)** the password crosses the network in plain text: use it on a network you trust, or through a VPN.

Without sign-in, anyone on the network who knows the PIN can run the show. Eight wrong PINs from one device lock it out for a minute. The remote port serves only the remote page and its PIN-checked commands, never the studio, files or settings. Turn the remote off when you do not need it. Your computer's firewall may ask to allow Python on the network the first time.

## Stage display

Any screen on the network can show the performers or the crew where the show is. Turn on **Phone and tablet remote**, then open the address under **Cue list › Stage display** (the remote's address with `stage.html` at the end) and enter the same PIN. A device that already runs the phone remote is signed in.

The big view has the running cue, its remaining time, its notes, the next cue with its notes, and a clock. While [lyrics](performing.md#text-and-lyrics) are used it also has the line that is sung and the one after it. **Rundown** lists every cue with its start time and length, marks the running one and says how late or early the show is against the plan. The remaining time turns red for the last ten seconds, and a cue that waits for Go says so. A message typed on the Cue list, or sent to `/eidolarium/stage` over OSC, appears across the top until you take it down. The page only reads: nothing on it can change the show.

## Stage timers

**Cue list › Stage timers** holds up to eight clocks for speakers and crew. Each one:

- counts down a length, ends at a time of day, or counts up as a stopwatch
- turns yellow for the last minute, or for as long as you set
- goes on in red below zero, stops there, or starts the next timer

**−1 min** and **+1 min** change a timer while it runs. The timers go by this computer's clock, so they keep going while the studio is closed or reloaded. Their names and lengths are saved with the show.

The stage display shows them under the running cue, and **Timers** fills the screen with them. **Show QR code** lets a phone open that view with one scan. The code carries the PIN of the remote, which can also run the show, so show it to the crew and not to the audience. For the audience, put `{timer}` in a text overlay: it is the first timer that runs, and `{timer1}` to `{timer8}` go by number.

A cue starts one with `timer Talk start`. Other words are `pause`, `reset`, `restart`, `+1:00`, `-1:00`, and a new length such as `timer Talk 5:00`, which also starts it. Without a name it is the first timer. The OSC message `/eidolarium/timer "Talk start"` and the REST command `{"type":"timer","text":"Talk start"}` do the same.

## Teleprompter

The stage display can also show a script that moves along with the speaker. Write or paste it under **Cue list › Teleprompter**, then open the stage display and press **Prompter**.

- Lines that start with `#` name a part, such as `# Welcome`. Text in square brackets, such as `[smile]`, is a note: it is shown, but not expected to be spoken.
- **Follows the speaker** listens to the microphone and marks each word as it is said. When the speaker stops or says something else, the script waits. It finds the place again after a few words, also when a line was skipped. A jump to another part needs a whole phrase.
- **Steady pace** moves at the words a minute you choose. **By hand** moves only when you ask.
- **Back** and **Forward** move by one line in every mode, and the list beside them goes to a part.
- **Mirrored** turns the text round for a teleprompter glass.

**Shift+P** starts and stops it, and so can a controller, a pedal or the phone remote. A cue sends `prompter start`, `stop`, `top`, `next`, `back`, or the name of a part, such as `prompter Welcome`. The script is saved with the show.

Listening works in Chrome and Edge. Chrome sends the sound to Google for it, unless you turn on *Settings › Speech recognition › Recognise on this computer*. Use a microphone close to the speaker, and set the language there or in the panel. It was tested with a pretend speaker, not yet on a stage.

## Cues and clips on a lighting desk (CITP)

Turn on *Settings › Desk and tracking input › Show cues and clips on the desk*. A console that speaks CITP/MSEX (versions 1.0 to 1.2), such as grandMA, ChamSys, Avolites or Hog, then finds a media server called Eidolarium. It lists the cues and each clip layer with pictures, shows what plays, and can watch the program as a stream.

The console picks them over DMX. In *Desk control*, give one channel **Cue by number** and one channel to each **Clip layer by number**: the value is the number in the library, and 0 stops a clip layer. A cue changes when the value changes to another number. The console and this computer must be on the same network, and its firewall must let the console connect to the launcher. The Windows firewall asks for this the first time.

This follows the published CITP documents and was tested with a stand-in desk, not with a real console.

## Lighting desk and tracking input

*Settings › Desk and tracking input* lets a lighting desk move the studio's controls. Choose Art-Net or sACN, then add channels under **Desk control**: type the universe and channel, or press **Learn** and move a fader. A channel can move any control or macro (within limits, and in 16 bit with the next channel), take a cue by number (level 1 is cue 1), start a clip column, go to the next cue, or switch blackout and freeze. **Add the 16-channel layout** adds these from one start address, to patch as a 16-channel fixture on the desk:

| Channel | Moves |
| --- | --- |
| 1 to 7 | Master dimmer, intensity, scale, motion, hue shift, speed, A/B crossfader |
| 8 | Cue by number, 0 for none |
| 9 to 16 | Macros 1 to 8 |

When the studio starts, faders set their controls at once, but a channel that is already up does not take a cue. The desk counts as *Lighting desk* in *Control priority*. The status line shows each sender with its rate, jitter and priority, and **Incoming channels** shows the levels. When several desks send one universe, the highest sACN priority counts, and equal ones are merged, highest level first.

- **Take cues from ArtTrigger**: macro and show numbers take the cue with that number.
- **Tracking**: PosiStageNet positions (in metres) or TUIO markers and fingers (0 to 1) move controls too. Add a tracker, and set the positions for the lowest and highest value.
- **Merge with the lighting desk** (*Settings › Lights*) combines the desk's levels with the studio's own lights: highest level first, or the desk alone with the studio as a backup when it goes silent. Send the desk here, and only the studio to the lights.
- **Hands over a Leap Motion controller** and **Eye tracker (Gazepoint)** read those sensors through their makers' own programs on the computer that runs the launcher. See [Hands, eyes and tilting controllers](#hands-eyes-and-tilting-controllers).
- **Find Art-Net devices** lists the nodes on the network and their universes.

### Arduino boards and USB controllers

Knobs, buttons and sensors you built yourself can move the same controls. This works in Chrome and Edge, without the launcher.

- **Arduino board:** load *File › Examples › Firmata › StandardFirmata* from the Arduino program onto the board, close that program, then press **Connect an Arduino board** in *Desk control* and choose its port. Knobs and sensors on A0 to A5 give 0 to 1. A button between D2 to D13 and ground gives 1 while pressed; no resistor is needed. With a sketch of your own, choose *Own sketch* and print one line per change at 115200 baud: a name and a value from 0 to 1, such as `knob 0.5`.
- **USB controller:** press **Connect a USB controller** for joysticks, pedals, button boxes and knobs that are not a standard gamepad. Every axis and button the device describes gets a name. Keyboards and mice are kept back by the browser. A MakeyMakey is a keyboard, so use *Settings › Shortcuts*; for Xbox and PlayStation controllers use *Settings › Gamepad*.

Then press **Add a USB or sensor control**, press **Learn**, move the control, and choose what it moves. A device that was allowed once connects by itself at the next start. This was tested with stand-in devices, not with a real board or controller.

### Hands, eyes and tilting controllers

These join the same list under **Add a USB or sensor control**. Controls that never rest, such as a tilt, are easier to choose from the list than with **Learn**.

- **Joy-Cons and the Pro Controller:** pair one with the computer over Bluetooth, then press **Connect a USB controller**. Besides its buttons and sticks it tells how it is held: *Tilt along*, *Tilt across* and *Shake*. Half way is level.
- **3D mouse** (3Dconnexion SpaceMouse and the like): press **Connect a USB controller**. Each way of pushing, tipping and twisting the cap is a control of its own, half way at rest. If nothing moves, close the maker's own program.
- **Leap Motion:** start its tracking service, which has to offer its data to other programs over WebSocket: Orion and older do by themselves (*Allow Web Apps* in its settings), and for newer versions Ultraleap has a separate WebSocket program. Then turn on *Hands over a Leap Motion controller*. Each hand gives its place across, height, nearness, fist, pinch and turn, and whether it is there. A hand that leaves keeps its last place.
- **Eye tracker:** start Gazepoint Control and calibrate, then turn on *Eye tracker (Gazepoint)*. It gives where you look on the screen. Other trackers can send OSC instead.
- **Without a sensor:** a camera can watch your hands, eyes and head. See [The camera and the microphone as live data](performing.md#the-camera-and-the-microphone-as-live-data).

None of these has been tried with the real device yet.

## Control recorder

The **Control recorder** on the Live stage keeps what MIDI controllers, OSC, phones and a lighting desk do, and plays it back by hand, in a loop, or with a cue. Takes are saved with the show.

## PTZ cameras

*Settings › PTZ cameras* steers network cameras that speak VISCA (over IP on UDP 52381, or TCP 5678) and recalls their stored positions. A cue recalls one with the send `camera Stage left 3`: the camera's name and the position.

## OSC

Turn on **Listen for OSC** and set the port (9000 by default). TouchOSC, Open Stage Control, QLab, Bitfocus Companion (Stream Deck), lighting desks and DAWs can then send these messages. Buttons act when their value is above 0.5, so a button that sends 1 on press and 0 on release fires once.

**OSCQuery:** while OSC is listening, the same port number also answers [OSCQuery](https://github.com/Vidvox/OSCQueryProposal) over TCP (for example `http://127.0.0.1:9000/`). TouchDesigner's OSCQuery components, Chataigne, Vezér, Open Stage Control and other OSCQuery clients can browse every `/eidolarium` address with its type, range, a description and the current value (scene, tempo, macros, cues by name, clip slots, audio levels, every action), instead of typing addresses. With the optional `zeroconf` Python package installed, the launcher also announces it on the network as `_oscjson._tcp` so those tools list Eidolarium on their own. **Connection status** shows the OSCQuery port when it is up.

**Patterns:** one message can reach several addresses. `*` stands for any text, `?` for one character, `[1-3]` for one of a range, `[!1]` for anything else and `{look.hue,look.blur}` for one of a list, within one part of the address: `/eidolarium/clip/*/stop` stops every layer and `/eidolarium/macro/[1-4] 0` turns four macros down. Patterns work under `macro`, `param`, `set`, `raw` and `clip`. Buttons, cues and actions need their full address, so a stray star can't press them all.

**Take OSC only from** limits who can send, by IP address: `192.168.1.20, 192.168.1.21`, or `192.168.1.0/24` for a whole network. This computer is always allowed. Leave it blank to take OSC from anybody on the network. OSC has no password and a sender's address can be faked, so this keeps out mistakes, not attackers.

**Monitor incoming OSC** under the bridge status lists the last 12 messages the bridge heard, with their arguments and what each did: the command it became, *no action* (an unknown /eidolarium address or a button value of 0.5 or less), *not a /eidolarium address*, or that the sender is not allowed. The same list is in `GET /api/info` as `osc.recent`.

### What is sent out

The panel **Signals sent** on the Live stage lists everything that leaves the studio by MIDI and OSC, and the orders of cues to projectors, switchers, cameras, OBS and MQTT, with the time and where it went. Use it to see what a cue really sent, or why a light on a controller stays dark. Repeats within a second become one line with a count. The MIDI clock and timecode are left out until you turn them on, and **Pause** holds the list still. It shows what was sent, not whether it arrived. DMX and sound over the network are not listed.

### Addresses

| Address | What it does |
| --- | --- |
| `/eidolarium/go` | Next cue with the crossfade |
| `/eidolarium/cut` | Cut to the next cue |
| `/eidolarium/back` | Previous cue |
| `/eidolarium/cue/3` or `/eidolarium/cue 3` | Take cue 3 |
| `/eidolarium/song/2`, `/eidolarium/song/next`, `/eidolarium/song/prev` | Start a song of the cue list |
| `/eidolarium/live/scene 3 "Chorus"` | Say which scene has started in Ableton Live, by number and name |
| `/eidolarium/timer "Talk start"` | Start, `pause`, `reset` or `restart` a [stage timer](#stage-timers), give it `+1:00` or a length such as `5:00` |
| `/eidolarium/stage "Two minutes"` | Show a message on the stage display (an empty string takes it down) |
| `/eidolarium/blackout`, `/eidolarium/play`, `/eidolarium/freeze`, `/eidolarium/fade`, `/eidolarium/strobe`, `/eidolarium/autopilot`, `/eidolarium/tap` | The matching button |
| `/eidolarium/scene/next`, `/eidolarium/scene/prev`, `/eidolarium/scene/random` | Step through the library |
| `/eidolarium/macro/1 0.5` | Set macro 1 to 50% |
| `/eidolarium/set/look.dimmer 0.8` | Set a control, 0 to 1 across its range |
| `/eidolarium/raw/look.hue 45` | Set a control in its own units |
| `/eidolarium/action/<id>` | Any action from the table below |
| `/eidolarium/text "Hello"` | Show a line on the text overlay (an empty string hides it) |
| `/eidolarium/param/3 0.5` | Move the running scene's third parameter, 0 to 1; `/eidolarium/param/3/x` and `/y` for a two-way pad |
| `/eidolarium/color/text "#ff8800"` | Set a colour: `text`, `scope` (the oscilloscope) or `param.0` (the scene's first parameter, counted from 0) |
| `/eidolarium/track "Title" "Artist" "Album"` | Say which track is on, for the *Now playing* panel; artist and album are optional |
| `/eidolarium/bpm 128` | Set the tempo, for DJ software or scripts that send tempo over OSC |
| `/eidolarium/beat` or `/eidolarium/beat 3` | Mark a downbeat now, or beat 3 of the bar (counting from 1) |

Ableton Link, Pioneer Pro DJ Link, NDI, Spout and Syphon are in [integrations.md](integrations.md).

Set **Send OSC feedback to** and its port to receive changes back: `/eidolarium/scene`, `/eidolarium/cue`, `/eidolarium/bpm`, `/eidolarium/dimmer`, `/eidolarium/crossfader`, `/eidolarium/speed`, `/eidolarium/playing`, `/eidolarium/blackout`, `/eidolarium/autopilot`, `/eidolarium/strobe`, `/eidolarium/frozen` and `/eidolarium/macro/1` to `/eidolarium/macro/8`. Use them to light buttons and move faders on a control surface.

The studio also sends the music it hears, five times a second while it changes: `/eidolarium/audio/level`, `/eidolarium/audio/bass`, `/eidolarium/audio/mid`, `/eidolarium/audio/treble`, `/eidolarium/audio/hit`, and the drum triggers `/eidolarium/audio/kick`, `/eidolarium/audio/snare` and `/eidolarium/audio/hat`, the fixed bands `/eidolarium/audio/sub`, `lowMid`, `highMid` and `air` (0 to 1, after the gain and gate in Settings › Audio), the music structure `/eidolarium/audio/percussive`, `harmonic`, `drums`, `bassline`, `voice`, `build`, `drop` and `section`, `/eidolarium/beat` (the beat count, an integer), and with it `/eidolarium/bar` and `/eidolarium/beatInBar` (both counted from 1, using the beats per bar in Settings › Tempo). A new track is sent as `/eidolarium/track` with its title, artist and album. Lighting desks, TouchDesigner or an AI video setup can follow the same music as the visuals without a second audio input. For tight beat sync use Ableton Link instead; OSC feedback is only as fresh as its last update.

### Controls for `/eidolarium/set`

| Id | Control | Range |
| --- | --- | --- |
| `control.intensity` | Intensity | 0 to 1 |
| `control.scale` | Scale | 0 to 1 |
| `control.motion` | Motion | 0 to 1 |
| `control.hue` | Hue shift | 0 to 1 |
| `playback.speed` | Speed | 0.1 to 4 |
| `look.dimmer` | Master dimmer | 0 to 1 |
| `look.brightness` | Brightness | 0 to 2 |
| `look.contrast` | Contrast | 0 to 2 |
| `look.saturation` | Saturation | 0 to 3 |
| `look.hue` | Hue rotate | -180 to 180 |
| `look.blur` | Soften | 0 to 12 |
| `audio.gain` | Audio sensitivity | 0 to 4 |
| `perf.crossfader` | A/B crossfader | 0 to 1 |
| `strobe.rate` | Strobe rate | 0.5 to 20 |
| `strobe.duty` | Strobe length | 0.05 to 0.9 |
| `fx.zoom` | Zoom | 0.5 to 3 |
| `fx.kaleido` | Kaleidoscope segments | 0 to 16 |
| `fx.kaleidoSpin` | Kaleidoscope spin | -2 to 2 |
| `fx.split` | RGB split | 0 to 1 |
| `fx.pixel` | Pixelate | 1 to 64 |
| `fx.trails` | Trails | 0 to 0.97 |
| `fx.slice` | Glitch slices | 0 to 1 |
| `fx.blocks` | Glitch blocks | 0 to 1 |
| `fx.vhs` | VHS tape | 0 to 1 |
| `fx.crt` | CRT screen | 0 to 1 |
| `fx.themeMix` | Colour theme amount | 0 to 1 |
| `play.length` | Play: length | 0 to 1 |
| `play.size` | Play: size | 0 to 1 |
| `play.count` | Play: how many | 0 to 1 |
| `play.spread` | Play: reach | 0 to 1 |
| `play.speed` | Play: speed | 0 to 1 |
| `play.wobble` | Play: wobble | 0 to 1 |
| `play.roam` | Play: how far it goes | 0 to 1 |
| `play.hue` | Play: colour | 0 to 1 |
| `play.hueSpread` | Play: colour range | 0 to 1 |
| `play.copies` | Play: copies | 1 to 12 |
| `play.driftX` | Play: scroll sideways | -1 to 1 |
| `play.driftY` | Play: scroll up and down | -1 to 1 |
| `play.zoom` | Play: pull in, push out | -1 to 1 |
| `play.twist` | Play: twist | -1 to 1 |
| `play.turn` | Play: colours change | 0 to 1 |
| `play.opacity` | Play: opacity | 0 to 1 |

### Clip layers

`/eidolarium/clip/2/5` plays the clip in layer 2, slot 5 of the Live stage's clip layers (sending it again while it plays stops it), `/eidolarium/clip/2/stop` stops layer 2 and `/eidolarium/clip/stop` stops every layer. `/eidolarium/clip/2/5/piece/4` plays the fourth piece of a clip that is cut into pads. Over REST the command is `{"type":"clip","layer":1,"slot":4}`, counting from 0; `"piece":3` adds the piece, `"slot":null` stops the layer and `"layer":null` stops them all.

### Actions for `/eidolarium/action`

Opening windows, presenting fullscreen, Learn, Settings and the help panel need a click in the studio, so remote controllers cannot run them.

| Id | Action |
| --- | --- |
| `togglePlay` | Pause or resume animation |
| `blackout` | Blackout |
| `fadeBlack` | Fade to black and back |
| `freeze` | Freeze frame |
| `present` | Present on this screen |
| `openOutput` | Open projector window |
| `pip` | Floating preview window |
| `miniMonitor` | Show or hide mini monitor |
| `nextCue` | Go to next cue (crossfade) |
| `cutCue` | Cut to next cue |
| `prevCue` | Back to previous cue |
| `nextSong` | Next song in the cue list |
| `prevSong` | Previous song in the cue list |
| `nextScene` | Next scene in library |
| `prevScene` | Previous scene in library |
| `randomScene` | Random scene |
| `speedUp` | Speed up |
| `speedDown` | Slow down |
| `speedReset` | Normal speed |
| `dimUp` | Master dimmer up |
| `dimDown` | Master dimmer down |
| `tap` | Tap tempo |
| `autopilot` | Autopilot on or off |
| `strobe` | Strobe on or off |
| `xfadeAuto` | Auto crossfade A ↔ B |
| `swapAB` | Take deck B live |
| `learn` | Learn mode for MIDI and keys |
| `textNext` | Show next text or lyric line |
| `textPrev` | Show previous text line |
| `textClear` | Hide text overlay |
| `drop` | Throw a drop effect over the picture |
| `fxReset` | Turn master effects off |
| `hud` | Show or hide performance HUD |
| `still` | Save program image |
| `record` | Start or stop recording |
| `replay` | Save the last seconds as a video |
| `replayClip` | Put the last seconds in a clip slot |
| `settings` | Open settings |
| `help` | Show keyboard shortcuts |

## REST API

Scripts on the same computer can send the same commands as JSON. Requests must come from this computer and carry the header `X-Eidolarium-Bridge: 1`, which a web page on another site cannot add.

```sh
curl -X POST http://127.0.0.1:4863/api/command \
  -H 'Content-Type: application/json' -H 'X-Eidolarium-Bridge: 1' \
  -d '{"type":"cue","index":0}'
curl http://127.0.0.1:4863/api/state
curl -o program.jpg 'http://127.0.0.1:4863/api/snapshot.jpg?width=1280'
```

Command shapes: `{"type":"action","id":"blackout"}`, `{"type":"cue","index":0}` (cue 1), `{"type":"scene","id":"<scene id>"}`, `{"type":"macro","index":0,"value":0.5}`, `{"type":"set","target":"look.dimmer","value":0.8}` (add `"normalized":false` for the control's own units) and `{"type":"text","text":"Hello"}`. `GET /api/state` returns the show, scene, cue, cue names, tempo, dimmer, macros and the remote's scene grid. The studio must be open in a browser tab to act on commands. `GET /api/snapshot.jpg?width=1280` returns a JPEG still of the program output, 64 to 3840 pixels wide with the program's shape kept; it answers 503 when no studio tab replies within four seconds.

## AI assistants (MCP)

`eidolarium_mcp.py` lets an AI assistant that supports the Model Context Protocol, such as Claude Desktop or Claude Code, run the show through the REST API above. It needs only Python and the launcher; nothing is sent anywhere but this computer's studio.

- **Claude Code:** `claude mcp add eidolarium -- python3 /path/to/eidolarium/eidolarium_mcp.py`
- **Claude Desktop and other clients:** add a stdio server whose command is `python3` (on Windows `py`) with the argument `/path/to/eidolarium/eidolarium_mcp.py`.

The assistant can:

- **Look:** read the show state (scene, cue list, tempo, dimmer, macros and scene ids), the live scene's parameters, and the latest notices and errors, and see a still of the program.
- **Try out of sight:** draw any scene, or shader code it wrote, away from the program and look at the result. A shader that does not compile comes back with the compiler's error and line number.
- **Change the show:** take a cue by number, run the remote-safe actions listed above, set any control from the `/eidolarium/set` table, move a macro or a scene parameter, load a scene, show a line of text, set the tempo, and add a shader to the show as a new scene (without making it live).
- **Read the manual:** search these pages, with or without a studio open.

**Settings › AI assistants › An assistant may change the show** decides what happens with changes: *Yes*, *Ask me each time* (a card in the corner of the studio with **Allow**, **Allow for 10 minutes** and **No**; no answer within 25 seconds counts as no), or *No, only look*. Every change is listed in the notice log with an [AI] tag. The launcher takes at most 10 assistant commands a second. These limits are for assistants using `eidolarium_mcp.py`; other REST clients on this computer are not held back.

It cannot open windows, present fullscreen, Learn, or open Settings, for the same reason a remote controller cannot. [`agent-catalog.json`](agent-catalog.json) lists every action, control, built-in scene and setting with its range and OSC address, for assistants and scripts that want them in one file. If the studio is on another port, set `EIDOLARIUM_URL`, for example `EIDOLARIUM_URL=http://127.0.0.1:4870/`. The Docker image is web-only and has no REST API, so run the launcher on the workstation.

## Lights (DMX)

Eidolarium sends colour taken from the program picture to DMX lights through an Art-Net or sACN (E1.31) node, to lights and LED controllers that receive either protocol directly, or over DDP to WLED and other pixel controllers.

1. In **Light fixtures**, choose **Add light**, **Add LED strip** or **Add moving head**.
2. Set the type, universe and start address to match the fixture's DMX mode. Types are RGB, RGBW (white is taken from the colour), Dimmer + RGB, RGB + dimmer, dimmer only, and LED strips of up to 1,020 RGB pixels. A strip longer than its universe has room for runs on into the next universes, 170 pixels to a universe, the way pixel controllers number them; the card lists where each part lands. Change **Colour order** for strips wired GRB and similar.
3. Click the picture to place the selected light; its square is the area it averages. For a strip, click to set one end and Shift-click to set the other. **Sample size** sets the square.
4. **Identify** lights one fixture white for two seconds.
5. In **Lights (DMX)** choose the protocol and address, then turn on **Send to lights**. A blank address broadcasts Art-Net on the local network or uses the standard sACN multicast group.

**Lights master level** scales every fixture except dimmer channels on Dimmer + RGB fixtures, which carry the master instead. **Colour smoothing** slows fast changes. Lights follow blackout, fades, the master look and the flash limiter, because they sample the finished picture. Overlapping addresses are listed under the fixtures. Art-Net universes are sent as entered (nodes often start at 0); sACN universes start at 1.

### More about LED strips

- **Layout** lays a strip as a straight line, a curve, a ring or a grid. Click the picture for the start (or a ring's centre), Shift-click for the far end, and Alt-click for the bend of a curve. *Snake wiring* turns every second row of a grid around. Set **Pixels per row** for a grid.
- **Pixels** can be worked out from the tape's length and LEDs per metre.
- **RGBW pixels** take four channels, 128 to a universe. DDP sends RGB only, so use Art-Net, sACN or USB for them.
- **Supply limit** turns a strip down when it would draw more current than its supply gives, counting 20 mA for each full colour of a pixel. It is an estimate, not a fuse: keep a real one in the wiring.
- **Brightness curve** makes dim colours on LEDs look like the picture. Around 2.2 suits most strips; 1 leaves them as they are.
- **Identify** can show white, red, green and blue in turn (to find the colour order), or one pixel at a time (to check the wiring).

*Settings › Lights* also has **Smoother dim colours** (dithering over time), **Keep controllers in step** (ArtSync or sACN synchronization for walls over several universes) and the **sACN priority**.

### Patterns

**Patterns** run chases, waves, sparkles, fire, a level meter and more over the colours from the picture, in time with the tempo. Choose which lights they run on (all, strips, single lights or a **Group** you typed on the fixtures), how they spread, and how they mix with the picture. Across the lights, a curve, ring or grid is lit by where its pixels lie on the picture. **On** latches a pattern and **Hold** runs it while you press. With the flash limiter on, strobe and breathe patterns slow down by whole beats to stay within the allowed flashes per second.

### Light sequence files

**Light sequences** plays finished light shows made in a sequencing program such as xLights, saved as `.fseq` (versions 1 and 2, packed or not). Press **Load light sequences**, then **Play**. The levels go out with the protocol, address and master level of *Settings › Lights*, also when no light has been added.

- **First universe** is where the file's first channel goes, and **Channels in each universe** how many follow before the next universe starts: 510 for controllers that take DDP or whole RGB pixels, 512 where the sequencing program fills every universe. Up to 128 universes are sent.
- Where the sequence and the studio's own lights share a channel, the higher level counts, so the two mix. **Instead of the studio's own colours** gives the sequence those channels alone.
- **Lights ahead of the sound** shifts the lights if they come late or early. The line below the fields names the song the file was made for: give the cue that song as its sound.
- To start one with a cue, give the cue the message `sequence Jingle bells` (the name in the list), or `sequence Jingle bells 1:30` to start further on. `sequence off` stops it.

Blackout, the master dimmer and fades of the studio dim it too, but the flash limiter does not look into the file. The files stay in this browser; they are not part of a saved show.

### USB interfaces and controllers

**USB output** sends lights down a cable from Chrome or Edge, without the launcher or a network: USB DMX interfaces (Enttec Pro and DMXKing), Open DMX cables, and LED controllers that read Adalight or TPM2 (WLED, Arduino sketches). A DMX interface carries one universe; an LED controller gets all pixels from the first universe on. The panel says when the cable is too slow for the strip. *Arduino pins* sends channels 2 to 13 to the pins with the same numbers on a board with StandardFirmata: dimmed on 3, 5, 6, 9, 10 and 11, on or off on the others, for relays and single-colour LEDs behind a driver.

### Lights from files

**Import lights** reads an Open Fixture Library file (JSON) or a GDTF fixture, and asks which DMX mode it runs in; an MVR rig from a lighting or drawing program, with its fixtures, addresses and positions seen from the front; or a patch table (CSV). Colour, dimmer, pan and tilt channels are used, shutters are held open, and every other channel stays at its default. Check each value under **Custom channels** on the card. **Save patch (CSV)** writes the lights as a table you can edit and read back.

**Channel monitor** shows every channel that is sent, also while sending is off.

### Finding LEDs with a camera

For LEDs that hang any which way: fix a camera so it sees all of them, darken the room, choose the strip in the list and press **Find LEDs with a camera** under *LED positions and matrix files*. The LEDs blink their own numbers for a few seconds, and each pixel then takes its colour from where the camera saw it. LEDs the camera missed go between their neighbours. **Save pixel map** writes the pixel, universe, address and position of every LED as a table, and **Load pixel map** reads a table with the columns `x` and `y`.

**Record GIF** makes a small looping GIF of the picture for WLED's 2D matrices and other panels that play files.

### OpenRGB, Philips Hue, Nanoleaf, LIFX, Govee and WLED sound

- **OpenRGB** (*Protocol*) colours the keyboard, fans and strips of a PC. Start the SDK server in OpenRGB, and add an LED strip with as many pixels as there are LEDs: they fill the devices in OpenRGB's own order.
- **Philips Hue**: enter the bridge's address in *Send to address*, press the round button on the bridge, then **Pair with the Hue Bridge**. Each light, or each pixel of a strip, colours one bulb. The bridge passes on about ten colours a second for all bulbs together, so use them for slow colours. For anything faster, use an entertainment area.
- **Philips Hue entertainment area (fast)** streams to up to 20 lights at once, 50 times a second. Make the area in the Hue app first. Then enter the bridge's address, pair as above, press **Find areas** and choose it. **Place its lights** adds one light for each lamp, placed on the picture where the Hue app says it stands in the room. The first pixel colours the area's first lamp, and so on. While it streams, the Hue app cannot control those lights; two seconds after sending stops, it can again. If you paired before this was added, pair once more. This was tested against a stand-in, not a real bridge.
- **Nanoleaf panels**: hold the panels' power button for 5 to 7 seconds until its light flashes, then press **Pair with the panels**. With more than one set, enter the address of each in *Send to address* and pair them one at a time, then empty the address to use them all. Every panel shows one colour, up to ten times a second. The effect that was playing comes back two seconds after sending stops.
- **LIFX lights** need no pairing. Bulbs take one colour, strips one for each zone, and tiles, candles and ceiling lights one for each of their pixels, 20 times a second. Older strips without the newer zone messages follow four times a second.
- **Govee lights** answer only after **LAN Control** is switched on for them in the Govee Home app, and only some models have it. Each lamp shows one colour. For strips and bars with segments, set *Pieces in each Govee lamp*: the colours then go out the way Govee's own desktop app sends them, which not every model accepts.
- For all three, leave *Send to address* empty to use every lamp on the network, or enter one lamp's address. **Find lamps** lists them, and **Place them on the picture** adds a light or strip for each in the right order. Nanoleaf panels and LIFX tiles are laid out the way they hang. A lamp that stops answering is left out for ten seconds and does not hold up the others. These were tested against stand-ins, not real lamps.
- **Send the music to WLED** lets controllers with WLED's audio reactive module follow the sound heard here. In WLED, set *Sync* to *Receive* on port 11988.

### WLED and other DDP controllers

Choose **DDP (WLED, xLights, ESPixelStick)** as the protocol and type the controller's IP address in **Send to address** (DDP has no broadcast). Eidolarium sends straight to port 4048, the controller's own pixel order, with no Art-Net node and no universe setup on the controller: universe 0 is LEDs 1 to 170, universe 1 is LEDs 171 to 340, and so on. Add one LED strip per WLED segment, starting at the universe and address of its first LED (LED n is universe ⌊(n−1)/170⌋, address 3 × ((n−1) mod 170) + 1), or one long strip for the whole run. In WLED nothing needs turning on: it shows DDP frames as soon as they arrive and returns to its own effects a few seconds after they stop. Each frame is shown at once on its last packet, so long runs do not tear.

### Moving heads

**Add moving head** adds a fixture in the common pan, tilt, dimmer, red, green, blue layout (6 channels), or choose the 16-bit type for pan, fine pan, tilt, fine tilt, dimmer, red, green, blue (8 channels). Check the head's manual for a DMX mode with that channel order. The colour comes from its square on the picture, like any light, and **Movement** decides where it points:

- **Point at its square on the picture**: across the picture is pan, down the picture is tilt. Click the picture to move it.
- **Follow the brightest part of the picture**: the head chases the brightest spot of the program, so a moving highlight sweeps the room.
- **Figure of eight**, **Circle**, **Side to side** and **Up and down**: a steady movement in time with the tempo. **Beats per round** sets how long it takes (4 is one bar) and **Movement size** how much of the pan and tilt limits it uses.

**Spread the heads** makes the heads of one group that do the same movement follow each other, from left to right on the picture, in place of all moving as one. **Starts later by** is what it sets on each head, as part of a round, and you can change it by hand: 50 % puts two heads opposite each other.

**Pan from / to** and **Tilt from / to** limit the movement to part of the head's range (25–75 % pan and 20–60 % tilt to start), so it never points into the audience's eyes or at the ceiling; set them while the head is identified. Heads glide between positions even with colour smoothing off, and the dimmer channel carries the master level.

Lights are sent on the studio's frame clock, so they keep updating while the
studio window is hidden behind a full-screen output (with Settings › Keep
rendering when hidden on). sACN has no universe 0: lights on universe 0 are not
sent over sACN, and the panel says so.

With Wi-Fi and a wired lighting network on the same computer, set **Network
adapter** to this computer's address on the lighting network (the Light
fixtures panel lists the addresses; click one). Art-Net then broadcasts on that
network (2.255.255.255 or 10.255.255.255 for the usual Art-Net ranges, the /24
broadcast otherwise), and sACN multicast goes out of that adapter.

## Projectors

Most network projectors support PJ-Link class 1 on port 4352. **Add projector**, enter its IP address and its password if one is set, then use **On**, **Standby**, **Close shutter**, **Open shutter**, **Status**, **Errors** and **Lamp hours**. **Switch input** takes the input's code in the chosen protocol, for example 31 for HDMI 1 over PJ-Link on many models. **Check all** asks every projector for its power, faults and lamp hours and shows them as badges; **Check every 30 seconds** keeps doing it and tells you about a new fault or a projector that stops answering. The **All projectors** buttons act on every projector in the list. Passwords are stored in this browser and included in exported rig files.

Choose the maker's own protocol when a model has no PJ-Link, or to set the **Light level**:

| Protocol | Port | Light level | Password |
|---|---|---|---|
| Epson (ESC/VP.net) | 3629 | yes | the network control password |
| Panasonic | 1024 | no | `name:password`; the name `admin1` may be left out |
| Sony (ADCP) | 53595 | yes, on models with a custom light level | the ADCP password, `Projector` from the factory on many models |
| NEC and Sharp | 7142 | no | none |
| Christie | 3002 | yes | none |
| Barco (Pulse) | 9090 | yes, laser models | the pin code |

These follow the makers' published command lists and have been tested against stand-ins, not real projectors. Codes and features differ from model to model.

A cue controls projectors with the send `projector Main: close shutter`: the projector's name (or `all`), a colon, and `on`, `standby`, `close shutter`, `open shutter`, `input 31` or `light 60`.

## Other devices

*Settings › Other devices* controls video switchers, recorders and media servers, and anything else that takes text. Choose the kind of device, enter its address, and give each command a name. A cue sends one with `device Switcher: Cut`, or with the command itself, such as `device Switcher: program 2`.

| Kind | Commands |
| --- | --- |
| ATEM switcher | `program 2`, `preview Camera 3` (number or name of the input), `cut`, `auto`, `black` (fade to black), `rate 25` (length of the mix in frames), `key 1 on`, `dsk 1 on`, `dsk 1 auto`, `aux 1 3`, `still 4`, `still 4 player 2`, `macro 5`, `macro stop`, `record start`, `stream start`. `me 2` at the end is for the second mix effect. |
| vMix | `program 2`, `preview 3`, `cut`, `fade 1000` (milliseconds), `black`, `overlay 1 4`, `overlay 1 off`, `play 5`, `pause 5`, `restart 5`, `text 3 / Headline: Hello`, `record start`, `stream start`, or any function of vMix, such as `SetVolumeFade Input=2&Value=50,2000` |
| HyperDeck recorder | `play`, `loop`, `stop`, `record`, `record My show`, `next`, `back`, `first`, `last`, `clip 3`, `slot 2`, `speed 50`, `preview on`. Turn on **REM** on the recorder. |
| CasparCG server | Its own commands (AMCP), such as `PLAY 1-10 "INTRO" MIX 25` or `CG 1-20 ADD 1 "TITLE" 1` |

The answer of the device shows under the commands, and a cue says when something went wrong. The connection to an ATEM stays open for five minutes, so later commands arrive without delay. This follows the published protocols and was tested with stand-ins, not with the real devices.

**Text over TCP** and **Text over UDP** send typed commands to anything else with a text protocol, such as screens and relays. Give each command a name and the text from the device's manual. `\r` and `\n` write the line endings, `\x02` any other byte. A cue sends one with `device Switcher: Input 2`, or sends text directly with `device Switcher: IN2\r`. Only devices saved on this computer are reached, so a show from somebody else cannot send to other addresses this way.

## OBS Studio

In OBS (28 or newer) open *Tools › WebSocket Server Settings*, turn on **Enable WebSocket server** and press **Show Connect Info**. Enter that address, port and password under *Settings › OBS Studio*. The panel below it then lists the OBS scenes and has buttons for its recording and stream.

A cue tells OBS what to do with one of these under *Send on take*:

| Send | What OBS does |
| --- | --- |
| `obs scene Main camera` | Switches to that scene. `obs preview …` loads it in Studio Mode and `obs transition` takes it. |
| `obs record start` | Records. Also `stop`, `pause`, `resume` and `split`. |
| `obs stream start` | Streams. Also `stop`. |
| `obs replay save` | Saves its replay buffer. Also `start` and `stop`. |
| `obs camera start` | Starts its virtual camera. Also `stop`. |
| `obs show Logo`, `obs hide Logo` | Shows or hides a source in the scene that is on. |
| `obs mute Mic`, `obs unmute Mic` | Mutes an audio input. |
| `obs volume 60 Music` | Sets an input's fader, from 0 to 100. |
| `obs request SetCurrentSceneTransition {"transitionName":"Fade"}` | Any other request from the [OBS protocol](https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md). |

The other way round, set **When OBS changes scene** to *Take the cue with the same name*. An OBS scene called `Cue 3` takes the third cue.

The browser connects to OBS itself, without the launcher. A studio opened over HTTPS can only reach OBS on the same computer. A studio opened over plain HTTP from another computer cannot sign in with a password.

## Tempo sync and video sharing

Ableton Link, Pioneer Pro DJ Link, NDI input, and NDI, Spout and Syphon output also run through the launcher. Setup is in [Tempo sync, video sharing and camera effects](integrations.md). Denon DJ players are followed over StagelinQ.

## Verification

`node --test tests/bridge.test.mjs` starts the launcher and checks the same-origin rules, OSC input, REST commands, the remote PIN and lockout path, Art-Net packets and a password-protected PJ-Link exchange. `node tests/connections-smoke.cjs` (with the launcher running) drives the phone remote in a second browser page, receives Art-Net from a configured fixture and reads a projector's status. Real lighting nodes, projectors, phone browsers and network firewalls need a check at the venue.
