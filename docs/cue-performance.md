# Running a cue list

Rehearse two looks on a single scene. In Live stage choose a preset, adjust its hue and intensity, then choose **Add current scene** in Cue list. Return to the stage, change the look and add it again. Each entry remembers its scene and the four live controls independently. To update an existing entry, press its pencil button, **Capture current live look into cue**. Its position and duration stay the same.

Download [Lantern Rehearsal](../examples/lantern-rehearsal.eidolarium.json) and choose **Open show** to try a four-cue, one-projector setup. The first two rows recall different looks from Orbital Loom. The third introduces Feedback Lantern and the fourth takes a factory fern. Hold Band entrance, then take the refrain on a gesture.

## Conduct a performance

Click the scene name in a cue row to give that look a performance name such as **House open** or **Encore**. The row shows its saved intensity, scale, motion and hue. Named looks also display the source scene. Capturing a new look keeps the cue name.

- **Run sequence** starts playback. **Go** advances using the selected crossfade. **Cut next** takes the next cue immediately and preserves the crossfade for the following take.
- **Hold cue** freezes the remaining cue time. The image, audio analysis and projection keep running. Take another cue while held to begin with its full hold time. **Resume timer** continues the current countdown.
- **Back** revisits the previous take. Press **Go** after Back to retrace the same sequence. The transport remembers the last 256 takes within the run. Stopping, choosing a new starting row, changing order or reordering/deleting a row starts a fresh history.
- Choose **Shuffle without repeats** to visit every row once per cycle. The first take of a new cycle also differs from the final take of the preceding one when the list has multiple entries. Each row counts separately, so you can deliberately include two looks from one scene.
- The saved show remembers the cue order mode, row order, each row's look and duration, and the crossfade. Opening it returns the transport to stopped. Shows saved before the playback-order control open in cue-list order.

For a dance performance, hold a cue during an improvised passage. Cut to the next look on the dancer’s gesture, then resume the timer for the timed section. On a mapped set, the output calibration stays with the virtual outputs throughout the sequence. [Projection calibration](projection-calibration.md)

## Decide what happens at the end

**Running order**, under the cue controls, sets how the whole list plays. It is saved with the show.

- **After the last cue:** start again from the top, stay on the last cue, or fade to black. **Go** starts a finished list again and brings the picture back up. *Repeat every cue until Go* plays the running cue over and over instead of moving on.
- **Start the list when the studio opens** is for unattended installs. It does nothing after a safe-mode start, or when another studio tab is already open.
- **Interlude every … minutes** plays one cue once every so many minutes of a running list, then goes back to the interrupted cue with the time it had left. If the studio crashes during an interlude it resumes the interrupted cue. **Go** ends an interlude early.
- **Attract cue after … minutes** takes a cue when nobody pressed a key, clicked, played a MIDI note or used the remote, and no sound came in. The next activity brings back what was on. It leaves a list that runs on its own timers alone, and a blackout or pause.

Three more settings are under each cue's gear button:

- **Plays › Together with the cue above** makes a group. When the cue above is taken, this one sends its messages too, after its own pre-wait. It keeps the look and takes no time in the list.
- **Plays › Only when called** leaves a cue out of the running order. Use it for interludes, attract looks and extras you start with their play button.
- **Then › Jump to cue …** now has **Jump this often**: 3 plays the loop three more times and then goes on. Jumps follow their target when you move cues.

## Run a setlist

Give the first cue of each song a name in **Starts the song** under its gear button. The song runs until the next cue that starts one, and every song appears as a button above the list. Then choose:

- **When the song ends:** go on, hold its last cue until Go, or repeat the song until Go.
- **Start on MIDI note:** a note from your DAW or a pad, on any channel, starts the song. It takes priority over a normal MIDI mapping of the same note.
- **Start timecode:** with **Follow timecode** on, the song plays from this address. As soon as one song has a start timecode, the show start timecode is no longer used.
- **Tempo** sets the studio's BPM when a cue is taken.

**Shift+Down** and **Shift+Up** step through the songs, and `/eidolarium/song/2` starts one over OSC. To start one when the track changes, choose **Cue named after the track** in the Now playing panel: a cue that starts a song goes by the song's name.

## Edit the list as a spreadsheet

**Export cue sheet** writes the list as a CSV file with songs, names, scenes, start times, lengths, fades, notes and the four live controls. Edit it in a spreadsheet and read it back with **Import markers**. A row whose *cue* number is in the current list keeps that cue's messages, jump and other settings, so you can reorder rows freely; rows without a number are new cues. *starts* and *timecode* (the address where the cue begins, at the rate in *Settings › Timecode*) are only for reading. Cells that make no sense are reported and skipped. **Undo** brings back the old list.

## Check every cue before the show

**Run-through check** loads each cue out of sight, the way the show will take it, and reports how long it takes to its first picture, how many of the next 30 frames came late, and stored clips that are missing on this computer. Copy the report as text or save it as JSON. Run it on the show computer, with the program size you will use. It measures loading and drawing, not how long a camera or a web address takes to answer.

The same check runs from a command line, for example before a venue's opening time. It exits with 0 when every cue is ready and 1 when one needs a look:

```
python launch.py --no-browser
node tools/run-through.cjs show.eidolarium.json --json report.json --gpu
```

It needs Playwright (`npm install playwright`). Without `--gpu` it draws on the processor, which is much slower than a show computer.

## Open and close on a schedule

**Schedule** on the Cue list runs an installation or venue without an operator.

1. Click **Add a time** for each opening and closing. Write a time such as `19:30`, or `sunrise`, `sunset`, `sunset+30` or `sunrise-15` (minutes). Press the days it applies to.
2. Choose what happens: start the show (or one song or cue, by name), take a cue, or close. Closing fades to black and stops the list.
3. For sunrise and sunset, enter the place in degrees; south and west are negative.
4. To follow a venue calendar, use **Import a calendar (ICS)**. Each event starts at its time and closes at its end. An event named like a song or cue plays that one, and any other name plays the whole list. Import the file again when the calendar changes.
5. Set **Projectors on** to the minutes your projectors need. The ones saved under *Settings › Projectors* are switched on that long before a start with their shutters closed, opened at the start, and put in standby after closing. At 0 they are left alone.
6. Tick **Run the schedule on this computer**. The times are saved with the show, but this switch belongs to the computer, so opening the show elsewhere switches nothing on.

The line above the times lists what comes next. If the studio opens in the middle of a planned show, it starts at once. Keep the studio tab open and the computer awake; Eidolarium does not wake or shut down the computer. With several studio tabs, only the one in charge runs the schedule.

**Play log** records every cue with its start, end, song, scene and number of open outputs, as proof of play. It stays in this browser and keeps the last 50,000 entries. **Save CSV** writes it out.

## Undo cue list changes

**Undo** and **Redo** beside *Add current scene* step back and forward through the last 50 cue list changes: adding, removing, reordering, renaming, hold times, cue timing and transitions, and captured looks. On the Cue list page, **Ctrl+Z** (Cmd+Z on a Mac) undoes and **Ctrl+Shift+Z** or **Ctrl+Y** redoes. Inside a text box those keys undo your typing instead. Undo stops a running sequence, like any other change to the list. Opening a show starts a fresh history. The steps are kept when you close the studio, so you can still undo after opening it again on the same browser. The same goes for the projection mapping and for the controls and settings on the Live stage.

## Work on the timeline

The timeline above the cue rows draws each cue as a block as wide as its hold. The red line is the running position.

- Click inside a cue to jump to that moment. The sequence starts if it was stopped.
- Double-click a cue to take it from the beginning. With the timeline focused, the left and right arrow keys take the previous or next cue.
- Drag a cue's right edge to change its hold in whole seconds, or in tenths once you have zoomed in to 30 pixels a second or more. The **Hold** box takes hundredths, such as 2.48.
- **Cut here** cuts a cue in two at the red line, or where you last clicked. The second half goes on from the same moment of the video or composition, with its automation.
- **Line up with a song** draws an audio file's waveform under the cues so you can match holds to the music. The song is only drawn: choose it as the stage's audio input to hear it. **Zoom** sets the pixels per second.

**Whole show** fits every cue into view, however long the list is.

### Put cues inside a cue

A nested timeline is a set of cues that plays inside one cue. Use it for a part that comes back, such as a chorus, or to keep a long show easy to read.

Open **Nested timelines**, set the first and last cue, give it a name and press **Put them in a timeline**. Those cues become one cue, as long as they were together. While it runs, the looks, messages, sounds and automation inside it follow its clock, and the show still counts it as one cue: **Go** moves on to the next cue in the list. Markers and waits inside a nested timeline are passed over.

- **Open** shows the timeline as a cue list of its own, to edit or to run by itself. **Back to the cue list** closes it. A cue that played it once through is given its new length.
- **Add to the list** plays the same timeline from another cue. A change to it changes both. **Copy** makes one to change on its own.
- Under a cue's gear button, **Shows** picks a timeline for a cue. If the hold is longer than the timeline, it starts again or stays on its last look, as you choose under **After its last cue**. **Unpack into the list** puts its cues back.
- A timeline can hold others, up to four deep.

### Cut videos together

Under **Nested timelines**, **Make a montage from videos…** puts one piece per video on a new timeline, one after the other without fades. Open it and use **Cut here**, the hold times, the arrows and the bin to trim and rearrange. **Look starts at**, under a piece's gear button, sets the moment of the video it starts from. The video files stay as they are, and each piece can have its own fade or transition. A piece shows at most the first ten minutes of a video.

### Automate a control

Choose a control under **Automate**. Its lane opens below the cues; the other lanes that have points show faintly behind it.

- Click the lane to add a point and drag to move it. Points snap to cue starts and, with an analysed song, to its beats. Hold **Alt** to place them freely.
- **Shift-drag** selects several points. Drag one to move them all, or use **Stronger**, **Weaker**, **Upside down**, **Backwards** and **Repeat after**.
- With one point selected, type its exact time and value. **To the next** sets the curve to the following point.
- **Add a point** puts one at the playhead with the value the control has now. **Delete** removes the selection.

A lane replaces the control's value while the list runs, and LFOs still move around it. Stopping the list returns the control to where it was. Points belong to the cue they stand in: move, copy or undo the cue and they go with it. If you shorten a cue, points past its end are kept and come back when it is long enough again.

### Markers

Double-click the ruler, or press **Add a marker**. Drag its flag to move it. A marker can also act when the show reaches it:

- **Wait for Go** holds the list there. **Go** carries on from the same moment.
- **Jump to a marker** goes to another marker, always or a set number of times. Use it to loop a section.
- **Stop the list** ends the sequence.

Markers do nothing while the show follows timecode, because the timecode decides the position.

### Build a show from a song

1. **Line up with a song** draws the song under the cues.
2. **Find beats and sections** reads its tempo, bars and the places where the music changes. This runs on your computer. It works best on music with a steady beat in four; check the result by ear.
3. **Mark the sections** adds markers, **Make a cue per section** cuts the cue list to the song, and **Save CSV** or **Save JSON** writes the times for other programs.
4. **Play it with the show** puts the song on cue 1, so it plays along.

## Play sounds with cues

Open the gear button of a cue and choose a **Sound** (WAV, MP3, M4A, FLAC or Ogg). Set its level, start point and fades, let it **Repeat**, or let it **Play on under the next cues** until it ends or another sound starts. The sound follows its cue: it pauses with the show, waits when the cue is held, and jumps when you click the timeline. A cue grouped with the one above plays its sound on top, and its play button works as a sound button.

Under **Cue sounds**, choose the audio output, and press **Let the visuals listen** to make the sounds the audio input. *Settings › Cues* has the overall level. Sounds are stored in this browser like video clips and travel in an exported show package.

## Locate a cue by show time

Open **Show clock** on the Cue list. Enter **Elapsed seconds** and click **Locate cue**. For a list with 20-second holds, 24.5 seconds takes the second cue at 4.5 seconds into its hold. Locations follow the displayed cue order. Entering a time beyond the final hold keeps the current cue.

To follow a DAW or other show controller, connect its MIDI input in **Live stage → MIDI controller**. Set **Show start timecode** to the address of the first cue, such as **01:00:00:00**, then enable **Follow timecode**. The show file saves the start address. The operator arms the input again after reopening a show.

The receiver reads forward and reverse MIDI quarter-frame sequences at 24, 25, 29.97 drop-frame and 30 fps. It compensates for the two frames used to transmit an address and follows cuts or relocates across midnight. Each valid address chooses the cue, updates its remaining time and locates the deck playhead. A stateful simulation keeps its own evolving particle or feedback history. If timecode stops, the cue timer holds its position while the artwork continues, or carries on first for the time set in *Settings › Timecode*. **Go**, **Cut next**, a manual take or **Locate cue** returns control to the operator.

A DAW can send quarter frames through a virtual MIDI input on the same computer. This workflow uses standard MIDI input messages. LTC from an audio input, Art-Net timecode and sending timecode are covered in the [performing guide](performing.md#timecode). MIDI full-frame SysEx messages are not read.
