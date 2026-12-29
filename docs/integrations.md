# Tempo sync, video sharing and camera effects

These features connect Eidolarium to other music and video software, and let a camera see the performer. Tempo sync and video sharing go through the launcher, so start the studio with `python launch.py` (or the launch shortcut). Camera effects and body control run in the browser and work without the launcher.

Nothing here needs an internet connection during a show.

## Tempo from DJ software and other music apps

Open **Settings → Tempo and autopilot → Tempo source**:

| Source | Follows | Needs |
| --- | --- | --- |
| Tap or typed tempo | The Tap button, the T key or the BPM field | Nothing |
| MIDI clock | A drum machine, DAW, Traktor or any app that sends MIDI clock | The MIDI input chosen under MIDI controls |
| Ableton Link | rekordbox, Serato DJ Pro, Traktor, djay, VirtualDJ, Engine DJ, Mixxx (2.4 and later), Ableton Live, Bitwig, Reason and many phone apps on the same network | Nothing to follow; LinkPython or Carabiner to send tempo (below) |
| Pioneer Pro DJ Link | CDJ and XDJ players, DJM mixers with Link, and rekordbox in Performance mode with Pro DJ Link | The same network as the players |
| Denon StagelinQ | Denon DJ and Numark players and mixers with Engine DJ | The same network as the players |
| OS2L | VirtualDJ and other DJ software that sends its beats and buttons to light software | Nothing |
| TCNet | ProDJ Link Bridge and show control software | The same network |

While a source other than tap is chosen, the beat light, autopilot, beat-synced LFOs and strobe, quantised cues and the `eidolariumBeat` values in scenes follow it. **Connection status** at the top of the Connections part of Settings shows what is being followed.

### Ableton Link

Turn Link on in your DJ or music app first. With the launcher running, Eidolarium follows the session with nothing else installed: its built-in follower listens to the Link announcements on the network and reads the session clock from one of the apps. **Connection status** shows *(built-in)*. The built-in follower only listens, so it cannot change the tempo and other apps do not count it as a peer.

To also send tempo changes to Link, give Eidolarium a way to join the session, either one of these:

- **LinkPython** (recommended): in a terminal run `py -3 -m pip install LinkPython-extern` on Windows or `python3 -m pip install LinkPython-extern` on macOS and Linux, then restart Eidolarium.
- **Carabiner**: download Carabiner from Deep Symmetry (github.com/Deep-Symmetry/carabiner/releases), start it, and leave it running. Eidolarium talks to it on port 17000.

Eidolarium follows the Link tempo and bar position (4 beats to the bar). With **Send my tempo changes to Link** on and LinkPython or Carabiner set up, tapping or typing a tempo changes it for every app in the session.

### Pioneer Pro DJ Link

Connect this computer to the same network switch or router as the players. Eidolarium listens for the beat each playing deck sends (UDP port 50001). Choose **Follow player** to lock onto one deck, or leave it on *Whichever player is playing*: Eidolarium stays with the first deck it hears until that deck stops, then moves to the next one that plays.

Pro DJ Link sends tempo and the beat within the bar, including pitch changes. If rekordbox's own lighting or another app on this computer already uses port 50001, the status line says so.

**Which deck it follows.** With *Follow player* on automatic, Eidolarium follows the deck marked as tempo master when the players' status messages reach this computer (port 50002). Players send those only to devices they know about, and Eidolarium only listens unless you ask it for track titles, so on many setups they do not arrive. Then it follows the deck that started first and stays with it while it plays. During a blend, choose the deck under *Follow player* if it matters.

**Track titles.** Switch on **Ask Pioneer players for track titles** and the title, artist and album of the followed deck appear in **Now playing**, on the Live stage. There a track can show its title on the picture, take the cue named after it, or start whatever you set for it. To get titles, Eidolarium has to join the players as one more device: it takes a free player number from 4 down to 1 and gives it up when a real player turns up with it. Players answer questions about tracks only to those four numbers, so this needs at most three players. It never plays, stops or loads anything. It uses UDP ports 50000 and 50002, so close rekordbox on this computer first. Titles come from the USB sticks, SD cards and linked rekordbox computers that the players use. This follows Deep Symmetry's published description of the protocol and was tested with a stand-in player, not a real one.

### Denon StagelinQ

Connect this computer to the same network as the Denon DJ or Numark players and mixers that run Engine DJ, and choose **Denon StagelinQ** as the tempo source. On automatic it follows the deck marked as tempo master, else a deck that plays. Decks count through all players, so on two SC6000s the second player starts at number 3. It reads beat positions, not only beats, and never changes anything on a player. Titles and artists go to **Now playing** by themselves. Other StagelinQ software on this computer (SoundSwitch, Resolume) may already hold port 51337; the status line says so. This follows the published work of the go-stagelinq and StageLinq projects and was tested with a stand-in player, not a real one.

### OS2L, for VirtualDJ and other DJ software

Choose **OS2L** as the tempo source, then open the DJ program. Programs that look for OS2L software on the network find Eidolarium by themselves. If yours does not, give it this computer's address and port 9996; in VirtualDJ that is the option *os2lDirectIp*, for example `192.168.1.20:9996`. **Connection status** shows how many programs are connected.

- **Beats** set the tempo and the place in the bar.
- **Buttons** work by their name. A button named after a cue takes that cue, one named after an overlay shows it while the button is on, and one named after an action (*Blackout*, say) runs it. `scene Name`, `clip 1/3`, `column 2`, `song 4`, `mood Calm` and `text Hello for 5 s` work too. In VirtualDJ: `os2l_button "Drop"`.
- **Faders** move the macros: command 1 is macro 1. In VirtualDJ: `os2l_cmd 1 50%`.
- VirtualDJ also sends the title and artist of the master deck, which go to **Now playing**.

Only one program on a computer can use port 9996; the status line says so when another light program has it. Anybody on your network can connect to it while OS2L is chosen. This was tested with a stand-in program, not with VirtualDJ.

### TCNet

TCNet is spoken by ProDJ Link Bridge and by show control software that reads Pioneer players. Choose **TCNet** as the tempo source, with that program running on the same network. On automatic Eidolarium follows the layer marked as sync master, else one that plays. **Follow player** 1 to 4 are layers 1 to 4, and 5 to 8 are layers A, B, M and C. Titles go to **Now playing**.

**Timecode from TCNet** passes the timecode of the followed layer, or the place in its track, to the show clock, so cues with a clock start follow it (see [Follow an external clock](midi.md#drive-the-cue-list-with-a-show-clock)). It uses UDP ports 60000 and 60001. Eidolarium only listens and asks; it never changes anything on a player. This was tested with a stand-in program, not a real one.

### Sending MIDI clock

Switch on **Send MIDI clock** and drum machines, synths, effect units and light controllers run at the tempo of the studio, whatever sets it: a tap, the detected music, Link or a player. By default it goes to every MIDI output; under **Send the clock to** type part of a name to choose. *Start* goes out on the first beat of a bar when the show plays, and *Stop* when it pauses. If a device answers late, let the clock run early by a few milliseconds.

Do not send the clock back to the device it comes from.

### Tempo over OSC

For anything else, such as beat-link-trigger, Mixxx controller scripts, a DAW or a lighting desk, send OSC to the port set under **Listen for OSC**:

- `/eidolarium/bpm 128` sets the tempo.
- `/eidolarium/beat` marks a downbeat now. `/eidolarium/beat 3` marks beat 3 of the bar.
- `/eidolarium/tap` taps the tempo.

## Sharing the picture with other video software

Open **Settings → Video sharing (NDI, OMT, Spout, Syphon)** and turn on the outputs you need. Each one shows up in other apps under the **Source name** (default *Eidolarium*).

| Output | Works with | Install once |
| --- | --- | --- |
| NDI | OBS (with the NDI plugin), vMix, Resolume, TouchDesigner, MadMapper, Wirecast, NDI Studio Monitor, on this computer or another one on the network | NDI Tools from ndi.video/tools (includes the NDI runtime) |
| OMT (Open Media Transport) | vMix, OBS (with the OMT plugin) and other OMT programs, on this computer or another one on the network | `py -3 -m pip install cyomtlib` (`python3 -m pip install cyomtlib` on macOS and Linux). Linux also needs `avahi-daemon` running to find sources |
| Spout (Windows) | Resolume, TouchDesigner, MadMapper, OBS (with the Spout2 plugin), Notch | `py -3 -m pip install SpoutGL glfw` |
| Virtual camera | Zoom, Teams, Meet, Discord, OBS and any browser page that asks for a camera | `py -3 -m pip install pyvirtualcam`, plus OBS Studio (Windows and macOS: its virtual camera must have been started once) or the `v4l2loopback` module (Linux) |
| Syphon (macOS) | Resolume, MadMapper, VDMX, Millumin, OBS (Syphon Client source) | `python3 -m pip install syphon-python` |
| Over the desktop (Windows) | Nothing else: the show lies over every window of a screen, black is see-through and clicks go through it. For streams (capture the screen), parties and shop windows. Games in exclusive full screen hide it; choose borderless there | Nothing |

Restart Eidolarium after installing. If a library is missing, **Connection status** says exactly what to install, and the other outputs keep working.

The picture is the program after master effects, the dimmer and the flash limiter, the same as the projector windows. **Picture size** and **Frames per second** set how much the computer does; 1280 × 720 at 30 frames a second suits most laptops. Every frame is copied from the browser to the launcher, so on a slower computer choose 960 × 540 or 640 × 360.

### Tally

When the program goes out over NDI or OMT, the connection status says whether the switcher at the other end has it on air or in preview. **Send tally to** does the reverse: it tells a multiviewer, a tally light or Tally Arbiter whether the studio is live, with the cue's name (TSL UMD 3.1 over UDP). An NDI or OMT camera used as live video gets its red light while the studio is not in blackout.

## Bringing NDI video in

With NDI Tools installed, the launcher can receive any NDI source on the network: a camera, OBS, a second computer running Resolume or TouchDesigner, or NDI Screen Capture.

1. In the **Workshop**, add a media layer and choose **Camera** as its source.
2. In the live video picker, choose **NDI: [source name]**. Sources appear a few seconds after they start on the network; reopen the layer to refresh the list.
3. Press **Start NDI input**. The picture behaves like a camera: fit, mirror, opacity and the person effects below all apply, and every camera layer in the show shares it.

**Stop camera** ends it, and the launcher lets go of the source a few seconds later. Frames travel from the launcher to the browser uncompressed, so a 1080p source costs much more than a 720p one; for a background layer, sending a smaller picture from the other app keeps things smooth. This needs the launcher with its bridge (`launch.py` or the desktop app). The Docker image runs without the bridge, so it has no NDI input.

## Bringing OMT video in

OMT (Open Media Transport) is an open way to send video over a network, made for the same jobs as NDI. With its library installed (see the table above), the live video picker also lists **OMT: [source name]**; choose one and press **Start OMT input**. Everything said about NDI video above applies.

- Its library is also found in a folder named `omt` in Eidolarium's data folder (`libomt` and `libvmx` side by side, from the makers' downloads), or where the environment variable `EIDOLARIUM_OMT_LIBRARY` points.
- `launch.py --omt-discovery 10.0.0.5:6399` uses an OMT discovery server, for networks where sources can't find each other.
- While nobody receives the program over OMT, nothing is encoded, so leaving it on costs little.

## Bringing network cameras and streams in

A security camera, a camera with its own network plug, an encoder, or a stream on the internet can be live video too. Eidolarium opens RTSP, SRT, RTMP, HLS (`.m3u8`), motion JPEG and MPEG-TS over UDP. This needs ffmpeg on the computer that runs the launcher (Windows: `winget install ffmpeg`).

1. In *Settings › Network cameras and streams*, press **Add a camera or stream**. Type a name and the address, such as `rtsp://name:password@192.168.1.20/stream1`. The path is in the camera's manual.
2. Press **Test** to see the picture.
3. In the **Workshop**, add a media layer, choose **Camera** as its source, pick **Network: [name]** in the live video picker, and press **Start network video**.

For SRT, `srt://192.168.1.30:9000` calls an encoder that waits, and `srt://:9000?mode=listener` waits for one that calls.

- Pictures wider than 1920 are made smaller, and the sound of the stream is left out.
- A camera is about a quarter of a second to a few seconds behind, which depends on the camera and the kind of stream. HLS is the slowest.
- When a stream breaks off, Eidolarium opens it again by itself. **If it drops, switch to** names what to show meanwhile.
- Addresses stay on this computer, because they often hold a password. A show doesn't contain them, and a guest or second studio has to enter its own.

## Bringing Spout and Syphon video in

The launcher can also receive video that another app on the same computer shares through Spout (Windows) or Syphon (macOS), such as Resolume, TouchDesigner, MadMapper or OBS. It uses the same modules as the outputs above, so install them once and restart Eidolarium.

1. In the **Workshop**, add a media layer and choose **Camera** as its source.
2. In the live video picker, choose **Spout: [sender name]** or **Syphon: [app - server name]**. Reopen the layer to refresh the list.
3. Press **Start Spout input** or **Start Syphon input**. The picture behaves like a camera, just like NDI input.

Frames travel to the browser uncompressed, so a smaller sender picture keeps things smooth. If nothing arrives, the picker says why: a missing module, or a sender that has stopped. The Docker image has no launcher bridge, so it has no Spout or Syphon input.

## Depth sensors

A depth sensor measures how far away everything is, so it sees people in the dark and through a projected picture. The launcher reads these, each with its maker's own software installed:

| Sensor | Install |
| --- | --- |
| Intel RealSense | `pip install pyrealsense2` |
| Stereolabs ZED | The ZED SDK and its Python API |
| Kinect for Xbox One, Kinect for Windows v2 (Windows) | Kinect for Windows SDK 2.0 |
| Kinect 360, Orbbec Astra, PrimeSense, Structure | OpenNI 2 and the sensor's driver |

1. Open **Settings › Depth sensors**. It lists the sensors it finds and says what software is missing. **Show its picture** opens a preview.
2. Set **From** and **To** to the part of the room that matters. Near is bright and far is dark; **White shapes** makes everything in that range plain white, which suits masks and silhouettes.
3. With nobody in view, press **Learn the empty room**. From then on only what stands in front of it shows. Learn it again after the sensor is moved.
4. Add a media layer with **Camera** as its source and choose **Depth: [sensor]** in the live video picker. It works like any camera, so blend modes and camera zones apply to it.

The sensors were tested with stand-in software only, not with real ones. The Docker image has no launcher bridge, so it has no depth sensors.

## Bringing NDI and OMT audio in

Start Eidolarium with the launcher and choose a network source under **Stage → Audio input → NDI and OMT audio**. Open the menu again to refresh discovery. The source drives the audio meter, reactive visuals, beat analysis and audio-following LFOs. Eidolarium uses mono or the first stereo pair and can include it when recording the show with sound. The input is silent at the speakers. Choose another audio input or **Silent** to stop receiving.

The launcher receives one NDI and one OMT audio source at a time, independently of any video source. This uses the same software as video input. The web-only Docker image has no launcher bridge.

## Hearing tracks from Ableton Live over Link

Ableton Live 12.4 and later, and other apps with Link Audio, can share tracks as sound over the network. No virtual cable is needed, and it works from another computer.

1. In Live, switch on Link and its audio sharing, and choose which tracks to share.
2. Start Eidolarium with the launcher and open **Stage → Audio input**. The shared tracks turn up under **Link audio** within a second or two. Close the menu and open it again if it was quicker than that.
3. Choose one. The visuals, the beat analysis and recordings with sound then use only that track, so the drums can drive the picture while the audience hears the whole mix.

The menu and a chosen track make Eidolarium join the Link session, so other apps count one more peer. It never changes the tempo, and it leaves again soon after the last use. When the set stops, the input stays on in silence and carries on with the next note. Sound arrives as 16-bit stereo or mono. This was tested against Ableton's published Link library, not against Live itself. In Docker it needs the bridge and the host's network.

## Capturing tab and computer audio

For a single Chrome tab, open **Stage → Audio input → Tab or system audio**, choose the tab, and enable the audio checkbox in the share picker. Browser controls can stop the share. Firefox may return a picture without an audio track.

In either browser on Windows, install **PyAudioWPatch** using the Python that starts Eidolarium (`python -m pip install PyAudioWPatch`). Open the local launcher and choose **Computer audio (Windows launcher)**. This follows the default Windows playback device selected when capture starts. To switch devices, change the default in Windows and reselect Computer audio. You can play Audiotheca Studio or DJ through that device to use its audible output. The loopback includes other apps playing to the same device. A dedicated Audiotheca master feed requires output routing or an app integration.

## Audiotheca master feed

Use builds containing the Eidolarium send and receive controls. In Audiotheca Studio or DJ, open **Send master to Eidolarium** and generate an offer. In Eidolarium, open **Stage → Pair Audiotheca master**, paste the offer and create the answer. Paste the answer back into Audiotheca, then press **Connect**. A successful connection selects **Audiotheca master** in Eidolarium's audio input menu. Use **Stop send** or **Disconnect** to end the connection.

This same-computer workflow sends the DJ post-fader output or Studio master bus over an audio-only WebRTC connection. Monitor and headphone cue are separate. The Studio send represents its stereo master bus, so a bus patched directly to a surround speaker may require a separate stereo mix in Studio. Eidolarium analyzes the feed and can record it with the program. The receiver stays silent at the speakers.

## Camera person effects

In the **Workshop**, add a media layer, choose **Camera** (or a **Video** clip) as its source and pick an **Effect** under **Person effects**:

- **Cut out the person** hides the background so the visuals show behind the performer.
- **Solid silhouette** fills the person with the fill colour.
- **Glow** draws a soft halo in the outline colour around the person.
- **Outline only** draws just the edge, in the outline colour and width.
- **Trails** leaves fading copies of the person as they move.

**Edge softness** feathers the cut. Mirror, size, angle, opacity and the other layer settings still apply. Person detection runs on this computer with Google's MediaPipe, bundled in `vendor/mediapipe/`. The first use takes a second or two to load; until then the layer stays empty rather than showing the room behind the performer.

Works best with one or two people, lit from the front, against a background that is not the same colour as their clothes.

## Camera depth effects

The same camera and video layers have **Depth effects**. They estimate how near each part of the picture is, so they work on anything in the frame, not only people:

- **Keep what is near** hides everything beyond the **Depth cut**: a performer, a hand or a prop in front of the camera stays, the room behind disappears.
- **Keep what is far** is the opposite, and leaves a hole where the near things are.
- **Fog** fades the far part into the fill colour.
- **Depth picture** replaces the image with its depth, from the fill colour (far) to the outline colour (near).

**Depth cut** sets where near ends and far begins, and it can be animated or bound to a macro like other layer settings. **Edge softness** widens the blend at the cut and steadies the map from frame to frame. Depth works together with the person effects: the person effect applies first.

Depth runs on this computer with Depth Anything V2 Small (Apache-2.0) and ONNX Runtime Web, on the graphics card through WebGPU when the browser has it and on the processor otherwise. Release builds (the portable zip and the Docker image) include both, about 130 MB. A Git checkout doesn't: run `python3 tools/fetch-depth.py` once to download them into `vendor/`. Depth is relative within each frame, so it suits a performer in front of a room better than a flat wall. With WebGPU a recent graphics card makes 15 to 20 depth maps a second; on the processor alone it manages one or two, so the effect lags behind movement.

## Camera face effects

Camera and video layers also have **Face effects**, which find faces and follow them:

- **Blur faces** and **Pixelate faces** hide who is in the picture, for audience cameras or streams.
- **Cover faces** fills each face with the fill colour.
- **Ring each face** draws an ellipse in the outline colour and width around it.
- **Light only the faces** darkens everything else, like a follow spot.

**Size around the face** grows or shrinks the area, and **Edge softness** under Person effects sets how smoothly the effect glides after a moving face. Up to eight faces are followed at once; a face that leaves the picture lets go after a second. The detector is MediaPipe's BlazeFace short-range model (Apache-2.0, about 230 KB), bundled with Eidolarium and run on this computer like the person effects. It works best on faces within two or three metres of the camera. Face effects apply after the person and depth effects.

## Body control

**Settings → Camera effects and body control** lets the performer play the show with their body:

1. Turn on **Body control** and press **Enable camera** in **Body tracking** (the browser asks once).
2. Choose what each movement moves: left hand height, right hand height, hands apart, left–right position and movement energy can each drive a macro or a live control such as intensity, hue, speed, dimmer or the crossfader.
3. Optionally choose an action for **Both hands up for half a second**, such as next cue or strobe. It fires once, then waits until the hands come down.

**How you move** counts as well as where you are. Six more measures look at about the last second of movement, and each can drive a macro or a live control:

| Movement | High when |
| --- | --- |
| Smooth | The limbs flow. Jerky, shaking movement is low |
| Sudden | A burst of speed follows calmer movement. It falls back within a second |
| Open | Arms and feet are stretched out. A folded body is low |
| Heavy | The strong part of the movement goes down, as in stamping, or the dancer stays low |
| Direct | Hands and feet go straight to a place. Wandering and circling are low |
| Even | Both sides of the body do the same |

**A sudden move**, **A jump** and **Standing still for three seconds** can each start an action. A jump and part of Open and Heavy need the feet in the picture. One person is followed at a time.

The meters in **Body tracking** move as you do, which makes it easy to set up. **Smoothing** steadies the values; **Mirror** should stay on when the camera faces the performer. Shoulders and hands need to be in the picture.

## AI video round trip

Eidolarium does not run image-generation models itself, but it can feed one and show what comes back. The usual setup is a second app on the same computer, or a GPU computer on the network, running a real-time diffusion pipeline such as StreamDiffusion inside TouchDesigner, or ComfyUI with NDI or Spout nodes.

1. **Send the program out.** Turn on the NDI or Spout output above. Real-time diffusion models work on small pictures, so set **Picture size** to 640 × 360 or 960 × 540; a bigger picture only costs time.
2. **Run the model.** In the other app, take the *Eidolarium* source as the input image (image-to-image), write the prompt, and share the result back as its own NDI or Spout source. A strength around half keeps the shapes and motion of the visuals and repaints their surface.
3. **Bring the result back.** In the Workshop, add a media layer with **Camera** as its source and pick the returning source from the live video picker. Put it on top with a blend mode or opacity below 100% so the original visuals still carry the beat, or give it its own scene.
4. **Drive it from the music.** With **Send OSC feedback to** pointed at the other app, it receives `/eidolarium/audio/level`, `/eidolarium/audio/bass`, `/eidolarium/audio/mid`, `/eidolarium/audio/treble`, `/eidolarium/audio/hit`, `/eidolarium/beat`, the scene name and the macros (see [control-bridge.md](control-bridge.md)). Map them to denoise strength, the prompt mix or a seed change on each bar, so the AI layer moves with the same music.
5. **Keep the loop out of itself.** Do not send a program that already contains the AI layer back into the model, or the picture feeds back into mush within seconds. Either keep the AI layer in a scene that the model never sees, or lower its opacity before it reaches the output.

Expect a delay of a few frames to a few hundred milliseconds, depending on the GPU and the model. Pick steady visuals for the input (slow generators, camera footage) rather than strobes, because most real-time models smooth over fast flashes. Most of these pipelines are built for NVIDIA GPUs; check the other app's own requirements.

## Not included

Sending tempo to Ableton Link without LinkPython or Carabiner, and Pioneer CDJ status data such as track titles and waveforms are not built in.
