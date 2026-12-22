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

**Save cue sheet** writes the list as a CSV file with songs, names, scenes, start times, lengths, fades, notes and the four live controls. Edit it in a spreadsheet and read it back with **Import markers**. A row whose *cue* number is in the current list keeps that cue's messages, jump and other settings, so you can reorder rows freely; rows without a number are new cues. *starts* and *timecode* (the address where the cue begins, at the rate in *Settings › Timecode*) are only for reading. Cells that make no sense are reported and skipped. **Undo** brings back the old list.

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
5. Set **Projectors on** to the minutes your projectors need. The ones saved under *Settings › Projectors (PJ-Link)* are switched on that long before a start with their shutters closed, opened at the start, and put in standby after closing. At 0 they are left alone.
6. Tick **Run the schedule on this computer**. The times are saved with the show, but this switch belongs to the computer, so opening the show elsewhere switches nothing on.

The line above the times lists what comes next. If the studio opens in the middle of a planned show, it starts at once. Keep the studio tab open and the computer awake; Eidolarium does not wake or shut down the computer. With several studio tabs, only the one in charge runs the schedule.

**Play log** records every cue with its start, end, song, scene and number of open outputs, as proof of play. It stays in this browser and keeps the last 50,000 entries. **Save CSV** writes it out.

## Undo cue list changes

**Undo** and **Redo** beside *Add current scene* step back and forward through the last 50 cue list changes: adding, removing, reordering, renaming, hold times, cue timing and transitions, and captured looks. On the Cue list page, **Ctrl+Z** (Cmd+Z on a Mac) undoes and **Ctrl+Shift+Z** or **Ctrl+Y** redoes. Inside a text box those keys undo your typing instead. Undo stops a running sequence, like any other change to the list. Opening a show starts a fresh history.

## Work on the timeline

The timeline above the cue rows draws each cue as a block as wide as its hold. The red line is the running position.

- Click inside a cue to jump to that moment. The sequence starts if it was stopped.
- Double-click a cue to take it from the beginning. With the timeline focused, the left and right arrow keys take the previous or next cue.
- Drag a cue's right edge to change its hold in whole seconds.
- **Line up with a song** draws an audio file's waveform under the cues so you can match holds to the music. The song is only drawn: choose it as the stage's audio input to hear it. **Zoom** sets the pixels per second.

## Locate a cue by show time

Open **Show clock** on the Cue list. Enter **Elapsed seconds** and click **Locate cue**. For a list with 20-second holds, 24.5 seconds takes the second cue at 4.5 seconds into its hold. Locations follow the displayed cue order. Entering a time beyond the final hold keeps the current cue.

To follow a DAW or other show controller, connect its MIDI input in **Live stage → MIDI controller**. Set **Show start timecode** to the address of the first cue, such as **01:00:00:00**, then enable **Follow timecode**. The show file saves the start address. The operator arms the input again after reopening a show.

The receiver reads forward and reverse MIDI quarter-frame sequences at 24, 25, 29.97 drop-frame and 30 fps. It compensates for the two frames used to transmit an address and follows cuts or relocates across midnight. Each valid address chooses the cue, updates its remaining time and locates the deck playhead. A stateful simulation keeps its own evolving particle or feedback history. If timecode stops, the cue timer holds its position while the artwork continues, or carries on first for the time set in *Settings › Timecode*. **Go**, **Cut next**, a manual take or **Locate cue** returns control to the operator.

A DAW can send quarter frames through a virtual MIDI input on the same computer. This workflow uses standard MIDI input messages. LTC from an audio input, Art-Net timecode and sending timecode are covered in the [performing guide](performing.md#timecode). MIDI full-frame SysEx messages are not read.
