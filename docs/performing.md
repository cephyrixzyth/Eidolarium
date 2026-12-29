# Performing with Eidolarium

This guide covers the performance tools added after the November 2026 review of other VJ and show tools: audio tuning, tempo, cue timing, scene marks, master effects, text overlays, timecode, gamepads, recording options and getting Eidolarium into OBS, Zoom or NDI. For presenting on one computer, macros, LFOs and A/B decks, see [single-machine.md](single-machine.md).

## Sliders

Every slider in the studio follows the same rules:

- **Right-click** a slider (or focus it and press Shift+F10 or the menu key) for its menu. Type a value or a sum there (`40+10`, `*2`, `/2`, `+-10` from the current value) and press Enter. The menu also has *Reset to default*, *Learn a MIDI control or key*, *Lock against stray clicks*, and one *Remove* line for each mapping that drives the slider. A knob or key that drives more than one control is shown in red.
- **Shift-drag** moves the slider a tenth as far as a normal drag, starting from where it is instead of jumping to the pointer.
- **Shift+arrow keys** step ten times further; Page Up and Page Down do the same.
- **Middle-click** resets a slider that has a default.
- While you drag, a bubble shows the value.
- A slider driven by a mapping has a coloured edge: blue for MIDI, purple for a key, green for an LFO or the beat, amber for audio. Its tooltip names the source. In Learn mode a tag above each mapped control names its binding.
- Screen readers hear each slider's value as it is shown, with its unit.

**Undo for controls.** On the Live stage and in Settings, Ctrl+Z (Cmd+Z on a Mac) undoes the last slider, switch or menu you changed by hand, and Ctrl+Shift+Z or Ctrl+Y redoes it. The message names the control and the values, for example “Undid: Saturation 1.4 → 1.0”, and the control is highlighted. Quick moves of one slider within two seconds count as one step. Changes made by MIDI, LFOs, audio, OSC or the show itself are not undone. The cue list and projection pages keep their own undo.

## Live stage layout

**Layout** at the top right of the Live stage lists every panel: clear a box to hide one, and use the arrows to move it up or down. You can also drag a panel by the ⠿ grip on its title bar; a line shows where it will land, and Escape puts it back. With the keyboard, go to the grip and press arrow up or arrow down. *Undo* under **Layout** takes back the last change. The ▾ button on a panel's title bar collapses it to the title; ▸ opens it again. The ↔ button beside it steps the panel through full width, two thirds, half and one third of the page, so panels can sit side by side; the list under **Layout** has the same choice. The program monitor always has the full width, and so does every panel when the window is narrower than about 1000 pixels. Pick a built-in layout (*Perform* shows everything, *Two columns* puts the smaller panels side by side, *Compact* keeps the monitor, clips, macros and library, *Clips first* puts the clip layers under the monitor) or type a name and press *Save* to keep your own; *Delete* removes the selected one. The layout is kept on this computer.

The Scene workshop and the Cue list have a **Layout** button of their own, which works the same way and keeps its own layouts. On the Cue list, *Cues first* puts the timeline and the cues above the other sections, and *Just the cues* hides those sections. The Workshop's preview and layers and the cues themselves can be moved but not hidden. Quick find (Ctrl+K) lists every layout, and opens a hidden panel when you search for its name.

**Less text.** *Settings › Interface › Panel names* shows the names on the panels always, only while you point at a panel, or never. A folded panel keeps its name, and screen readers always hear it.

**More on screen, or more room.** *Settings › Interface › Spacing* sets the space around rows, panels and controls: *Compact*, *Normal* or *Roomy*. Text and pictures keep their size; *Interface size* in the same place changes those.

## Scene parameters

**Scene parameters**, under the program monitor, shows the running scene's own parameters: an ISF shader's inputs, the settings of each layer in a composition, a flame's or field's variables, or a MilkDrop preset's main values (zoom, warp, decay, wave colours) and any `q` variables it sets to a plain number at the start. Each has the control that suits it: a slider, a switch, a menu, a colour or an XY pad. Opacity, position, scale and rotation sit under *placement* for each layer.

- Changes apply at once and are saved with the show, separately for each scene. The scene itself is not altered. A changed value turns gold; **Reset all** goes back to the scene's own values, and **D** on a focused slider (or a double-click) puts just that one back to the scene's value.
- A value set here wins over keyframes and macro bindings in the scene until you reset it.
- Controls are numbered from the top. A MIDI knob learned to the first one moves the first parameter of whichever scene is on air, so eight knobs cover the first eight parameters of every scene.
- A MilkDrop preset's own per-frame code runs after these values, so a value it recalculates every frame does not respond.
- Plain flames and the built-in scenes have no parameters of their own. **Make an adjustable copy** adds a layered copy of the scene to the show and takes it live.

## Animating a parameter

Any scene parameter, and the scene controls, master look, master effects, speed, strobe and crossfader, can run its own small timeline. Press **∿** beside a scene parameter, or right-click a slider and choose **Animate…**.

- **Plays**: *Loop*, *Ping-pong*, *Random* or *Once*, moving evenly, smoothly, with a slow start or end, or in four steps. Random with steps jumps; with the others it glides.
- **One pass** is the length in beats or seconds, and **Range** the part of the slider it covers. A range that runs from high to low plays backwards.
- **Starts**: by itself, on each cue, on each clip launch, or only when you press *Play*. *Once* holds its last value until it is started again.
- **Lock to the beat** takes the position from the beat count, so the animation turns over exactly on the beat and stays with every other locked one.
- **Presets** has eight starting points and keeps your own on this computer.

The slider keeps the value you set, a white mark shows where the animation is, and everything returns to your value when you remove it. All animations in the show are listed under the scene parameters, where you can switch each one off, play it again (those buttons can be learned to a pad), edit or remove it. They are saved with the show. LFOs add to an animated control.

## Audio input

Choose the source under **Audio input** on the Live stage:

- **Microphone / line in** shows an **Input device** menu, so you can pick an audio interface instead of the built-in mic. The choice is remembered.
- **Tab or system audio** listens to sound you share from a browser tab or the whole screen (Chrome and Edge). Pick the tab playing Spotify, YouTube or a DJ web app, and tick *Share audio*. No loopback driver is needed.
- **Local audio file** and **Internal pulse** work as before.

*Settings › Audio response* has sensitivity, gate, band weights, smoothing, and now separate **attack** and **release** (fast rise, slow fall gives a glow after each hit) and the **hit detection** threshold.

**Settle the levels** (*Settings › Audio response*) follows each song by itself, so a quiet song moves the picture as much as a loud one. It takes about two seconds to begin with, keeps adjusting over the last half minute, and starts fresh after the pause between two songs. The second choice also takes away what never changes, which gives more movement in songs that are loud all the time. When *Now playing* knows the track, its levels are remembered in this browser and the song starts settled the next time. Silence is left alone and is never made louder.

*Settings › Audio analysis* sets the **FFT size** (512 to 8192), the analyser's own smoothing, and the **crossover frequencies** between bass, mid and treble. The defaults match earlier versions (250 Hz, 2.5 kHz, 12 kHz).

Every scene receives two new values: `hit`, a pulse that jumps to 1 on each detected onset and decays, and `presence`, a slow average of how loud the music has been.

LFOs can also follow four fixed bands that do not move with the crossovers: **sub bass** (20 to 60 Hz), **low mids** (250 to 500 Hz), **high mids** (2 to 4 kHz) and **air** (8 to 16 kHz). Pick them as the LFO shape, for example sub bass on scale and air on saturation.

**Envelope shapes:** *Envelope* jumps to the top at the start of each cycle and fades away, like a pluck; sync it to 1 beat for a pulse on every beat. *Swell* builds slowly for most of the cycle and drops back at the end, good for a 4-bar build. *Bounce* rises and falls like a bouncing ball.

**Picture follow:** *Follow picture brightness* and *Follow picture motion* make an LFO follow the program itself: its overall brightness, or how much it changes from moment to moment (a hard cut reads near the top). The same two values appear as sources on the Performance panel (**Picture brightness**, **Picture motion**). They are measured about 15 times a second from a small copy of the program, only while an LFO or link uses them.

**Drum triggers:** besides the general hit, the studio listens for the **kick** (40 to 120 Hz), the **snare** (its 180 to 280 Hz body together with its 1.5 to 5 kHz crack) and the **hi-hat** (7 to 14 kHz). Each jumps to 1 on a hit and decays. Use them as LFO shapes (*Follow kick drum*), as sources on the Performance panel (link **Kick drum** to *Next cue* to change on every kick, or **Hi-hat** to a strobe), and over OSC (`/eidolarium/audio/kick`, `snare`, `hat`). They share the **hit detection** threshold. They are estimates from the mixed signal, so a busy mix with a lot of low synth can fire the kick between drum hits; raise the threshold if it does.

**Music structure:** the studio also estimates what the music is made of and where it is going. Use these wherever the drums are offered: LFO shapes, sources on the Performance panel, audio triggers and OSC feedback.

- **Percussive sound** and **held notes** split each moment into hits and sustained tones.
- **Drums**, **bass line** and **voice and lead** are built from that split. They are estimates, not separated tracks: a synth lead in the vocal range counts as voice.
- **Build-up** rises while the music gets brighter and busier and the low end thins out. Link it to scale or strobe rate to wind the picture up with the track.
- **Drop** jumps to 1 when the low end comes back after a build-up or a break, then fades over a second or two. In *Audio triggers*, *Drop* with *Next cue* changes the scene on the drop.
- **New song after a pause** (audio triggers only) fires when the music starts again after about a second of quiet, once at least 20 seconds have played. Quiet is measured against the music, so the hum of a room does not hide it. With *New look, chosen like autopilot* the picture changes with every song. Songs mixed into each other have no pause: use *Section change*, or the track titles in *Now playing*, which can do the same.
- **Section change** jumps to 1 when the balance of the sound settles into something new, at most every 8 seconds.

Build-ups are read from the last few seconds, so they need about 6 seconds of music first, and a quiet or unusual arrangement can be missed.

**Stems:** when you play a *Local audio file* and have its stems, press **Add stems…** under the player and pick the files. The names say which is which (*drums*, *bass*, *vocals* or *vox*). Their real levels then replace the three estimates and follow the play position. The stems themselves are not played, and they are forgotten when you choose another track. *Guitar*, *piano* and *other* files work too: their sources stay at 0 until the track has them.

**Split into parts** under the player makes the stems from the track itself, so drums, bass, voice and the rest can each drive a visual of their own:

- **Quick and rough, in this browser** needs nothing and takes about 4 seconds for each minute of music. It goes by the kind of sound (hits or held notes), the pitch and the middle of the stereo picture, so a guitar in the middle counts as voice. That is good enough to move a picture, not to remix.
- **Demucs** splits far better. It is a separate free program: run `pip install demucs` on the computer that runs `launch.py`, and restart it. Demucs fetches its model the first time. Count on about the length of the song without a graphics card, and far less with one. One choice adds guitar and piano. `EIDOLARIUM_DEMUCS` can point to the program when it is not on the path.

**Split every track** does it whenever you choose another file. The level curves of the last 60 songs are kept in this browser, so a song you play again is ready at once. **Save the parts as files** also downloads each part as WAV. The song goes to the computer that runs Eidolarium for Demucs and nowhere else.

### Chord, key and mood

While music plays, the studio guesses the **chord** that sounds, the **key** of the song with its number for mixing in key (8A, 8B and so on), and the **mood**: happy, tense, sad or calm. They stand under *Audio input*.

- **As colours:** set *Settings › Master effects › Colour theme* to the chord, the key or the mood. Major chords give light, strong colours and minor ones deeper colours. **Colours of the notes** picks which colour belongs to which note: neighbours in harmony side by side, up the keyboard, or as Scriabin or Newton saw them.
- **On a control:** the chord, a new chord, the key and the three parts of the mood are among the sources of *Drive a control from*.
- **On screen:** write `{chord}`, `{key}`, `{camelot}` or `{mood}` in a text overlay.

These are guesses from the whole mix. Clear chords on a piano, guitar or pad are found well; heavy drums, single melodies and very dense mixes less so. The key needs some seconds, and the mood follows what most listeners hear in tempo, loudness, brightness and major or minor, not what the words say.

## Control surface

The **Control surface** panel on Live stage is a page of controls you lay out yourself: faders, buttons, multi-sliders, XY pads, colour wheels, text and a text field. Press **Start with a ready-made page**, then **Edit** to change it.

- **Add** puts a widget in the first free place. Drag it to move it, drag its corner to size it, or use the arrow keys, with Shift to size and Delete to remove.
- Choose a widget to pick what it moves: a studio control, a macro or a parameter of the running scene. Buttons can also run any action, cue, clip, column or scene, and hold a value while pressed or switch it on and off. Colour wheels set the text overlay, the oscilloscope or a scene's colour parameter.
- Scene parameters are connected **by number**, so *parameter 1* is the first one of whichever scene is on air. The order is that of the *Scene parameters* panel, and an XY pad counts as one.
- A **Text** widget shows `{scene}`, `{cue}`, `{track}`, `{title}`, `{artist}`, `{bpm}` or `{show}` as they change.
- Add pages with **+ Page**, up to 12, and set each page's columns and rows.

Pages are saved with the show and appear on the [phone remote](control-bridge.md#phone-and-tablet-remote), where **Fill the screen** hides everything else. Several fingers can move several widgets at once.

**Export** saves every page as a file and **Import…** adds the pages of one. Import also reads TouchOSC layouts (`.tosc`, the current TouchOSC). Faders, radials, encoders, buttons, XY pads, radars and labels come across with their place, name and colour. Those that send an `/eidolarium` address stay connected; connect the others in *Edit*. Radio buttons, scripts and MIDI messages are left out, and layouts from the first TouchOSC (Mk1) have to be opened and saved in the current one first.

## Now playing

The **Now playing** panel on Live stage knows which track is on. It can put the title on screen and start a cue or clip when the track changes. Choose where it reads from:

- **This computer's media player** asks the computer the launcher runs on. On Windows that is the player the volume flyout and media keys show (Spotify, browsers, Windows Media Player and others). On Linux it is any player that shows itself on the desktop, such as Spotify, VLC and browsers. On a Mac it asks Music and Spotify, and macOS wants your permission the first time.
- **An app's window title (Windows)** is for players and DJ software that do not report to Windows. Enter the program's name (`vlc`) and a pattern for its title, such as `{artist} - {title} - VLC media player`. `{any}` skips over text. Only the window of the program you name is read.
- A **local audio file** you open under Audio input announces itself from its tags, or from its name.
- **OSC and REST** can send a track: `/eidolarium/track "Title" "Artist"`, or `{"type": "track", "title": "…", "artist": "…"}` to `/api/command`.
- **The sound itself** names songs by listening, from a microphone in the room, a line from the mixer or any other audio input. It knows the songs you add under **Songs it knows**: choose files or a whole folder, or play a song without a file, type its name and press **Learn what is playing**. A song is named after about five seconds, in noise and up to 8% faster or slower, and timed lyrics follow along from the right place. Other versions of a song, such as a cover or a live recording, are other songs to it. The patterns stay in this browser, and nothing is sent anywhere.
- **Set track** takes *Artist - Title* typed by hand.

The **cover** shows beside the title when the source has one: Windows' and Linux's media players, Spotify on a Mac, MP3 and FLAC files, and Pioneer players. Put it on the picture with the overlay *Cover art of the track*, or give the whole picture its colours with *Settings › Master effects › Colour theme › Cover art of the track*. The colours fade over when the track changes.

**Show each new track on screen** writes it to the text overlay, in the style set under *Settings › Text and lyrics overlay*. The text is a template with `{title}`, `{artist}` and `{album}`; a line with nothing to show is left out.

**Arm** the panel to let tracks run the show. A rule matches any part of the artist and title, whatever the case and accents, and `*` stands for anything in between: `daft punk * live`. The first rule that matches takes a cue, launches a clip or does nothing. Without a match the panel can take the next cue, or the cue whose name contains the title. Rules are saved with the show, and opening a show always leaves the panel disarmed.

For a vinyl set, choose **The sound itself** and add your records' songs beforehand.

**Delay audio reactions** (*Settings › Audio response*, 0 to 500 ms) makes the visuals react later, for rooms where the sound is heard after the picture is seen (delay towers, a long wireless chain, a delayed stream). For the opposite case, a projector or LED processor that shows the picture late, use **Picture runs late by** under *Tempo*: beat-synced cue changes, the autopilot, clip launches on the beat and the beat ramps run that much early, so they land on the beat in the room.

Shaders (ISF, Shadertoy and the Shader Lab) can read two more audio textures without declaring them:

- `eidolariumSpectrum`: 64 bands spaced evenly in pitch from 30 Hz to 16 kHz, so the low end gets as much room as the highs. Read it with `texture(eidolariumSpectrum, vec2(x, 0.5)).r`.
- `eidolariumSpectrumHistory`: the same 64 bands for the last 64 frames, the newest at the bottom (`y = 0`) and older ones above it, for waterfalls and trails. `texture(eidolariumSpectrumHistory, vec2(x, y)).r`.

The older `audioFFT` inputs and Shadertoy's `iChannel0` still get the linear spectrum, so existing shaders look the same.

## Tempo

Tap tempo, the BPM readout and the autopilot are on the Live stage. In *Settings › Tempo and autopilot*:

- **Tempo source: MIDI clock** follows clock from a DJ app, drum machine or DAW on the MIDI input chosen under *MIDI controls*. Start resets the beat count; tempo updates about twice a second.
- **Beats per bar** sets the bar length for bar-synced features.
- **Autopilot crossfades finish on the beat** starts each autopilot crossfade early, rounded to whole beats, so the new look is fully in on the change beat (a one-bar fade starts four beats before the change). Without it the crossfade starts on the change beat.
- **Autopilot and random choose from** limits automatic picks to every scene not marked *never auto-pick*, 3-star scenes, 5-star scenes, or the playlist chosen on the Live stage.
- **Autopilot matches the energy of the music** picks calm looks while the music is quiet and busy ones when it is loud. Loud and quiet are judged against the last few minutes, and the choice stays within the pool above. It uses measured ratings that come with the preset library; your own imports count as medium. In a fresh show it takes about half a minute of music before it tells parts apart.
- **Save ratings and playlists** and **Read a ratings file**, at the end of the playlist menu under the program monitor, move stars, colour labels and playlists between computers. Imported presets are matched by name.
- *Settings › Interface › Mask strong words in scene names* hides rude preset names on screen. The show file keeps the real name.

Shaders receive the tempo in `eidolariumBeat`: `x` is the beat phase (0 to 1), `y` the bar phase, `z` the BPM and `w` the hit pulse.

## Cue timing

Each row in the **Cue list** has a gear button. Open it to set:

| Option | What it does |
| --- | --- |
| Fade time | This cue's own crossfade, from 0 to 60 s. Empty uses the show crossfade. **Cut next** still cuts. |
| Fade curve | Linear, smooth S-curve, slow start or slow end. |
| Transition | Crossfade, dip to black, dip to white, wipe left, right or down, iris open, push, staggered wipes (**Blinds**: vertical bands left to right, **Bars**: horizontal bands top to bottom, **Checkerboard**: alternate squares grow in two passes), or a blend: additive, screen, multiply, difference or overlay. A blend mixes the new look over the old one with that blend mode until half way, then lets the old look go the same way, so both are fully mixed at the midpoint. **Luma wipes** follow brightness: *bright parts of the new look first* reveals the incoming scene from its highlights down to its shadows; *dark parts of the old look first* eats the outgoing scene from its shadows up. **GL Transitions** (the last group in the menu) are the 478 shader transitions from [gl-transitions.com](https://gl-transitions.com) that need no extra image, MIT licensed and bundled with Eidolarium: cubes, page curls, glitches, ripples, morphs and more. Hover a name for its description and author. |
| Moves on | After the hold time (as before), straight after its fade (auto-follow), or wait for Go. |
| Pre-wait | Seconds between Go and the take. The status line counts it down. |
| Notes | Operator notes, shown under the cue controls while the cue runs. |
| Then | Where the show goes when this cue ends: the next cue, or **Jump to cue N** (a loop back to a chorus, or a skip ahead). Go follows the jump too; **Back** returns along the path actually taken. |
| Trigger only | **Keep the current look (only send)**: taking the cue sends its messages and leaves the picture alone, so a cue can fire lights or a sound cue between looks. Its hold time still runs. |
| Send on take | Up to four messages sent when the cue is taken, one per line: an OSC message (`/qlab/go`, `/lights/scene 3 0.5 "intro" @192.168.1.20:53000`; without `@host:port` it goes to *Send OSC feedback to* in Settings, and OSC needs the launcher), a MIDI note or CC to every connected MIDI output (`note 10 36 127`, `cc 1 20 64`: channel, number, value), an order for [OBS](control-bridge.md#obs-studio) (`obs scene Main`, `obs record start`), a [drop effect](#drop-effects) (`drop shatter`), a sentence spoken aloud (`say Doors open at {time}`, or `say stop`; choose the voice under *Cue list › Cue sounds*), a [light sequence](control-bridge.md#light-sequence-files) (`sequence Jingle bells`), or a web request (`https://…`, or `POST https://…`; the answer is not read). **Test** sends one straight away. |

**Lock show** (top of the cue list) keeps the list safe during a show: cues still run, Go and Back still work, but cues cannot be added, removed, reordered, renamed, retimed or undone until you unlock it.

**Rehearsal log** (under the show clock) lists every take while **Log every take** is ticked: when it happened, when the plan expected it (from the previous cue's hold and fade), how late it was, and how it was taken (Go, timer, auto-follow, jump, timecode). Rows late by more than a second, and cues skipped by hand, are marked. **Save CSV** keeps the log for the debrief.

*Settings › Cues › Go waits for* can hold manual Go presses until the next beat or bar, so takes land on the music. Timer advances and timecode chase are never delayed by this setting.

The gear turns gold when a cue has its own settings. Older show files open unchanged.

### Cues for single outputs

Outputs normally show their part of the program. In a cue's options (the gear), **Single outputs › Add an output** gives one projector or screen something else in that cue: another scene over its whole area, black, or *What it shows now*. Each can have its own fade time and transition; empty uses the cue's. Cues inside a [nested timeline](cue-performance.md#put-cues-inside-a-cue) can do this too, and count before the cue that plays the timeline.

An output that a cue does not name goes back to the program with that cue. A cue with *Keep the current look* leaves the program and every output it does not name alone, so it can change one screen only. Corner pins, masks, blending and surfaces of the output stay as they are. The master dimmer, fade to black, blackout and freeze work on these outputs too; clip layers, master effects and overlays are part of the program and do not appear on them. Every scene on an output of its own is drawn beside the program, so watch the frame rate.

This works for projector windows and network projectors. The network side is checked by unit tests only.

### A playlist of its own for each output

On the Projection page, **Playlists for single outputs › Give an output a playlist** lets a projector or screen step through scenes by itself while the others follow the program: the side walls can wander through one playlist while the middle runs the cue list. For each output, choose one of your playlists (made in the scene library), your rated scenes or every scene of the show; how often it changes, in seconds or in beats of the show's tempo; in order or shuffled; and the fade and transition. **Next scene** changes it by hand.

- The lists run while the show plays, and stop with pause and freeze.
- A cue that names the output comes first. The next cue that doesn't name it gives it back to its playlist, at the scene it had, and the playlist goes on from there.
- Playlists belong to the computer they were made on, so the show carries a copy of the scenes in it. On the computer that has the playlist, changes to it reach the show by themselves.
- As with cues for single outputs, clip layers, master effects and overlays do not appear on these outputs, and each output with its own scene is drawn beside the program.

### Slides from a presentation

**Add slides** on the Cue list opens a PowerPoint file (`.pptx`, `.ppsx`, `.potx`, `.pptm`). Programs that save as PowerPoint, such as Keynote, Google Slides and LibreOffice Impress, work the same way. Each slide becomes a picture in a scene of its own and a cue that shows it:

- The cue has the slide's title as its name and the speaker's notes as its notes, up to 500 letters. A slide set to move on by itself keeps its time. The others wait for **Go**.
- Hidden slides are left out. Slides are still pictures: animations and videos on them don't play.
- Text, shapes, pictures, tables, groups, gradients and backgrounds are drawn in the browser. A font that isn't on this computer is replaced with one that is, so rows can break elsewhere. For an exact copy, save the slides as pictures and add those.
- Charts, SmartArt and embedded objects are not drawn. The message at the end says when some were left out.
- A show holds 64 imported scenes and 8 MB, so the slides share the room that is left. With many slides each picture is packed smaller. The message says how many did not fit.

One **Undo** takes the cues away again. The scenes stay under your imported scenes.

### Cues from song markers

**Import markers** on the Cue list turns a song's sections into timed cues: each marker starts a cue that lasts until the next one, named after the marker. It reads:

- a CSV or text file with one marker per line: a time (seconds, `m:ss`, `h:mm:ss` or timecode `hh:mm:ss:ff` at 30 fps) and a name, with or without a header row; REAPER marker lists export this way
- Audacity label tracks (*File › Export › Export Labels*)
- an Ableton Live set (`.als`): its arrangement locators, converted at the set's tempo
- a rekordbox XML export: memory and hot cues of the track with the most cue points

Existing cues keep their scenes and settings in order; extra markers reuse the same scenes in turn. A first marker after 0:00 gets an *Intro* cue before it. Cue holds are whole seconds, so each boundary lands within half a second of its marker and the errors never add up. Press **Undo** to get the old list back. With the show clock chasing timecode, the imported cues follow the song wherever it is played from.

## Scene marks and playlists

Under the program monitor there is a marks bar for the scene on air:

- **Stars** (1 to 5) and a **colour label**. Both show on the scene's card in the library.
- **Never auto-pick**: autopilot and Random skip this scene. Manual next and previous still reach it.
- **Set hotkey**: press a key to make it take this scene live. Keys already used by a shortcut are refused; Backspace clears.
- **Playlist**: create named playlists, then **+ Playlist** adds the scene on air. Choose *Playlist* as the autopilot pool to run a set from it.
- **Variations** renders eight versions of the scene with nearby intensity, scale, motion and hue. Click one to take it live, or Shift-click to add it to the cue list.

The library's marks filter (beside the engine filter) shows rated scenes, a colour, a playlist, or the scenes you have excluded. Marks are kept on this computer, apart from the show, so your ratings follow you between shows.

## Master effects

*Settings › Master effects* applies to the finished program before the master look, so it reaches the monitor, projector windows, network receivers and recordings:

- Mirror (left half, top half or four-way)
- Kaleidoscope with 2 to 16 segments and a spin rate
- RGB split, fixed or driven by the bass
- Pixelate, trails and zoom
- CRT screen: a curved tube with scanlines, an RGB aperture mask and darker edges, from subtle to full
- Glitch slices (bands of the picture slide sideways) and glitch blocks (squares jump out of place and lose colour depth), steady or fired by **Glitch on hits** on each hit in the music
- VHS tape: colour that smears to the right of the picture, wobbling lines, grain and a tracking band that rolls down the screen
- Oscilloscope: the audio input's waveform drawn over the program as a line across the middle or a ring round the centre, with its own size, line width and colour
- Colour theme: Ember, Ice, Acid, Mono, Sunset, Ultraviolet or Teal recolour the program from shadows to highlights, so scenes from different collections share one palette. **Colour theme amount** blends it with the original colours. The chord, the key and the mood of the music can give the colours too (see *Chord, key and mood*).
- Fulldome output: turns the program into a domemaster for planetarium and dome projectors (or a dome media server): a circle with the zenith in the middle and the front of the dome at the bottom edge, black outside the circle. **Wrap round the dome** runs the picture once round the dome with its top edge at the zenith, so its left and right edges meet at the back. **Front screen** places the picture as a flat screen 120° wide in front of the audience; **Dome screen tilt** raises it above the horizon. **Dome turn** lines either mode up with the seating. Pick **Dome 2K** or **Dome 4K** in the resolution menu for a square output; other effects such as mirror and kaleidoscope still apply to the picture inside the dome.

**Effect looks** on the Live stage saves and recalls whole combinations of these effects. Each card previews the current picture through its look; click one to apply it and keep tweaking from there. Ten starter looks are included (Damaged tape, Data rot, Six-fold bloom, Ice mirror, Ember trails, Arcade, Newsprint, Bass shake, Sunset tunnel and Clean). **Save current effects** adds your own, kept in this browser on this computer. **Pulse** brings a chosen look in on the first half of every beat, 2 beats, bar or 2 bars, and **Hold** shows it only while you press it; neither changes your saved effects.

**Shift X** turns every master effect off. Each slider has an id, so **Learn** can map them to MIDI knobs or keys.

### Data Looper

The **Data Looper** card on the Performance panel records a slider move and repeats it, locked to the bar. Pick a length (1, 2, 4 or 8 bars), press **Record a move**, then grab any slider in the studio (a macro, a Settings slider, a master effect) and move it. Recording runs for one loop length from that moment; after that the move repeats every loop at the same place in the bar, following the tempo. Grab the slider again to take it back (the loop stops), or use **Play** and **Stop** on the card. Up to four loops run at once, one per slider, and they are kept with the Performance panel.

## Drop effects

Press **D** to throw a short effect over the finished picture: a shockwave, a zoom punch, shattered glass, a blinder, a negative, a screen shake, echoes, a whirl, slices or colours thrown apart. Choose one, or a different one each time, under *Settings › Drop effects*, with its strength and length.

**Comes by itself** throws it on the drop of the music, on new parts of the song as well, or every 16, 32 or 64 beats. MIDI, a gamepad, a phone and the control API can throw it too: the action is called `drop`. The flash limiter still softens the bright ones.

## AI pictures

**AI pictures** on the Live stage asks an image model for pictures and lays them over the running look, fading and drifting from one to the next. It needs the launcher and a server you choose under **Settings › AI pictures**: a Stable Diffusion WebUI started with `--api`, or a server with OpenAI-style picture requests. Nothing is sent until you make a picture.

- Type a description and press **Make**, or keep prompts with the show. Each line of a prompt is one picture, used in turn. `{artist}`, `{title}`, `{bpm}` and your live data names are filled in.
- A cue starts a prompt with the message `picture Prompt name`, and `picture off` fades the pictures away.
- With **Follow the music** on, prompts run every few bars, on a drop, a build-up or a new section. It is always off when a show opens, and switches itself off when the server fails.
- **Start from** the picture on screen sends that picture along, so the model repaints your look (WebUI only).
- One picture is made at a time and only the newest request waits. **Most pictures in an hour** stops a paid service from running on; enter the price of a picture to see the total.
- The pictures themselves are not saved. **To a clip slot** keeps one as a clip.

## AI video

**AI video** on the Live stage asks a video model for a clip. Choose who makes it under **Settings › AI video**:

- **ComfyUI** on your own computer or network: free, and as good as your graphics card. In ComfyUI build or open a workflow, end it with **Save Video**, choose **Export (API)** and open that file in the panel. Write `{prompt}` where the text goes, and `{start}`, `{end}` or `{video}` as the file name in a Load Image or Load Video node. `{avoid}`, `{seed}`, `{width}`, `{height}`, `{seconds}`, `{frames}` and `{fps}` work too. Without `{prompt}`, the text that leads to the sampler is replaced.
- **fal** or **Replicate**: services with many video models that charge for each clip. Enter your key and the models' names as the service writes them (`owner/model`), one each for words, pictures and clips. Your length, shape and pictures are fitted to what the model takes.

Then make a clip from:

- **Words only**, with a camera move if you want one.
- **A start picture**, and an end picture if the model takes one. **Use the screen now** starts from what is showing.
- **A clip** from the clip slots, to enlarge it or give it another style, with a model made for that.

A clip takes minutes. It goes on when you close or reload this page, as long as the launcher runs, and waits there for up to three hours. **Show** plays it, **To a clip slot** keeps it with the show, **Save file** downloads it. **More options for the model** passes on anything else that the model takes, for example `{"resolution": "1080p"}`.

Your words and pictures go to the service you chose, and its terms say what you may do with the clip. Enter the price of a clip to see what you have spent since the page opened.

## Clip layers

**Clip layers** on the Live stage holds video loops that play over whatever scene is running, in three layers of eight slots. Tap an empty slot, or drop a video file on any slot, to fill it. HAP files from VJ clip packs are [converted as they come in](media-lab.md#video). The clip is stored in this browser like any media clip, and with sign-in on it is also kept in your account.

**Find online…** searches Wikimedia Commons (pictures and clips) or Openverse (pictures) and puts what you pick in the next empty slot. The launcher asks the library only when you press Search, so your browser never contacts it. Every result shows its licence, with a warning when paid shows or changes are not allowed. The maker and licence are saved with the show under **Media credits**, where you can copy them or save them as text. The same button is in the Media layer of the Workshop. Check the licence yourself before a public show; the libraries can be wrong.

**Make a loop**, under the slots, draws a loop for you: rings, a tunnel, liquid, neon waves, falling light and more. Choose the colours, the detail and a length in bars at the present tempo, watch it, and press **Make the loop** to put it into the next empty slot. It ends exactly where it began. The studio draws these pictures itself, so you can use the clips anywhere, with no licence to look after.

**Stop motion and time-lapse**, below it, makes a clip from single pictures of the live video: a camera, a phone, a network camera or a screen. For stop motion, press **Take a picture**, move things a little, and press again; the last picture shows through the live one so you see how far you moved. For a time-lapse, set how often to take a picture and how many, and press **Start the time-lapse**: the line under it says how long that takes and how long the clip will be. Click a small picture to take it out, **Play** to watch, and set **Pictures per second** (12 is usual for stop motion). *And back again* also plays the pictures in reverse, so the loop has no jump. **Make the clip** puts it into the next empty slot. The pictures stay in this browser until **Start again**, also after a restart. A time-lapse goes on while you do other things in the studio, but stops when the page closes or the computer sleeps. The same panel is in the editor of a media layer under [Camera](media-lab.md#camera), where the clip takes the place of the camera.

**Recent looks**, next to the scene marks, lists the looks that were on before, with their controls. Pick one to bring it back. The list lasts until you close the page.

- Tap a clip to play it on its layer, and tap it again to stop. A layer plays one clip at a time, so tapping another clip on the same layer replaces it. **Stop all** clears every layer.
- Each layer has its own opacity and blend mode (Screen, Add, Normal, Multiply, Overlay, Difference, Lighten). Layer 3 is drawn on top.
- **Start** sets when a tapped clip begins: at once, on the next beat or on the next bar of the current tempo source. A clip waiting for its beat flashes.
- Clips fill the program without stretching, loop, and are drawn before the master effects, so blackout, the master look, outputs and recordings all include them. Freeze pauses them.
- The grid is saved with the show and goes into exported show packages. Which clips are playing is not saved.
- **MIDI and keys:** press **Learn** on the Performance panel, click a slot, a layer's opacity fader, blend menu or **Stop**, then hit a pad, move a knob or press a key. A learned pad starts and stops that slot just as a tap does; a fader learned to opacity follows the knob. A pad learned to an empty slot only reports that it is empty. Slots are learned by position (layer and slot), so the mapping keeps working when you put a different clip in the slot. OSC and the REST API reach clips too: see [OSC](control-bridge.md#osc).
- **Seamless loops:** hover a clip and press **⟳** to make a version that loops without a jump. The end of the clip blends into its start over *Settings › Cues › Clip loop crossfade* (1 s by default, at most a third of the clip), so the loop is that much shorter. The new clip, named *… loop.webm*, replaces the original in every slot that held it; the original stays stored, so you can add it back. Clips longer than two minutes are cut to two minutes, and pictures larger than 1920 pixels are scaled down. To remove a clip's background, use a media layer with the person effect **Cut out the person** in the workshop instead.


**Clip settings.** Hover a filled slot and click **⋯** to open its settings under the grid:

- **Trigger**: *Toggle* (tap again to stop, the default), *Normal* (tap again to start over) or *Piano* (plays while you hold the pointer down; a learned MIDI pad or key toggles it).
- **Start**: as the grid's *Start* setting, or at once, next beat or next bar for this clip only.
- **Begins at**: its in point, where it stopped the last time (tapping it again while it plays still starts it over), or anywhere.
- **Length in beats**: stretches the clip, or the part between In and Out, to this many beats at any tempo. It follows tempo changes, and a looping clip is kept on the beat. 0 plays it at its own speed.
- **Speed** from 0.1× to 4×, and **Fit**: fill (crop to cover), fit (show all), stretch, or original size.
- **At the end**: loop, ping-pong (forwards then backwards; best with short clips), play once and hold the last frame, play once and stop, or play once and then the next filled slot on the layer.
- **Opacity** (multiplied by the layer's) and **Blend** (the layer's or its own).
- **In** and **Out** points in seconds trim the clip; *Set in here* and *Set out here* take the playing position. Out at 0 plays to the end.

**Play a clip like a drum kit.** Open *Play in pieces* in the clip's settings, choose how to cut the clip and press **Cut**. It can be cut into equal pieces, on the beat, where its sound strikes or where its picture changes. **Cut here** adds a cut at the place that is playing. Every piece gets a pad:

- Click a pad, or click one once and then play the first sixteen with 1 to 4, Q to R, A to F and Z to V. Right-click a pad to join it to the one before.
- **Play from MIDI notes** plays the pads from a keyboard or a pad controller, counting up from the **First note** (36, where drum pads begin).
- A pad plays its piece once and clears, once and holds the last frame, over and over, on into the next pieces, or only while you hold it. **Soft notes are faint** lets the velocity set the opacity.
- A pad answers at once. Give the clip its own *Start* of *next beat* to make the pads wait for the beat.
- The step sequencer and the audio triggers have *Play a piece of a clip*, so a pattern can play the kit. OSC reaches the pads too: see [Clip layers](control-bridge.md#clip-layers).

**Effects.** *Effects on this clip* and *Effects on layer N* under the settings each hold up to 12 effects, applied from top to bottom. Every setting can be moved by itself with **Move**, and every effect has its own amount and blend.

| Group | Effects |
| --- | --- |
| Place and shape | Position, Mirror, Slide, Kaleidoscope, Wrap round (the picture as a disc, or a disc unwrapped), Shake |
| Colour | Levels, Hue, Colour channels, Colorize, Two colours, Invert, Fewer colours, Dither, Colour split |
| Cut out | Colour key (green or blue screen, or any strong colour), Brightness key, Dark to clear, Round mask, Picture mask |
| Pattern and distortion | Edges, Raised lines, Dots, Triangles, Pixelate, Wave, Push by brightness |
| Trip | Breathing, Flowing, Melting, Growing pattern, Brush strokes, Colour cycling, Trip journey |
| Blur and time | Blur, Motion blur, Zoom blur, Trails, Frame blend, Only what moves, Slit scan, Time tiles |
| Paint and drawing | Oil paint, Cartoon, Pencil sketch (or chalk), Cross-hatching, Engraving, Watercolour, Pointillism, Stained glass |
| Print and characters | Halftone print (four colours, black or its own), Ring print, Characters (ASCII, blocks, digits, letters, kana or dots, with optional rain) |
| Light | Glow, Film halation, Light rays, Streaks and star glints, Dark corners, Light leak, Search light |
| Colour looks | Heat camera, Night vision, Solarize, Two tones, Vibrance and warmth, Old colour film (six looks), Keep one colour, Rainbow by brightness, Colour table (LUT) |
| Lens and shape | Twirl, Bulge or pinch, Lens curve, Water rings, Repeat in tiles, Insect eye, Rain on the glass, Endless zoom, Stretched edge, Miniature, Sharpen, Thicken or thin, Relief, Patterned glass, Shuffled tiles, Four sides (glass pyramid) |
| Screens | LED wall, LCD pixels, Picture tube (three masks), Wall of TVs, TV signal |
| Marks | Tracking marks |
| Damage | Pixel sorting, Datamosh, Bad reception, Interlaced, Old film, Shifted lines, JPEG damage, Old computer (five palettes) |
| Time | Colours at different times, Fewer frames, Echoes, Time from the middle, Freeze, Scanning line, Pile up |

**Groups of layers.** Click **⋯** under a layer and choose *A new group*; the layers above and below can then join it. The group gets a row of its own above its layers:

- A fader for the whole group, **Hide** (the clips keep running) and **Stop**. All of them can be learned to a knob, pad or key.
- **▶ 1, 2, 3…** launch a column on the group's layers only.
- **⋯** has effects for the whole group and its **Blend**. *Each layer by itself* blends every layer with what is below it, as layers do without a group. Any other blend puts the group's picture together first and blends the result.
- Double-click or right-click the name to rename the group or give it a colour. **Ungroup** keeps the layers as they are.

**Effects on everything below.** Set a layer's blend to *Effects on everything below* and add effects to it with **⋯**. The layer then needs no clip: its effects change the scene and all layers under it, and its fader mixes them in. In a group with effects or a blend of its own they change only the group. A mask layer right above it decides where they show. Clips on such a layer are not shown.

The *Trip* effects keep a camera, photo or loop recognisable while its surface moves. *Breathing* swells and sinks parts of it, *Flowing* runs its texture along slow currents without ever carrying it away, *Melting* lets it drip, *Growing pattern* folds patches of the scene into mirrored tiles, *Brush strokes* repaints it with strokes that follow its edges, and *Colour cycling* sends hues through it while light and dark stay put. For a slow build, give **Amount** a movement over a minute or more, or use *Trip journey*: its one fader, **How deep**, goes from a picture that breathes, through turning colours and patches of pattern, to one great wheel and at last jewelled gold on black. Set its minutes and it goes there and back by itself.

*Slit scan* shows one side of the picture later than the other, and *Time tiles* repeats the picture in a grid where each tile is later than the one before. Both keep 24 earlier pictures of the clip on the graphics card, about 50 MB for a 16:9 clip.
The four effects under *Time* do the same.

*Colour table (LUT)* reads a `.cube` file, the format most video and photo editors export, or a 1024 x 32 picture with 32 slices side by side. The table is saved in the show. *Datamosh* pushes the last picture along with the movement in the new one, as a video does when its key frames are missing; **Clean picture every** sets how often it starts afresh, and 0 means never. *Pixel sorting* and *Oil paint* ask the most of the graphics card.

*Tracking marks* draws boxes, lines and numbers on what moves in the picture, or on its bright or dark parts, and each mark follows its part. It works on a camera, a video or a scene. Choose how a mark looks, which marks are joined, and whether its number, place (0 to 1 from the top left) or size stands beside it. **Smallest** leaves out specks, and **Darken the rest** shows only what is marked. *What moves* suits a camera that stands still: when the camera moves, everything does.

The panel shows the playing time. Settings are saved with the show and apply at once to a playing clip.

## Time left

The panel **Time left** on the Live stage counts down in large figures: the running cue, the video of the scene, every clip layer and every sound that plays. It counts with the trims, the speed and the direction of a clip, and says what comes at the end: again, back, the next clip, or standing still. The last ten seconds turn red, except for what goes round and round. Move the panel into its own window with the button in its title to read it from across the room.

## Text and lyrics

Open **Text and lyrics** under the performance panel on the Live stage. Type a line and press Enter to show it, or paste lyrics with one line per row and step through them with **N** (next), **Shift N** (previous) and **H** (hide). Click a line in the list to jump to it. Typeface, size, colour, position, alignment, a dark band and the fade time are in *Settings › Text and lyrics overlay*.

### Lyrics that follow the song

Lyrics with times, as in an `.lrc` file, can show themselves. Get them in one of three ways:

- **Find lyrics** looks up the track named in *Now playing*, or an *Artist - Title* typed in **Line to show**, at [LRCLIB](https://lrclib.net), a free library that needs no account. **Look up every new track on LRCLIB** does this whenever the track changes. Only the title and artist are sent.
- **Open a file…** reads an `.lrc` file, or paste its text into the box. Files with a time for each word work too.
- **Time the lines** gives your own words their times: start the song, press **Line ▶** (or **N**) as each line begins, then **Finish timing**. **Save .lrc** and **Save .srt** keep the result as a file, the second for video players and editors.

Then choose what the **Lines follow**: the audio file that plays, this computer's media player (choose it under *Now playing* too), the cue list, or a stopwatch you start by hand. In a cue list with songs the time counts from the first cue of the song, so it also follows timecode and jumps. Players report their place more or less exactly, so **Shift** moves the words: a higher number shows them later. **Light up word by word** dims the words that are still to come; without word times the pace is an estimate.

### Subtitles

**Open a file…** also reads subtitles: `.srt`, `.vtt`, `.ass` and `.ssa`, `.sbv`, `.sub` and `.ttml`. Each one goes up and comes down at its own time, with two rows where the file has them. For a film in a cue, let the **Lines follow** the cue list, so the subtitles run with the cue and follow when you jump. Words that carry times of their own, as in karaoke `.ass` files, light up one by one.

### Songs for a congregation or a choir

**Open a file…** reads songs from OpenSong, OpenLyrics, ChordPro (`.cho`), SongBeamer (`.sng`), ProPresenter (`.pro` to `.pro7`), CCLI SongSelect (`.usr` and `.txt`) and whole OpenLP services (`.osz`). Verses come in the order the file gives, and chords are left out.

**Show whole verses** puts a verse up at once instead of a line. Long ones are cut into equal parts **of at most** the number of lines you choose. In the box an empty line starts a new part, and a heading in square brackets, such as `[Chorus]`, names the part in the list and is never shown. A time in brackets makes it a timed lyric instead.

The words of most songs belong to someone. A licence for showing them, such as one from CCLI, is up to you.

### Bible verses

Under **Bible verses** open a translation once: an OpenSong, Zefania, OSIS or USFX file, or a plain list with lines such as `JHN 3:16 For God…`. It stays in this browser. Then type a place, such as `John 3:16-17`, `Ps 23` or `1 Cor 13:4-7, 13`, and press Enter to show it, or type a few words and choose from the verses that have them all. **Put in the box** gets a passage ready without showing it. Step through a long passage with **N**. The place and the translation stand below the words.

None come with Eidolarium. Free ones, such as the King James Version and the World English Bible, are offered in these formats on the web. Newer translations need a licence.

### Words that move

*Settings › Text and lyrics overlay › Words move* lets every word come in by itself: pop, jump, drop, rise, swing, stretch, letter by letter, a wave, shaking with the loudness, filling with colour, flickering like neon, a glitch, letters that fly together and break apart, words anywhere on the picture, or one large word at a time. With **Light up word by word** on, a word arrives when it is sung. For any other text the words arrive on the beat. The newest word can have its own colour.

You can always take over: **Hide**, a line you click or a typed line stays until the next line is due. The stage display shows the line and the one after it, and text overlays can use `{lyric}` and `{nextlyric}`.

Lyrics and their shift are kept per track in this browser, not in the show file, because most lyrics belong to someone. Showing them in public can need a licence.

## Live video sources

In a Media layer with the **Live camera or screen** source, a menu above **Enable camera** lists the attached cameras plus **Screen, window or tab** phones that send their camera through the [phone remote](control-bridge.md#phone-and-tablet-remote), and [network cameras and streams](integrations.md#bringing-network-cameras-and-streams-in). Screen capture lets another app, a slide deck or a browser tab become a layer, the same idea as Hydra's screen source.

## Gamepad

Turn on *Settings › Gamepad* and press any button on an Xbox or PlayStation-style controller. By default:

| Button | Action |
| --- | --- |
| A / Cross | Tap tempo |
| B / Circle | Blackout |
| X / Square | Strobe |
| Y / Triangle | Random scene |
| Bumpers | Previous and next scene |
| Back / Start | Fade to black, pause |
| D-pad | Dimmer up and down, previous and next cue |
| Left stick left/right | A/B crossfader |
| Right stick up/down | Macro 1 |

Every button can run any shortcut action, and each stick and trigger can move the crossfader, dimmer, any macro, LFO 1 depth or the strobe rate.

### Pointer, keyboard and XR controls

Open **Macros → XY macro pad** on Stage. Drag with a mouse or touch, or focus the pad and press the arrow keys. Hold Shift for larger steps. The pad moves macros 1 and 2 together, so their assignments determine which scene or performance parameters change.

In the Workshop, select a layer and open **Animation**. Choose a parameter, then set **Stage live macro** and its range. The assignment travels with the artwork and applies while it is live on Stage. A bound macro takes precedence over that parameter's keyframes and audio modulation during live playback. Offline rendering uses the authored animation. Set the binding to **Off** to restore the authored behavior on Stage.

On a supported WebXR device, Stage offers **Enter VR**, **Enter AR**, or both. The program appears on a floating panel. In AR the rest of the view uses the device's real-world view when its runtime supports it. Aim a tracked controller at the panel and hold the primary trigger to move the same two macros. On handheld AR devices, tap the panel. The headset or browser's exit control returns you to Stage. WebXR requires a secure origin and a compatible browser and headset.

**Around you, and in 3D.** The list beside **Enter VR** says how the headset shows the program: on a screen, on a 3D screen, or all around or half around you, for 360 and 180 videos. Choose the 3D kinds when the program itself holds both eyes. For a 3D 360 video, put it in a Media layer with *Image fit* on Stretch, leave *360 and fisheye* on Ordinary picture, set *3D picture* and set *Show 3D as* to the same arrangement. The panel with the toolbar stays, so carry it out of the way. In AR the program always stays on its screen. Tried with a simulated headset only.

The XR panel toolbar has **Back**, **Go**, **Size**, **Center**, **Map**, and **Exit**, and in AR also **Place**. Select the program above the toolbar to operate the macro pad. **Center** places the panel in front of your current position and heading. **Size** cycles three viewing sizes.

Each hand gets its own cursor on the panel: cyan for the left controller, amber for the right (and for touch). The cursor grows while that hand is holding the pad or the panel, and the toolbar button under a cursor lights up. Only one hand drives the macro pad at a time; the other hand's trigger is ignored until the first lets go.

- **Move the panel:** aim at it, hold the grip (squeeze) button, and point where you want it. The panel turns to face you and stays where you let go. **Center** brings it back in front of you.
- **Undo a pad move:** while holding the trigger on the pad, press the grip on the same controller. Both macros return to where they were before you pressed, and the pad stays released until you let go of the trigger.
- **Losing tracking** never moves anything. The macros and panel hold their last position and continue when the controller is seen again. A controller that disconnects lets go of whatever it held.

Handheld AR has no grip button, so carrying the panel and undoing a pad move need a tracked controller or hand. **Place** works on a phone.

VR and AR have been run in an emulated Quest 3, not yet on a real headset or phone.

**Hands.** Put the controllers down and use your hands, on a headset that tracks them:

- **Pinch** thumb and index finger where you would pull the trigger.
- **Pinch thumb and middle finger**, index finger out of the way, where you would hold the grip: to carry a panel, or during a drag to undo it. For the undo, first open the middle finger well away from the thumb.
- **Resize** a panel by gripping it with both hands and moving them apart or together. This works with two controllers too. **Size** goes back to the three standard sizes.

**Place the stage in your room (AR).** Select **Place**, aim at a wall, table or floor, and select again. The panel hangs flat on a wall or stands on a table or floor, with the side panel beside it. On a phone, aim with the middle of the screen and tap. Where the device finds no surface, the panel floats about 2 m ahead along your aim. The grip cancels.

Headsets that can remember a spot put the stage back there next time, in the same browser. Carrying or resizing it afterwards updates the spot; **Center** brings the stage in front of you and forgets it.

A second panel to the right of the program holds the cue strip and the live look sliders. It turns to face you, and you can carry it with the grip like the program panel; **Center** puts both back.

- **Cue strip:** select a cue row to arm it (it turns blue), then select **Take cue N** at the top to fire it. The live cue has a red edge. **▲** and **▼** scroll a long cue list.
- **Reorder:** hold the trigger on a cue row and point at the row where it should go, then let go. The move is a normal cue list edit, so **Undo** in the Cue list steps it back. Press the grip before letting go to leave the order as it was.
- **Live look sliders:** hold the trigger on Intensity, Scale, Motion or Hue shift and point along the track. Press the grip while still holding the trigger to put the slider back where it was.

### Projection mapping from a headset

**Map** on the XR toolbar swaps the program for a mapping panel. Choose the output at the top, then **Output corners** or one of its surfaces, and drag the orange points. Points move as far as your hand does and never jump to it. **Fine** makes them move a fifth as far, **Grid** shows the test grid, and **Undo** is the same undo as on the Projection page. The grip during a drag puts the point back. **Done** returns to the program.

In AR you can drag the points on the real wall:

1. Turn the projector on with its output window full screen, and stand where you can see all of its light.
2. Select **Mark wall**. The projector shows the plain test grid over everything it can light.
3. Aim at the top left corner of the light and select, then top right, bottom right and bottom left. The panel says which is next.
4. The mapping appears as lines on the wall. Drag its points there.

**Trace** makes a new surface. Select its corners one after another, on the panel's picture or on the marked wall; on a phone, tap them on the screen. Select the first corner again, or **Finish**, to close it. Four corners become a flat picture area, any other number a drawn shape. **Undo** or the grip takes back the last corner. The new surface is then chosen, so you can drag its points at once. Give it its own picture on the Projection page.

The wall has to be flat. Stay near the spot where you marked it: from elsewhere, small errors in the headset's idea of the wall show. Mark again if the projector moves. On a device that finds no surfaces, first carry the program panel flat against the wall; the marks use its plane. Each output has its own marks, and headsets that can remember a spot keep up to six of them.

**With the studio on another computer.** Usually the computer runs the projector and the headset does not. Turn on the phone remote and **Secure remote (HTTPS)** in *Settings › Remote control and OSC*, open its address in the headset's browser and sign in. Under **VR and AR** the remote then has the same workspace, for that computer's show. Its program picture is a small preview, and cues cannot be reordered from there. See [the control bridge](control-bridge.md).

### Show preflight

Open **Show preflight** on Stage and run the check. It reports missing stored clips by name and where each is used (a clip layer slot or a scene), in red, with a **Relink** button each. With sign-in on, a clip kept in your account is fetched back first. Relink the original file to restore the clip; if you pick a different file, preflight offers to use it in place of the missing clip everywhere it was used (the show reloads to pick it up, so do this before the show). It also reports local output windows, connected network receivers, recent signal on the selected input, and how steadily the studio is rendering: frames per second and any stalls over 100 ms in the last 10 seconds. A closed output window gets a **Reopen** button next to the result; reopening it runs the check again. It also reads the cue list (timer cues that move on before their fade ends, cues whose scene is gone, and how long the show runs before a cue waits for Go) and whether the chosen tempo source is arriving. If MIDI clock, Link or Pro DJ Link has gone quiet while Go waits for the beat or bar, takes line up with the last tempo. Play the input before rerunning a check. A connected window or receiver still needs visual confirmation on the physical display.

**Local output test grid** toggles the same calibration grid as the Projection workspace. Turn it off before taking the show live.

## Timecode

*Cue list › Show clock* can now chase **LTC** (SMPTE linear timecode) from an audio input as well as MIDI timecode. Tick **Follow LTC timecode from an audio input** and pick the interface input carrying the LTC track. It uses its own audio connection, so the visuals can keep listening to the music input. The frame rate (24, 25, 29.97 drop-frame or 30) is detected from the signal.

*Settings › Timecode* holds the rest:

- **Listen for Art-Net timecode** follows lighting desks and timecode boxes on the network (UDP port 6454, needs `launch.py`). Tick **Follow timecode** on the Cue list as well.
- **Carry on without timecode for** keeps the show moving at the same speed for up to 60 seconds after the timecode drops out, then holds. At 0 it holds at once.
- **Shift incoming timecode by** moves the show earlier or later, in milliseconds, to make up for a slow projector or a late feed.

To run other gear from Eidolarium, open *Cue list › Show clock* and tick **Send MIDI timecode to** or **Send LTC audio to**, and choose the output. **Send Art-Net timecode** goes to everyone on the network, or to one address set under *Settings › Timecode*, and needs `launch.py`. It sends the position in the cue list, counted from the show start timecode, or the time of day (*Settings › Timecode › Time to send*). The code stops while the show is paused, held or waiting for Go. LTC is a loud buzz: send it to an audio output that feeds the other device, never to the speakers. Sending Art-Net timecode is not supported.

## Performance and quality

- *Settings › Interface › Performance HUD* (**Shift H**) shows frames per second, render time per frame with a graph, slow frames, program size, render scale and the graphics card.
- *Settings › Playback* has **Quality presets** (Low, Medium, High, Show), a **Render scale** from 25 to 200%, **adaptive scaling** that steps down 10% at a time when frames run long, and a **battery saver** that caps to 30 fps while a laptop is unplugged. Scale changes apply from the next scene change, so the picture never jumps mid-scene.
- *Settings › Performance benchmark* plays each scene in the cue list (or one scene of each family) for a few seconds at a chosen size, 2160p by default, and lists frames per second, the 95th-percentile and worst frame time, stutters (frames slower than 30 fps) and a verdict: smooth, usable or too slow. Run it on the show computer with the outputs and projectors you will use, since they share the graphics card. **Save results (CSV)** keeps a copy with the graphics card, frame rate limit and render scale. Stop the cue list first; the benchmark puts your scene, size and autopilot back when it ends or when you press **Stop**.

## Recording

*Settings › Stills and recording* adds a **format** (automatic WebM, VP9, AV1 or MP4 H.264 where the browser can encode it, falling back to automatic otherwise), a **recording size** (program, half, 720p, 1080p or 2160p height) and a **file name pattern** with an optional date and time.

**Save what just happened.** Press **Shift S**, or **Keep the last 30 s** under *Program recording* on the Live stage. From then on the last seconds are always kept in memory, and the same key saves them as a WebM video, although you were not recording. **Shift G** or **To a clip slot** puts them in the first empty slot of the clip grid instead, ready to play again. *Settings › Stills and recording › Always keep the last* sets 10 seconds to 5 minutes, with or without sound. It encodes the program all the time, so leave it off on a computer that is already busy. Closing the studio forgets the kept seconds.

### Files of their own

*Program recording › Files of their own* records several pictures at once, each to its own file, for cutting together later: the program with and without text and overlays, the [second picture](#a-second-picture-for-phones), single clip layers with their effects, outputs, the live camera, and the sound alone as WAV. All files begin at the same moment, so they line up when you put them all at the start of the timeline. With **Include selected audio input** ticked, every video carries the sound as well.

- **Choose a folder** (Chrome and Edge) writes the files there. Otherwise they are downloaded, and the browser may ask once whether this page may save several files.
- A layer is recorded as it looks before its opacity and blend, on black. An output is recorded as the picture it gets, before corners and masks.
- The program without text is not softened by the flash limiter. Check it before you publish it.
- A file ends at 512 MB and the next one follows by itself. Each file is one more video to encode, so try your number of files before the show. This needs Chrome or Edge and saves WebM.

### A second picture for phones

Tick **Second picture for phones** under *Program recording* to make an upright 9:16 version of the show (or 4:5, or square) at the same time as the wide one. Drag the small view, or use the arrow keys, to choose what it shows; the wheel goes closer. *Settings › Second picture for phones* has the rest:

- **Framing** cuts a part out, puts the whole picture over a blurred copy of itself, or stacks the left half on the right half.
- **Follow what moves** glides the cut to the busiest part of the picture.
- **Text and overlays** are laid out again for the shape, at a size that fits its width and clear of the lower edge, where phone apps put their buttons. They can also be cut out with the picture, or left out.
- **Open in a window** shows it full screen on another display (double-click), or for another program to capture.
- **Go live with it** streams it to an address of its own, also while the wide program is live.

It has the master look and a flash limiter of its own. Record it under *Files of their own*.

**Render PNG** in the Workshop has a **Still quality**: *Smooth* draws at twice the size and averages it down, and *16-bit PNG* keeps the finer steps for grading in Photoshop or Affinity. *EXR* saves the same picture as light in half floats, for compositing in Resolve, Nuke, After Effects or Blender. Both put the layers of a composition together in finer steps than a screen has.

## HDR screens

*Settings › HDR screens › Brighter highlights on HDR screens* makes the brightest parts of the show shine brighter than white, in projector windows and when presenting on this computer. **Brightest parts, times white** sets how much, and **Starts at brightness** where it begins; anything darker stays exactly as it is.

- It needs Chrome or Edge with graphics acceleration, and HDR switched on for that screen in the display settings of the computer. On other screens the picture stays ordinary, and a note says so.
- A receiver on another computer has its own switch on its page.
- The show itself is an ordinary picture and only its highlights are lifted, so recordings, streams, NDI and the network stay ordinary.
- Calibration patterns are never lifted.
- *Settings › Playback › Finer colour (16 bits)* puts layers, cues and outputs together in half floats, so slow fades and dark gradients stay smooth on HDR and 10-bit screens. It takes about twice the graphics memory. Effects that run on the graphics card (master glitch, colour tables, dense warps) still hand over 256 levels.
- **.hdr and .exr** pictures open like any other picture in *Media & sprites* and on surfaces. They are brought down to what a show picture holds.
- This has been checked by the numbers sent to the screen, not yet on a real HDR projector. Try yours before the show.

## Sharing a look

**Copy link** in the Preset library and in the Workshop copies an address that holds the whole look after its `#`. No server ever sees that part. Whoever opens it is asked before the look joins their show. The link starts with your own studio's address; someone whose Eidolarium runs elsewhere puts everything from `#look=` behind theirs. Video clips are not included, and a look with embedded images is too large: send those with **Export artwork**.

**Save as web page** in the ISF shader layer makes one HTML file that plays the shader in any browser, for a website or an `<iframe>`. Sound and the layer below are missing there. **Download .fs** gives the ISF file for other VJ software.

## Live streaming

**Go live**, next to *Record program* on the Live stage, sends the program and the selected sound input to a streaming service. Fill in *Settings › Live streaming* first:

| Stream over | For | Needs |
| --- | --- | --- |
| RTMP | YouTube, Twitch, Facebook and most services: copy the server address and the stream key from the service | Nothing extra in Chrome and Edge on Windows and macOS. Other browsers cannot make H.264 and AAC themselves and need ffmpeg |
| SRT | Venue and broadcast servers. The stream key becomes the stream id | ffmpeg on the computer that runs `launch.py` (Windows: `winget install ffmpeg`), or its path in `EIDOLARIUM_FFMPEG` |
| WHIP | OBS, MediaMTX, Cloudflare and Twitch over WebRTC, usually less than a second late | Nothing extra |

The key stays in this browser and is not saved in the show, but it is part of a settings file you export. Without a sound input the stream carries silence (WHIP: no sound track). If the connection drops, Eidolarium tries again five times over about a minute. A wrong address or key is reported at once. Where ffmpeg is needed the picture is encoded twice, so check *This computer* in Settings before a long show, and keep the studio tab in front.

## Shadertoy import

In the Workshop's ISF shader layer, paste single-pass Shadertoy code (anything with a `mainImage` function) and press **Apply source**. Eidolarium wraps it as ISF with `iTime`, `iResolution`, `iFrame`, `iDate`, `iChannel0` (audio spectrum), `iChannel1` (waveform), `iChannel2` (the layer below) and `iChannel3` (spectrum). Keep the original author's credit and licence: Shadertoy shaders are CC BY-NC-SA 3.0 unless the author says otherwise.

Shaders with buffers come in as a Shadertoy JSON export (the format the Shadertoy API returns, with `renderpass` listing Common, Buffers A to D and Image). Import the `.json` file with **Import preset** in the scene library, or load or paste it in the ISF shader layer. Each buffer becomes a render pass that keeps its last frame in a half-float texture at the output size, so feedback, particle and fluid shaders work. Each pass's channels follow the export: a buffer reads that buffer, music and microphone channels read the audio spectrum, webcam, video and texture channels read the layer below, and keyboard or empty channels read black. Filter, wrap and flip settings are not applied, cubemaps and the Sound pass are not supported, and `iMouse` stays at zero. The import report lists what changed.

## Eidolarium into OBS, Zoom, streams and NDI

Eidolarium can send NDI, Spout and Syphon and act as a camera itself through the launcher; see [Sharing the picture with other video software](integrations.md#sharing-the-picture-with-other-video-software). It can also [stream](#live-streaming) without OBS. OBS works too, without installing anything in Eidolarium:

1. Open a projector window (**O**) or use **Present here** in a browser window without fullscreen.
2. In OBS, add a **Window Capture** (macOS: *macOS Screen Capture* with the window) of that projector window. Crop the title bar if needed.
3. To use Eidolarium in **Zoom, Teams or Meet**, press **Start Virtual Camera** in OBS and choose *OBS Virtual Camera* in the call.
4. For **NDI**, install the DistroAV (formerly obs-ndi) plug-in and enable *NDI Main Output* in OBS. Resolume, vMix, TouchDesigner and other NDI apps on the network can then receive Eidolarium.
5. For **Syphon** (macOS) or **Spout** (Windows), use the Syphon or Spout plug-ins for OBS the same way.

A browser source in OBS pointing at `http://127.0.0.1:4863/output.html` does not work on its own, because projector windows are fed by the studio tab. Window capture is the reliable route.

## Remote control, lights and projectors

OSC, a REST API, a phone and tablet remote, DMX lights over Art-Net or sACN, and PJ-Link projector control are described in [Remote control, lights and projectors](control-bridge.md).

## Music videos, GIFs and the cue timeline

- **Music video.** In the Scene workshop's **Animation render queue**, choose a song and **Queue music video**. The composition is rendered frame by frame while the song is analysed at exactly the same moments, then saved as one WebM file with the sound. A slow computer gives the same result as a fast one. It needs a browser with WebCodecs encoding, such as Chrome or Edge. [Workshop](workshop.md)
- **Animated GIFs and image sequences.** A media layer's **Animated GIF or image sequence** button turns an animated GIF, WebP or PNG, or a set of numbered stills, into a local clip that loops, trims and changes speed like video. [Media layers](media-lab.md)
- **Cue timeline.** The Cue list shows every cue as a block on a timeline. Click to jump, double-click to take a cue, and drag a cue's right edge to change its hold. **Line up with a song** draws a song's waveform underneath. [Cue list](cue-performance.md)

## Not built yet

Waveforms and cue points from DJ players are not built in. Track titles are. NDI video comes in as a live video layer. Ableton Link, Pro DJ Link, NDI, Spout and Syphon output and camera person effects are in [Tempo sync, video sharing and camera effects](integrations.md).

## Overlays

The **Overlays** panel on the Live stage puts graphics over any look, after the master effects. They are saved with the show, and each fades in and out with its own **On** button.

- **Text**: one or more lines, all at once, one after the other, or running along as a ticker. Languages written from right to left run the other way.
- **Clock** and **Countdown**: to a time of day or a date, with a text to show at zero. A clock can show the time of another place, such as `Asia/Tokyo`, in 12 or 24 hours.
- **Shown on** puts a text, a clock or a countdown on a board: a flip clock, a departures board whose cards clatter to the next words, seven segments, a panel of lamps, or glowing number tubes. A clock can also have hands. A ticker always runs in plain letters.
- **Logo or flyers**: PNG, JPEG, WebP or SVG. Several pictures become a slideshow.
- **Vector animation (Lottie)**: a `.json` or `.lottie` file, over and over, there and back, or once. Its colours and words can be changed.
- **QR code**: any link, up to 213 characters, or the address of the phone remote.
- **Live code**: the shader or [chained code](shaders-and-simulation.md#live-code-in-short-chains) being edited in the Workshop, following the caret, or [recorded typing](shaders-and-simulation.md#record-the-typing-and-play-it-back) played back with a scene.
- **Lower third** and **Scoreboard**: a name with a line under it, and two teams with scores you change from the list.
- **Captions**: see [Captions](#captions).
- **Karaoke**: the words, the notes and the points, see [Karaoke](#karaoke).
- **Chat of the stream**: see [The chat of your stream takes part](#the-chat-of-your-stream-takes-part).
- **Vote of the audience** and **Photos and messages of guests**: see [The audience joins in](#the-audience-joins-in).
- **Prize wheel or raffle**: see [Prize draws](#prize-draws).
- **Breathing guide**: a circle, a flower, a ring or a wave that grows while everybody breathes in and shrinks while they breathe out. Choose a pace or type your own seconds, and change the words. The controls can follow it: pick *Breathing guide* as the source of an LFO or a mapping, and the light and the picture breathe along. It is a calm pace for a room, not medical advice, and nobody should hold their breath longer than feels good.
- **Notes being played**: what you play on the MIDI input chosen under *MIDI controller*, or the notes of a MIDI file, or both. Styles: falling bars and a keyboard, bars rising from a keyboard, piano roll, rings, bursts, a circle of the twelve notes with lines between those of a chord, a picture of your own for each key, or the keyboard alone. Colours go by note, by channel or track, by how hard you play, or are all the same. A file starts when you switch the overlay on, or runs with the song that plays, using the clock chosen for the lyrics.
- **Cover art of the track**: the cover of the track in *Now playing*, as a square, a circle, a turning record or CD, a record half out of its sleeve, or blurred across the whole picture with the cover in front.
- **Keys and controls being pressed**: keyboard shortcuts, notes and knobs as key caps, for lessons and streams. What you type into a field is never shown.

**Letters that stand out.** *Outline*, *Glow* and *Shadow* make words readable over a busy picture, or turn them into neon. Each has its own colour, and their sizes are a share of the letters' height, so they grow with the text. A shadow is soft all round, falls to one side at an angle you choose, or is left out. **Turned** tilts any overlay around its place, and a cue can turn it as it glides (see below).

**Comes in** and **Goes out** set how an overlay arrives and leaves: a fade, or flying in, bouncing, wiping, opening from the middle, growing, slamming down, spinning, turning like a card, switching on like an old television, flickering like neon, in slices, in tiles, in blinds, or melting. *Fade* sets how long that takes.

**Hit** throws an overlay on for a moment and takes it off again by itself, on its own button, with the key **Shift+O** (*Throw the logo on for a moment*, which MIDI and the controller pages can use too), with the cue send `overlay Sponsor logo hit`, or over OSC with `/eidolarium/overlay/1/hit`. The key throws the first logo, or every overlay with **Thrown by the Logo hit key** on. For a logo, **A hit burns it into MilkDrop presets** also draws it into the preset that is running, which then pulls it apart. Presets that need the second MilkDrop player show only the overlay.

Any text can hold `{title}`, `{artist}`, `{album}` (the track in *Now playing*), `{scene}`, `{cue}`, `{show}`, `{bpm}`, `{time}` and `{winner}` (of the last prize draw).

**Overlays that glide between looks.** Put the overlays where you want them, open the options of a cue and press **Keep the overlays as they are now** beside *Overlays glide to*. Do the same for another cue with the overlays somewhere else. When a cue is taken, each overlay that is on travels from where it is to its place in that cue, and changes its size, colour, tilt and opacity on the way; the others fade in or out. It takes as long as the fade of the cue, or the seconds you type, and moves smoothly, evenly, a little too far and back, springy or bouncing. **Try it** plays the move without taking the cue, and **Let go** makes the cue leave the overlays alone.

A cue switches an overlay with the send `overlay Sponsor logo on` (or `off`). Over OSC, `/eidolarium/overlay/1 1` switches the first overlay on, and `/eidolarium/overlay/1/text "Hello"` changes its text (`title`, `subtitle`, `home`, `away`, `homeScore` and `awayScore` work the same way).

## Prize draws

Add the overlay **Prize wheel or raffle** and press **Spin** in its row. The wheel comes onto the picture if it is off, turns for as long as you set, and stops on the winner. *Looks like* changes the wheel to names running past, which suits long lists.

- **A list of names**: type names or prizes, one per line. `Ben x 3` gives Ben three chances.
- **Guests, from their phones**: press **Let guests join**, and the [guest page](#the-audience-joins-in) shows *Take part*. Each phone gets one number, and the phone that wins says so. The limit for one network address in the settings counts here too. The picture shows numbers. Turn on **Show their names** only after looking through the list, where you can also remove people. The list is kept until the launcher stops.
- **Whoever wins leaves the list** draws several prizes without the same winner twice. **Put the winners back** starts over.
- **And then** does something when the winner is known, such as `cue 3` or `text {winner} wins for 10 s`.

The winner is chosen by the secure random numbers of the browser before the wheel turns, and everybody has the chance their entry says, however the wheel looks. A cue spins it with the send `overlay Prize wheel or raffle spin` (the name of the overlay), and OSC with `/eidolarium/overlay/1/spin`. Whether a raffle is allowed, and under which rules, depends on where you are.

## The audience joins in

Guests can vote, send photos and messages, ask for songs and cheer from their own phones. They need no app and no account, only a phone on the same network as this computer.

1. Turn on **Guest page** under *Settings › Guest page*, and choose what guests may do. Give the page a heading if you like.
2. Put the address on the screen: add a **QR code** under *Overlays*, open **Edit** and click the address that ends in the guest page's port (4866).
3. Watch **Audience** on the Live stage. It shows how many phones have the page open.

The guest page has an address of its own and cannot run the show, open the phone remote or see your files.

**Votes.** Type a question and two to eight choices, then press **Start the vote**. Beside each choice you can write what it does when it wins:

| Write | What happens |
| --- | --- |
| `cue 3` | Cue 3 is taken |
| `song 2` | The second song starts |
| `column 4` | Clip column 4 starts |
| `clip 2 5` | The clip in layer 2, slot 5 starts |
| `mood 2 for 5 s` | Mood 2 from the Performance panel lies over the picture for five seconds. Its name works too |
| `do` and an action | An action runs, such as `do Random scene` or `do Throw the logo on for a moment`. The names are those under *Settings › Keyboard shortcuts* |
| `scene` and a name | That look comes on |
| `text` and some words | The words appear on the picture. Add `for 8 s` to take them away again |

*Next four cues* and *Songs* fill in the choices for you. A vote ends after the seconds you set, or by hand. If two choices have the same number of votes, chance decides. If nobody votes, nothing happens. **Ask again after 10 s** starts the same vote once more, so the audience can keep steering. Turn off **Show the count while it runs** to keep the result a surprise. The vote is saved with the show. Every phone has one vote and can change it until the end.

**Photos and messages.** What guests send waits under *Waiting for you*. Press **Show** to let it through or **Delete** to remove it. Nothing appears on the picture before you press Show. Song wishes appear in the same list, for you only.

**On the picture.** Add these under *Overlays*:

- **Vote of the audience**: the question, the choices with their share, and the seconds left.
- **Photos and messages of guests**: a grid, one at a time, or a moving row.

**Cheering.** With **Guests may cheer** on, the page has a big button. Add *Cheering of the audience* under *Live data* and link any control to it: the harder the room taps, the further the control moves.

**Phones as lights.** With **Guests may use their phone as a light** on, the page offers *Light up my phone*. The whole screen then takes part in one light show, in step on every phone. Open *Phones as lights* in **Audience**, choose a look and up to four colours, and tick **Light up the phones**.

- The looks are one colour, a pulse or a flash on the beat, groups that swap colours, a wave through the room, a sparkle and a rainbow. They follow the tempo of the Live stage, and blackout and the master dimmer.
- The colours can also come from the picture or from the cover art.
- Name the blocks of the room in order, such as *Left, Middle, Right*, and guests choose where they stand. The wave then runs from the first block to the last. Without blocks every phone takes a place by chance.
- **Flash once** lights every phone for a moment.
- A cue sends `phones wave #ff2d55 #2d7dff`, `phones hit`, `phones picture`, `phones on` or `phones off`.

No look flashes more than three times a second. The page tells guests that it may flash; say so in the room as well. Phones switch their screens off after a while unless the page is opened over https, so ask guests to set a longer screen timeout. The page uses the screen, not the camera light.

What guests send is kept in the `guests` folder of Eidolarium's data folder, so it survives a restart. **Delete everything guests sent** removes it all. Phones make photos smaller before they send them, which also removes the place and time stored in the file. Tell your guests that photos may be shown, and ask before you use them elsewhere.

If all phones reach this computer through one router or proxy, set **Votes from one network address** to 0. Otherwise only the first ten can vote.

## Captions

The **Captions** panel on the Live stage puts what is said, sung or read on the picture and on people's phones, also in other languages.

1. Choose what to caption: **What is said into the microphone**, **The teleprompter's script** (a line appears as the speaker reaches it), or **Lyrics and text lines**, which also suits surtitles.
2. Under *Also in*, type up to six languages, such as `nl, de, fr`.
3. Tick **Captions**. They never start by themselves when you open a show.

**On the picture.** Add a **Captions** overlay. Each one has its own language, so two languages can stand side by side. In a text overlay, `{caption}` is the latest line and `{caption_nl}` its translation.

**On phones.** Turn on **Guests may read the captions on their phone** under *Settings › Guest page*. The guest page then has a button *Read the captions*: large white letters on black, with a choice of language and size. The phone's own language is chosen first.

**Translations** come from one of these:

- **The browser, on this computer**: the translator of a recent Chrome or Edge. Press **Get the languages** once; the browser then fetches them, and the text stays on this computer.
- **The language model in Settings**: any server you set up under *AI assistants*. The text is sent to it.
- **Only my own translations**: for a script or lyrics you can write each translation yourself, line for line. Your own lines always win, and the others fill the gaps.

Speech recognition works in Chrome and Edge and makes mistakes, and so do translations. Use your own translation where every word matters. *Settings › Speech recognition* sets the language, and keeps the sound on this computer if you want that.

## Karaoke

The **Karaoke** panel on the Live stage holds a songbook, a queue of singers and the song that is on.

1. Press **Open songs…** and choose songs of your own. Eidolarium brings none. Or press **Add a folder…** (Chrome and Edge) for a whole collection: the songs stay where they are, and only the list is kept.
2. Press **Add the overlay**, so that the words are on the picture.
3. Type who sings, look the song up and press **Add**. Then press **Start the next singer**.

| Kind of song | Files |
| --- | --- |
| CD+G | A `.cdg` with an `.mp3` of the same name, or both in one `.zip` |
| UltraStar | A `.txt` with the sound it names, and its video if you have it. Duets show both voices |
| Words with times | An `.lrc` with the sound of the same name |

**The queue.** With **Everyone once before anyone again**, a new singer comes before somebody's second song. **First** puts a singer at the front. **Announce the next** shows who is up before the song begins. After a song the picture says who is next, and with a number of seconds under *How it works* the next song starts by itself. The queue is kept in this browser.

**While somebody sings**, change the **Key** in half steps, the **Speed** without the key, and **Voice on the record**. That last one takes away what is in the middle of the stereo picture, above the bass. It works well on many studio recordings, badly on some, and not at all in mono. [Splitting the song](#audio-input) gives a cleaner result.

**Points.** Tick **Points for singing the right notes** and choose one or two microphones. This works for UltraStar songs, because only those have the notes. The octave does not matter. If the picture hears you too early or too late, change **Sound arrives late by**. The microphones are only listened to; send them to the speakers with your mixer.

**From phones.** Turn on **Guests may ask for songs** under *Settings › Guest page*. While a guest types, the songs you have come up. A wish that names one of them goes straight into the queue; any other waits for you in **Audience**.

Playing music for an audience usually needs a licence, for karaoke too.

## Sounds from code and pictures

The **Sounds** panel on the Live stage makes sound itself, in three ways that can play together. They share one **Level** and one output (**Play through**). **Let the visuals listen** makes them the audio input, so that every look moves to them. Nothing starts by itself when a show opens.

**Music written as code.** Write patterns, press **Play** or **Ctrl+Enter**, and change them while they play: the new version takes over without a gap, and a mistake leaves the old one playing and names its line. **Ctrl+.** stops. A show keeps up to 24 tunes, and *An example…* adds one to learn from.

```
setcpm(30)
$: s("bd*4, [~ cp]*2, hh*8")
$: note("<c2 eb2>*8").sound("sawtooth").lpf(sine.range(200, 1800).slow(4))
$: n("0 [2 4] <7 5>").scale("C4:minor").sound("sine").delay(.4)
```

| In a pattern | Means |
| --- | --- |
| `a b c` | Steps that share one cycle, a bar of four beats |
| `[a b]` | Steps that share one step |
| `<a b c>` | One of them each cycle, in turn |
| `a*2`, `a/2` | Twice as fast, half as fast |
| `a!3`, `a@3`, `a _` | Three times, three steps long, one step longer |
| `~` or `-` | A rest |
| `a, b` | Both at once |
| `a?`, `a \| b` | Only sometimes, one of them by chance |
| `bd(3,8)` | Three hits spread evenly over eight steps |
| `{a b c}%4` | Four steps of the list in each cycle |
| `0 .. 7` | All the numbers from 0 to 7 |

Each line that starts with `$:` is a voice, and `_$:` makes it silent. Start a sound with `s`, `note`, `n` with `scale`, or `chord`. Change a pattern with `fast`, `slow`, `rev`, `ply`, `iter`, `every`, `lastOf`, `off`, `jux`, `echo`, `chunk`, `struct`, `mask`, `euclid`, `sometimes`, `degradeBy`, `add` and `transpose`. Shape the sound with `gain`, `pan`, `attack`, `decay`, `sustain`, `release`, `lpf`, `lpq`, `lpenv`, `hpf`, `bpf`, `fm`, `fmh`, `vib`, `detune`, `penv`, `shape`, `crush`, `delay`, `delaytime`, `delayfeedback`, `room` and `size`. Any setting can be a pattern, or move with `sine`, `saw`, `tri`, `square`, `rand` or `perlin` and `.range(low, high)`. The notation follows the one live coders know from Tidal and Strudel, but this is a smaller language of its own: code from there may need changes.

**Add sound files…** gives your own sounds a name to use, such as `s("mykick")`. With **Follow the tempo of the show** a cycle is four beats of the tempo row; `setcpm(30)` gives a tune a tempo of its own. The notes show in the **Notes being played** overlay, and the code in the **Live code** overlay. **Save as a sound file** writes as many cycles as you choose to a WAV file.

**Pictures you can hear.** A line crosses the picture and plays it: up is high, bright is loud, red sounds left and blue right. It reads what is on the screen now, or a picture you choose. The line can go across, down, there and back or round like a radar, in seconds or in beats. Notes can keep to a scale. *Plucks what it meets* plays notes that die away, *The whole picture at once* makes a chord that changes with the picture, and *A line of the picture is the wave* uses the brightness along the line as the shape of the sound. **Only while I hold keys** turns the picture into an instrument for a MIDI keyboard or the keys in the panel. **Dark parts sound** suits drawings on white paper. **Save as a sound file** writes one crossing as a WAV file; its spectrogram shows the picture again.

**Sound from a shader.** Write `vec2 mainSound(int samp, float time)` in GLSL, as in the Sound tab of Shadertoy. `iNote` holds the pitch in Hz and `iBpm` the tempo.

Cues start and stop them with the sends `sounds music Intro` (the name of a tune), `sounds music off`, `sounds picture on`, `sounds shader on` and `sounds off`. Shortcuts for the music and the picture can be set under **Settings › Keyboard**.

## The chat of your stream takes part

People who watch your stream at home can vote, send words to the picture and set things off from the Twitch or YouTube chat. Turn on **Read the chat** under *Settings › Stream chat*.

- **Twitch**: enter the name of your channel. You need no sign-in.
- **YouTube**: enter the address of the live stream and an API key. The key is free: make one in the [Google Cloud console](https://console.cloud.google.com/apis/credentials) and turn on *YouTube Data API v3* for it. The stream must be public. A key has an allowance for each day; if a long stream uses it up, raise **Ask YouTube every**.

Then open **Stream chat** in **Audience** on the Live stage. It says whether the chat is being read and shows the latest messages.

**Votes.** While a vote runs, people write the number of a choice (`2`) or its name. Everybody has one vote and can change it. Votes from the chat and from the guest page count together. The guest page does not have to be on.

**Words on the picture.** `!say Hello from home` sends a message to **Audience**, where it waits until you press **Show**. You can also let messages go straight to the picture. They appear in the overlay *Photos and messages of guests*. `!song` and a title sends a song wish, when you allow it. Everybody can send one every 20 seconds.

**Rules.** Press **Add a rule** and choose what sets it off: a word at the start of a message, channel points, bits, a Super Chat, a subscription or a raid. Beside *Does*, write any of the things in the table of votes above. You can use `{name}`, `{text}` (what follows the word) and `{amount}`:

| When | Does | What people see |
| --- | --- | --- |
| Somebody writes `!look` | `scene {text}` | `!look Orbital Loom` brings that look on |
| At least 100 bits are cheered | `mood 1 for 8 s` | The picture changes for eight seconds |
| A raid arrives | `text Welcome, {name}! for 10 s` | A greeting |

- A rule rests for the seconds you set before it runs again, so the chat cannot flood the show. **Who** limits it to subscribers or moderators.
- **Try** runs a rule once without the chat.
- Twitch only tells about a reward for channel points when the reward asks for text. Switch on *Require Viewer to Enter Text* for it. Spend points on it once, then press **Use the last one** to tie the rule to that reward.
- The chat can never choose an action by itself: `do {text}` is refused.

**On the picture.** The overlay **Chat of the stream** shows the messages with each name in its colour, or only bits, points, Super Chats and subscriptions. Messages that your moderators remove disappear here as well.

**As a control.** Add *How busy the stream's chat is* under *Live data* to let the picture move with it, in messages a minute.

Eidolarium only reads the chat. It never writes in it.

## Touch painting

**Touch painting** on the Live stage lays paint over the program. Tick **Paint over the program**, then paint on the pad with a mouse, a pen or your fingers, several at once if the screen can. The remote has the same pad under **Paint**: open the remote on a tablet, tick **Painting on in the studio** and press **Large pad**. A pen's pressure sets how thick the stroke is.

- **Marbling** keeps crisp ink that later strokes drag into swirls. **Watercolour** bleeds into the paper and gathers at its rims. **Growth** spreads coral out from your strokes. **Smoke** rises, curls and is gone after 12 seconds at the latest.
- **Flow** is how far the paint moves or grows, **Moved by the music** lets bass and beats stir it, and **Gone after** says how long a stroke lasts; 0 keeps it until you press **Clear**.
- Five colours, the brush size, the opacity and how the paint lies on the picture (over it, screen, add, multiply, difference) are saved with the show. The painting itself is not, and it is switched off when a show opens.
- The paint is part of the program, so projectors, the recorder and streams get it. Text and overlays lie on top of it. It is drawn 540 pixels high and enlarged, which its soft movement hides on large outputs.
- Programs can paint too: `{"type":"paint","points":[[1,0.2,0.5,0.5,0,1],[1,0.6,0.4,0.5,0,0]]}` over REST draws a line. Each point is a stroke number, x and y from 0 to 1 (y downwards), pressure, colour 0 to 4, and 1 where the stroke begins. `{"type":"paint","on":true}` and `{"type":"paint","clear":true}` switch it on and wipe it.

## Play by hand

**Play by hand** on the Live stage turns the picture into an instrument. Nothing in it waits for the beat: it starts when you touch, lasts as long as you hold and goes where you move. Tick **Play over the program**, then play on the pad with a mouse, a pen or several fingers.

**What you play.** Twelve instruments are ready to use; press one, then change anything about it. **What you play** has 16 emitters (ribbon, brush, rings, petals, spiral, beams, sparks, fountain, bubbles, comets, threads, lightning, shapes, lattice, branches and strings) and five tools that take hold of the picture itself: push it, comb it, stir it, blow it up or draw it together. Type a name and press **Save** to keep your own instrument with the show.

- **Length** is how long a stroke stays, from a blink to for good.
- **Comes in over** and **Rings on for** are how it begins and how long it lasts after you let go. **Weight** makes it swing behind your hand, and **Throw** lets it fly on.
- **Where it goes** lets it circle, draw a figure of eight, wander, bounce or go round the middle by itself while you hold it.
- **What happens to it afterwards** scrolls, pulls in, pushes out or twists everything you have played. For a painting that never ends, choose **Endless scroll**: a brush whose paint moves on and comes back in on the other side.
- **Picture springs back in** and **Picture wobbles** are for the picture tools. With 0 seconds the picture stays as you pulled it.
- **Your hand also moves** gives the left and right and the up and down of your hand to other controls, such as the zoom or the hue. When you let go they go back, swing back or stay.
- **Moved by the music** is 0 to start with. Turn it up if hits should also push what you play.

**Ways to play**

- **Play from the keyboard**: the three rows of letters lie over the picture as they lie on the keyboard. 1 to 0 choose an instrument, Space holds, Esc ends it. The studio's shortcuts on those keys wait meanwhile.
- **Play from MIDI notes** (at the bottom of the panel): low notes lie on the left, hard ones higher up. Pitch bend, aftertouch, the pedal and MPE controllers work too. A note you have linked to a control keeps that job.
- **A tablet or phone**: open the remote, tick **Playing on in the studio** under **Play by hand** and press **Large pad**. It has the instruments, the loop and the main sliders. If the connection drops, the studio lets go after three seconds.
- **Keep them playing**: each touch leaves an emitter that plays by itself, up to 24, each with the settings it was made with. Drag one to move it and tap it to take it away.
- **Record a loop**, play, and press **Close the loop**: it repeats exactly what you did, as long as it was, up to ten minutes. Up to eight loops run side by side, each at its own length, and **Speed of the loops** slows or hurries them all.

**Let other things follow your hand.** LFO shapes *Follow hand* and the sources under **Drive a control from** use where your hand is, how fast it moves, how hard it presses and how many notes are down. An LFO can also start again on each note you play.

Emitters, loops and your own instruments are saved with the show; the controls are kept on this computer. Playing is always off when a show opens. What you play is part of the program, so projectors, the recorder and streams get it. The flash limiter still has the last word.

Programs can play too: `{"type":"play","points":[[1,0.2,0.5,0.5,0,1]]}` over REST puts a finger down. Each point is a finger number, x and y from 0 to 1 (y downwards), pressure, 0, and 1 where it lands, 0 where it moves or 2 where it lifts. `on`, `clear`, `record` and `hold` (true or false) and `instrument` (counted from 0) work the same way.

## Live data

**Live data** on the Live stage brings in numbers and words from outside: the weather, air quality, the height of the sun, the time of day, a heartbeat or brain waves, a JSON web address, an MQTT topic, an OSC address, or a value a script sets.

Give each source a short name, then use it in three ways:

- **On screen:** write `{name}` in any overlay.
- **On a control:** in the mapping card, choose the source under **Drive a control from**, press **Link to a control** and click the control. **Control at its lowest at** and **at its highest at** set the range; swap them to turn it round. Linked to a button, it presses the button as the value passes halfway.
- **In a script:** read `data.name`, or react with `on('data', 'name', …)`.

For JSON, **Value inside JSON** says where to look, such as `main.temp` or `list[0].name`. Some sites do not let web pages read them (CORS); those cannot be used directly. Weather and air quality come from Open-Meteo.com, which gets the place rounded to about 1 km. It is free for non-commercial use.

### Heartbeat and brain waves

Choose **Heartbeat and brain waves**, press **Add**, pick a **Device** and press **Connect**. The heart rate, each heartbeat, how much the gaps between beats differ, focus, calm, blinks and the five kinds of brain waves can then drive any control. Linked to a button, **Each heartbeat** presses it on every beat. **The heart sets the tempo** makes the show's tempo follow the heart rate. Up to four people can take part, each with their own devices.

- **Heart rate strap or watch:** any that offers the standard Bluetooth heart rate, such as most chest straps, and watches when they share their heart rate. A strap says how fast the heart beats, not the exact moment, so the beat keeps the pace but can fall between the real beats.
- **Muse headband:** the brain waves, and the pulse where the headband has a light for it. The newest Muse S Athena speaks another language and does not work.
- **OpenBCI Cyton** (its USB dongle) and **Ganglion**: put the first two electrodes on the forehead for blinks.
- **NeuroSky headset:** pair it with the computer first, then choose its serial port.
- **Fingertip on the camera:** cover the whole lens with a fingertip against a bright light and hold still for some seconds. With a phone as the camera, use its back camera.

Bluetooth and serial devices need Chrome or Edge on a secure page. Other headsets can send their numbers as OSC; use an **OSC address** source for those. Focus is the share of beta waves among theta, alpha and beta, and calm the share of alpha; NeuroSky headsets work out their own. These are for show, not for health. Readings stay on this computer and are not saved with the show. This was tested with stand-in devices, not with real ones.

MQTT needs the launcher and the broker's address in **Settings > Live data (MQTT)**. Set **Encryption** there for a broker that uses TLS, usually on port 8883. A cue can send a message too: type `mqtt home/lamp ON` among the messages it sends.

## Scripts

**Scripts** are small JavaScript programs saved with the show. They react to cues, scenes, beats, bars, drum hits, drops and live data, run timers, and work the studio with the same commands a phone remote has. Start from an example and open **Help** in the panel for all the words.

```js
// New look every 16 bars
let bars = 0;
on('bar', () => {
  bars++;
  if (bars % 16 === 0) go();
});
```

A script runs apart from the studio. It cannot reach the network, your files, or your saved shows, except by sending the messages a cue can send. One that hangs is stopped. **Start with the show** only works on a computer where somebody has pressed **Run** on exactly that script before, so a show from someone else never starts code by itself.

## The camera and the microphone as live data

Two kinds of live data watch and listen. Add **What the camera sees** under Live data and press **Turn on the camera** (it uses the default camera). It can watch for:

- **movement** in a zone, or **how much of the zone is covered**: a hand on a wall, someone in a doorway. The zone is set in % of the picture;
- **moving shapes**: how many, and where the first one is. A shape keeps its place in line while it moves;
- **hands**: how many, where, how far thumb and finger are apart, and **hand signs** such as an open hand, a fist, a thumb up or a V;
- **the face**: where the eyes look, eyes shut, the way the head turns, nods or tilts, mouth open, a smile, and raised eyebrows. The camera tells roughly where someone looks, not the exact spot; set the lowest and highest value to how far you look;
- **things**, such as cups, bottles, people or balls: how many are in view;
- **QR codes**: the text of the code, or on and off for one particular code;
- **printed text**: what a sign, a ticket or a held-up sheet says, inside a zone you choose, or on and off for a word. Put `{name}` in a text overlay to show it. It reads Latin letters without most accents, once or twice a second; large, straight, well-lit text works best and handwriting does not.

Link a source to a button, such as Next cue, and it presses the button as the value passes halfway. All of this runs on your computer and nothing is sent away. Hands, faces and things are heavier than the rest.

**What is said (captions)** puts speech in a text overlay: write its name, such as `{speech}`, in the overlay. It uses the speech recognition of the browser, which Chrome runs on Google's servers unless **Recognise on this computer** is on under *Settings › Speech recognition*. It does not work in Firefox.
