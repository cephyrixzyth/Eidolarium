# Running Eidolarium on one computer

Eidolarium no longer needs a second computer, a receiver or even a projector window. Everything below works in the studio tab on the machine you are using.

## Present here

Press **Present here** in the page header, the present button in the monitor transport, or **P**. The program fills the screen (or the browser window, if you turn off *Use fullscreen* in Settings). Move the pointer to bring up the controls bar:

- Back / Go / Cut for the cue list
- Previous, random and next scene
- Pause, freeze, fade to black, blackout
- Slower / faster
- Keyboard shortcut help and exit

**Esc** or a double-click returns to the studio. In Settings you can choose letterbox, crop or stretch, a letterbox colour, how quickly the controls hide, and whether to show the selected **projection output** (with its corners, crop and edge blends) instead of the plain program. That last option lets one laptop drive a single mapped projector.

## Other single-machine tools

- **Floating preview** (picture-in-picture button, **I**) keeps a small always-on-top view of the program while you use other apps.
- **Mini monitor** (monitor button in the header, **M**) shows the program in a corner while you work in the library, workshop, cues or projection pages.
- **Projector windows keep moving when the studio is hidden.** If the studio window is minimised or covered (for example by a full-screen projector window on the same display), rendering switches to a background timer so outputs, recordings and network receivers keep getting frames (*Settings → Playback → Keep rendering when this window is hidden*). If a projector window ever stops receiving frames, it says so on screen.
- **Projector windows** can open straight onto a chosen display. In *Settings → Projector windows*, choose *Detect displays* (Chrome or Edge ask once for permission), pick the display and the window opens sized to cover it. Window size, click-to-fullscreen, pointer hiding and background colour are configurable too.

## Master strip

Under *Scene controls* on the Live stage:

- **Speed** changes how fast visuals evolve (cue hold times and crossfades stay in real seconds). Double-click to reset.
- **Master dimmer** darkens the program before it reaches every output and recording.
- **Tap** sets the tempo; the dot flashes on the beat. **Auto** follows the tempo of the audio input instead (tapping turns it off). **Autopilot** changes scene every N beats (next scene, random scene or next cue, with a choice of crossfade).

## Performance panel

Below the monitor on the Live stage:

- **Macros**: eight faders. Open *Assign macros* to point each one at up to four targets (scene controls, speed, dimmer, look, audio sensitivity, crossfader, strobe) with the range it sweeps. The box after each range is an optional response curve, an expression in `x` (the fader from 0 to 1) whose result is kept between 0 and 1 and then spread across the range: `x*x` eases in, `1 - x` turns the fader around for that target, `step(x, 0.5)` switches at half way, `sin(x * pi)` rises and falls back, `smooth(x)` is an S-curve. It knows `pi`, `+ - * /` and `sin`, `cos`, `abs`, `sqrt`, `floor`, `fract`, `smooth`, `min`, `max`, `pow` and `step`. Empty is a straight line. One fader can so drive its targets in different ways, for example fading the dimmer up early while the blur only arrives at the top.
- **A/B decks**: deck A is the live program; choose a scene for deck B and blend with the crossfader. Deck B has its own intensity, scale, motion and hue. *Auto* fades across over the time set in Settings, *Take B* finishes the fade and hands the running deck B to the program (no restart, no cut) and resets the fader, *A → B* copies the live scene into B. *Preview* shows deck B in a small monitor while the fader is still on A, and keeps it updating through a blackout, so the next look can be checked before anyone sees it. It renders deck B all the time, so leave it off on a slow computer.
- **Snapshots**: eight slots. Press *Store* then a slot to save macro positions, LFO switches, the crossfader and deck B; press a slot to recall it. Slots can be learned to pads.
- **Moods**: eight slots that lay a few control values over whatever is running and take them off again, without changing the cue. Press **Record**, move the controls you want (scene controls, speed, dimmer, master look, audio sensitivity, strobe rate and length), then press a slot. The slot keeps only what you moved, and the controls go back to where they were. Press a slot to lay it over the picture and again to take it off, each over its own **Fade** time. Several can be on at once; a higher number goes on top. LFOs keep moving around the mood's values. A mood stays on when the cue changes. Slots can be learned to pads and keys.
- **LFOs**: four oscillators to start with, and up to 16 with **Add an LFO**, free-running in hertz or locked to the tempo, each modulating any target. Besides sine, triangle, ramps, square and random there are a short pulse, stairs, a heartbeat, a spring, tides (three slow waves that never line up) and a candle's flicker. **More** sets where in its cycle an LFO starts, whether it runs all the time, starts again on each note you play by hand, or runs once per note, and another LFO that makes it stronger and weaker. The *Follow* shapes track the audio input instead: level, bass, mids, treble or beat hits push the target up from its set value as that part of the music gets louder, and *Depth* sets how far. In silence the target sits at its set value. Modulation never changes your saved values.
- **Presets**: each LFO and each macro (in *Assign macros*) has a *Presets* menu. Built-in LFO presets include a slow colour drift, breathing intensity, bass pump, flash on beat hits, treble shimmer, wandering motion and beat-locked zooms; built-in macros include Energy, Wash out, Fade to black, Colour wheel and Blend to deck B. Choose *Save current settings as a preset* to keep your own (named after what it does); saved presets appear in every LFO's or macro's menu, travel with the rig file, and *Remove* takes one out. A macro preset sets the name and targets but leaves the fader where it is.
- **Strobe**: latch (**X**) or hold, white / black / colour / invert, free rate or beat-synced.
- **Flash limiter** (Settings → Strobe, flash safety and crossfader, on by default): caps the strobe and softens brightness swings so the output stays at or under 3 flashes a second (adjustable down to 1). Following the WCAG / Harding method it counts three kinds of flash: the whole picture getting brighter or darker, a quarter of the picture or more flashing while the rest stays steady, and changes into or out of saturated red. While it is acting, a badge on the program monitor says which kind. It is an aid, not a guarantee.
- **Flash check**: *Check scene for flashes* on the Strobe card measures the program for 10 seconds as it is, before any softening, and reports the most flashes in any second. A scene over the limit gets a ⚠ on its library card. In the clip layers, open a clip's settings (⋯) and choose *Check for flashes* to step through the clip; risky clips get a ⚠ on their slot. Results are kept on this computer.
- **Learn** (**L**): press Learn, click any button, slider, switch or menu anywhere in the studio, including the Settings page, then move a MIDI knob, hit a pad or press a key. Mappings are listed in the panel and kept on this computer. A learned key takes priority over a built-in shortcut. A MIDI control learned here also takes priority over the older *MIDI controller* panel, and learning it in either place removes it from the other. Pads mapped to buttons and switches light up while they are on (*Settings → Keyboard shortcuts → Light controller pads*).
- **Next up**: while a cue holds, the next cue is loaded in the background and shown in the corner of the program monitor, so *Go* starts without a stall (*Settings → Playback → Load the next cue early*).

## Settings page

The **Settings** page in the sidebar holds every preference. They are saved on this computer, separately from the show, so exporting or opening a show never changes them. Sections:

| Section | What it controls |
| --- | --- |
| Present on this computer | Fullscreen or window, fit, image source, pointer, controls timeout, letterbox colour |
| Projector windows | Target display, cover display, window size, click to fullscreen, pointer, label timeout, background |
| Playback | Speed, frame-rate limit (down to 15 fps for low power), fade-to-black time, key step sizes |
| Master look | Dimmer, brightness, contrast, saturation, hue, soften, invert, monochrome, mirror (rear projection), flip (ceiling mount) |
| Audio response | Sensitivity, noise gate, bass / mid / treble weight, smoothing |
| Tempo and autopilot | BPM, tempo source (tap, MIDI clock, Ableton Link, Pro DJ Link), autopilot, interval, what it picks, crossfade |
| Strobe, flash safety and crossfader | Limiter, max flashes, flash threshold, strobe style, colour, timing, rate, length |
| Defaults | What new things start with: cue length, deck A/B Auto crossfade time, and the trigger, fit and ending of clips added to the clip layers |
| Startup | [Start window](start.md) on opening, page to open, start paused, start in blackout, graphics chip (fastest or battery saver, on laptops with two; applies after a reload) |
| Interface | Theme, menu, accent colour, message duration, frame-rate readout, mini monitor position and size, reduced motion and contrast (both can follow the computer's own setting), interface size, save status in the tab title, [help line](start.md#help-while-you-work) |
| Stills and recording | Image format and quality, recording frame rate and bit rate |
| Keyboard shortcuts | Every shortcut is rebindable; clashes are refused |
| Video sharing | NDI, Spout and Syphon output, source name, picture size and frame rate ([integrations.md](integrations.md)) |
| Camera effects and body control | Hands, position and movement driving macros and controls, plus a gesture action ([integrations.md](integrations.md)) |

A dot beside a setting means it differs from the default; click the dot to reset just that one. The count at the top says how many are changed, each section link shows its own count, and *Changed only* hides everything still at its default.

**Profiles** are named sets of settings on this computer, for example one for a club rig and one for rehearsing on a laptop. Type a name and choose *Save as profile*; pick a profile from the menu to switch to it (*Undo switch* goes back), or select one and *Delete profile*. A profile stores only the settings you changed, so later improvements to defaults still reach it.

While edits wait to be saved, the browser tab shows a dot before the show name; it shows *Saving…* while a large show is written and *Not saved* if the browser refused to store it.

Use the search box to find a setting, *Reset section* to restore one group, and *Export / Import rig file* to copy your whole setup (settings, shortcuts, macros, LFOs, saved presets, snapshots, moods and every MIDI mapping) to another computer.

**Storage and backup** at the end of the page shows whether the browser has agreed to keep Eidolarium data when the disk is nearly full (*Keep my data* asks again), how much of the roughly 5-million-character local space each record uses, and how much the clip database holds. *Export show with media* saves a `.eidolshow.zip` with the show and every video clip it uses; *Open show* reads it back on any computer. Export does the same automatically for shows that use local clips.

**Automatic backups**, just below, saves the show you are working on and your rig in a folder on this computer (`~/.eidolarium/backups`), every day at first, whenever something has changed. The launcher does the saving, so it needs the studio open from `launch.py`. While an output is open, a backup waits up to a day. *Open the show* and *Use its rig* bring one back. Video clips are left out until you turn on *Include video clips*, because each backup then holds its own copy. To keep backups on another disk, start with `--backups FOLDER` or set `EIDOLARIUM_BACKUPS`. On a server with sign-in, an administrator sets up [backups for everybody](docker-unraid.md#automatic-backups) in the same place.

If the studio closes unexpectedly during a show, reopening it within 15 minutes goes back to the same cue, time in the cue, play and blackout state (*Settings → Startup → Resume the show after a crash*).

**Copy and paste** works between items of the same kind, with one clipboard per kind kept on this computer (so it also works between tabs): on a cue's gear panel, *Copy timing* takes its length, fade, curve, transition, advance and pre-wait, and *Paste timing* or *Paste to all cues* applies it; in a clip's settings (⋯), *Copy settings* then *Paste settings* or *Paste to whole layer*; on the Projection page, *Copy warp* / *Paste warp* (corner pins and mesh) and *Copy blend & tone* / *Paste blend & tone* between outputs.

**Action log** (*Settings → Action log*) lists every button you press and control you change, one line each, and keeps the last 2,000 in this browser. *Export log* saves them as a `.jsonl` file (one JSON action per line, easy to read or compare as text). *Replay a log…* plays a file back here or on another computer with its original timing, or faster; steps whose button or control is not on the page are skipped and listed. Only your own actions are logged: MIDI, LFOs, OSC and the show itself are not, and neither is anything you type, passwords or sign-in.

**Colour labels and names.** Right-click a cue row, a clip or a clip layer's name (or press the context-menu key on it) to rename it and give it one of six colours; double-click or press Enter on a layer name does the same. The colour shows as a bar on the cue, along the bottom of the clip and beside the layer, and is saved with the show. *No label* removes it.

**Contrast and target sizes.** Field outlines meet 3:1 contrast against the panels, buttons and sliders are at least 24 px to hit, and on a touch screen (tablet, phone) they grow to 44 px. *Settings → Interface → Accent colour* warns when the chosen colour is too dark for focus rings and selections to stay visible.

**Notes** (a panel on the Live stage) holds sticky notes saved with the show. Pin a note to a scene and it shows under the program monitor whenever that scene is live; pin it to a projector output and it shows at the top of the Projection page. *Lock* makes a note read-only so it isn't changed or deleted by mistake. Cues keep their own notes in each cue's options.

**Themes.** The palette button in the top bar changes the look of the whole studio: Prism (the first one), Aurora, Tape Room, Patch Bay, Listening Room, Afterglow Arcade, Deep Space Media, Mosslight, Graphite Studio, True Black for a dark booth, or Daylight, a light one for setting up with the house lights on. Aurora has the colours Oneirodex starts with and Tape Room the ones of Audiotheca. The choice stays in this browser and never touches the picture on your outputs. *Settings → Interface → Accent colour* still sets a colour of your own on top of the theme.

**The menu.** Click a group name to fold it. The arrow on the edge of the menu (or **Ctrl+\**) shrinks it to icons, and the button at the left of the top bar (or **Ctrl+Shift+\**) hides it. On a phone the menu opens from the button at the top left.

**Simple view.** *Simple view* in the menu (or *Settings → Interface → View*) hides the Scene workshop and Preset editor, the effect looks, text, MIDI and recording panels, and the advanced settings sections, leaving play, cue and present. Nothing is turned off: hidden features keep running as set, and *Full view* brings everything back.

**Splitter and layout files.** Drag the thin bar between the program monitor and the scene controls to resize them (arrow keys work when it has focus; double-click resets). The width is part of the Live stage layout, so a saved layout keeps it. *Layout → Export* saves your own layouts as a file, and *Import…* adds layouts from such a file on another computer.

**Pop-out panels.** The window button on the cue list, clip layers, performance, effect looks, notes and text panels moves that panel into its own browser window, for a second screen. It is the same panel, so it stays live; closing the window or pressing *Bring back* returns it. Allow pop-ups for the studio's address the first time.

**Screen readers.** Taking a cue, blackout, play/pause and clip starts and stops are spoken through a polite live region, so focus never moves. The running cue row is marked as current, sliders speak their value with its unit, and a clip slot says whether it is playing or queued for the next beat.

**A/B crossfader response** (*Settings → Playback*). Pick a curve (Linear, Smooth, Fast start, Slow start, Cut at the middle), an end dead zone so a fader that stops just short of either end still lands fully on A or B, and how deck B blends over A (Fade, Add, Screen, Multiply, Difference). LFOs can also sync to dotted and triplet notes.

**Video scopes** (a Live stage panel, off until you tick *Show*): a luma waveform, a vectorscope and an RGB histogram of the program, eight times a second, with the share of crushed blacks and clipped highlights. They pause while the panel is collapsed, hidden or scrolled away.

**Audio triggers** (a Live stage panel): each trigger watches a drum (kick, snare, hat), a band (bass, mid, treble), the overall level or any hit, and when it rises through its threshold takes the next cue, launches a clip or stops all clips, then waits its hold-off before it can fire again. Triggers are saved with the show, but nothing fires until you tick *Armed*, and opening a show always leaves them disarmed.

**Auto tempo reading.** While *Auto* tempo follows the audio, the tempo row shows the detected BPM, how sure the detector is, and the half- and double-time readings. If it locks onto the wrong one, narrow *Settings → Tempo → Detected tempo at least / at most* (drum and bass at 160-180, for example). *Follow only when at least this sure* sets how confident it must be before it changes the tempo.

**Frequency weighting** (*Settings → Audio analysis*): A, C, D or ITU-R 468 weighting on the analyser, so bass, mid, treble and the spectrum follow how loud sounds seem rather than their raw energy. A tames sub rumble; C stays flatter for loud rooms.

**Test signal.** Choose *Test signal* as the audio input to check a scene's reactions without music. It loops every 24 seconds at 120 BPM: kick, then kick and snare, then hats added, a sweep from 40 Hz to 16 kHz, a full groove with a held bass note, and four seconds of silence. Bands, drum triggers, hits and the spectrum respond as they would to real audio.

**Internet radio or stream address.** Choose *Internet radio or stream address…*, paste an http or https address of an audio stream (Icecast, Shoutcast, an MP3 or OGG file) and press *Listen*. The stream plays out of this computer and drives the analysis like any input, and the address is remembered for next time. The station has to allow web players to read it (CORS); many do. If the level meter stays flat, open the stream in a browser tab and choose *Tab or system audio* instead. If the stream stops, input failover treats it like any live input.

**Hear the input.** Settings › Audio analysis › *Play the input through the speakers* lets you listen to a microphone, line in, NDI or Audiotheca input on this computer, at the level you set (off by default). Use headphones with a microphone, or it will feed back. Tab, system and computer audio are left alone, since they already play where they come from.

**Step sequencer** (a Live stage panel): up to six tracks of 1-16 steps that follow the tempo, each step a 1/16 note up to a bar. A control track moves a control (intensity, hue, dimmer, strobe rate, the crossfader and more) by its step heights, held or with *Glide* between steps, scaled by *Depth*. A trigger track takes the next cue, launches a clip or stops the clips on each lit step. Tracks are saved with the show; nothing runs until you tick *Run*, and opening a show leaves it stopped.

**MIDI mapping presets.** In the *MIDI controller* panel, *Save as* keeps the selected input's mappings under a name ("Festival APC", "Club laptop") and *Load* puts a saved set back on whichever input is selected, so you can switch rigs live without importing a rig file.

**Scene mappings.** Below the presets, *While “scene” is live* links the live scene to a saved preset. Whenever that scene is on screen (by a cue, the library or the remote), the preset's bindings take over and every other control keeps the input's own mapping; bindings that come from the scene are marked *scene*. Learn always edits the input's own mappings. Links are kept in this browser with the MIDI settings.

**Control-source priorities.** Settings › Remote control and OSC › *When two sources move the same control* picks an order for the studio, MIDI, OSC, the phone remote and REST/MCP. The source earlier in the order keeps a control (a macro, a scene control, the crossfader or a look slider) while it is moving it; a lower source's changes to that control are ignored until it has been still for *Hold a control for*. Your own hands on the studio always win. A line under the performance panel shows who holds which control and the last change that was ignored. Off (the default) means the last change wins, as before.

**Column launch.** The row of ▶ buttons above the clip grid starts one column: every layer with a clip in that slot starts it, following each clip's start setting. A clip already playing keeps playing, and layers with an empty slot are left as they are. Untick *Starts with its column* in a clip's settings to leave it out. OSC `/eidolarium/clip/column/3` and REST `{"type": "clip", "column": 2}` (counting from 0) do the same.

**Picture-in-picture.** In a clip's settings, *Size %* below 100 shrinks the clip into a box over the program and *Place* puts it in a corner, along an edge or in the centre (with a small margin). Fit applies inside the box. Use it for a camera or a logo box over the show, with a clip layer as the downstream key.

**Spatial mix.** Open *Spatial mix* under the clip grid to see each clip layer as a numbered dot on a circle. Drag a dot toward the centre to bring the layer up and out to the edge to take it away; the small inner ring is full strength. It moves the same opacity as the layer's slider, and arrow keys step it by 5%.

**Beat nudge, downbeat sync and metronome.** Beside the tempo on the Live stage, hold *−* or *+* to run the beat 5% late or early until it lines up with the music, without changing the BPM (a keyboard press nudges a twentieth of a beat). *1* makes now the first beat of the bar. *Click* plays a metronome, higher on the downbeat; pick its output (headphones, say) in the menu beside it, and in Settings › Tempo choose one channel only and its level. Under them a 16-step phrase counter (four bars) lights the current beat, and the Tap button flashes in tempo.

**Control hotkeys.** With a slider focused, *D* resets it to its default, *R* sets a random value and *L* locks or unlocks it. The same actions are in its right-click menu. Undo brings back the value before a random pick.

**Multiview** (a Live stage panel, off until you tick *Show*): small live monitors of the program, deck B and every clip layer, at 5, 10 or 15 fps of their own, so one glance shows what each source is doing. Idle sources are dimmed. It pauses while the panel is collapsed, hidden or scrolled away, and can pop out to a second screen.

Tick **Choose monitors** to pick the monitors yourself: each tile gets a source picker (program, deck B or one clip layer), ⧉ duplicates it and × removes it, **+ Monitor** adds one (up to 12), and the background can be black or checkered, which shows where a clip layer is see-through. The layout is kept on this computer.

**Live sampler.** In *Clip layers*, pick a length (1, 2, 4 or 8 bars at the current tempo, up to two minutes) and press *Sample*: the program is recorded and lands in the first empty slot as a looping clip, ready to launch, re-trigger or loop-prep like any other. **A still** takes a single picture.

**Freeze a picture and build on it.** Three effects under *Time* in the [clip effects](performing.md#clip-layers) keep what they have shown:

- **Freeze** holds one clip, layer or group while everything else moves. It can also take a new picture every so many seconds. On a layer set to *Effects on everything below*, it holds the scene and lets the layers above go on.
- **Scanning line** lets a line cross the picture and freezes what it has passed, so someone who moves in front of the camera is stretched and bent. The finished picture stays for a moment, and you can save it with *Still*.
- **Pile up** never clears: whatever is bright enough is stamped on what was there. **Grow** and **Turn** carry the pile along, and **Fade** thins it out.

Take **A still** of the result, and use it as a new clip under the next pile. In the Workshop, a camera layer has **Freeze the camera** of its own. The same camera can be in several layers, each with other effects, and one of them frozen.

**Revisions** (in the sidebar) keeps versions of the show in this browser. Type a name and choose *Save revision* before a risky change; while the show changes, a checkpoint is also kept every 10 minutes (*Settings → Revisions* sets the interval and how many checkpoints to keep; named revisions are never pruned). *Restore* opens a version as the current show, and the show it replaces goes under *Restore previous*, so a restore can be undone. *Keep* names a checkpoint so it stays. Clips used by a revision are kept while the revision exists.

**Input failover** (*Settings → Input failover*): if a live audio input (microphone, tab or system audio, computer audio, NDI audio, Link audio or Audiotheca) stays silent for the chosen time, the studio switches to the backup input you picked, notes when and why beside the audio source menu, and offers *Back to …*. For live video, choose *If it drops, switch to* beside the live video source in the Media workshop: an unplugged camera or a stopped capture switches at once, and an NDI, Spout or Syphon source that stops sending switches after the set time.

If the graphics card drops the scene's drawing context (a driver reset or running out of graphics memory), the studio rebuilds the scene on its own and says so. If that happens more than three times in a minute it lowers the output size one step (2160p to 1080p to 720p, Dome 4K to Dome 2K) to keep the show running, and after six it holds the last picture and asks you to save and reload.

If the studio fails to finish starting three times in a row, the next start opens in **safe mode**: your saved show is not opened, but stays stored. Click *Open my saved show* when you are ready, or keep the blank show. Add `?safe` to the address to start in safe mode on purpose.

While output windows, network receivers or a recording are running, closing or reloading the studio asks first (*Settings → Interface → Ask before closing a live studio*). While the show plays, the studio keeps this computer's screen awake (*Settings → Playback → Keep the screen awake while playing*); browsers release that when the studio tab is hidden.

## Default shortcuts

| Key | Action |
| --- | --- |
| Space | Pause / resume |
| B | Blackout |
| K | Fade to black and back |
| Z | Freeze frame |
| P | Present here |
| O | Open projector window |
| I | Floating preview |
| M | Mini monitor |
| → / Shift → / ← | Go / cut / back in the cue list |
| 1 – 9 | Take that cue |
| . / , / R | Next, previous, random scene |
| ] / [ / \ | Faster, slower, normal speed |
| = / − | Dimmer up / down |
| T / A | Tap tempo / autopilot |
| X | Strobe |
| C / Shift C | Auto crossfade / take deck B |
| L | Learn mode |
| Shift K / Shift J | Next controller page / next clip layer |
| S / Shift R | Save still / record |
| Shift , | Settings |
| Shift / | Shortcut help |

Shortcuts are ignored while you type in a field.

## Quick find

Press **Ctrl+K** (**Cmd+K** on a Mac) or **Search studio** in the top bar and type a few letters. One list searches the pages, their panels, every keyboard action, every setting, the cues in this show and the scene library; each word you type must match. Use the arrow keys and **Enter**, or click. A page or a panel opens, an action runs as if you pressed its key, a cue is taken, a scene goes live with the current fade, and a setting opens Settings filtered to it with the cursor in its field. **Esc** closes the box without doing anything.
