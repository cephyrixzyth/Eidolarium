# MIDI performance input

In **Live stage → MIDI controller**, click **Connect MIDI** and choose an input. The browser may show a permission prompt. Eidolarium requests plain MIDI input with System Exclusive disabled. Opening the studio or expanding the panel does not request access.

Each action has a **Learn** button. Choose Learn, then move the hardware control. For **Intensity**, **Scale**, **Motion** and **Hue**, move a continuous controller. Its 7-bit value maps directly from 0–127 to 0–1. For **Next cue**, **Previous cue**, **Blackout** and **Play / pause**, press a note pad or use a CC switch. The learning event assigns the control without performing the action.

A note triggers once on press. Note Off and Note On with velocity zero release it. A CC switch triggers when it crosses from below 64 to 64 or higher. Holding a pad or sending repeated high CC values does not repeat the action. Release the switch before its next press. Channel-mode messages such as All Notes Off clear relevant held notes and cannot become mappings.

Mappings include the selected input's browser device ID, the MIDI channel, message kind and control or note number. Learning an address for a new action transfers that address to the new mapping. **Clear** removes one assignment. Learning can be canceled. Mappings and the selected input are stored in the browser on this origin. An unavailable browser store leaves them active for the current session.

**Monitor incoming MIDI**, at the bottom of the panel, lists the last 40 messages from the selected input in words (for example *CC 7 = 100 · ch 1* or *Note 36 (C2) on, velocity 90 · ch 10*) with what each one did: the action or control it moved, *not mapped*, a Learn mapping on the Performance panel, or the clock and timecode readers. Repeated moves of one control within a quarter second fold into one line with a count. Use it to find which channel and number a controller sends, or why a pad does nothing. The list is only drawn while it is open.

**Disconnect MIDI** releases the input. After reconnecting within a session, the selected device resumes when its original ID reappears. Another device with a different ID needs its own selection and mappings. Reloading the studio always requires a new Connect click. A browser with Web MIDI support and a secure context such as localhost or HTTPS is required. [W3C Web MIDI API](https://www.w3.org/TR/webmidi/)

## Any source to any control (Performance panel)

The **Learn** button on the Performance panel links any button, slider, switch or menu in the studio, including Settings, to a MIDI knob, pad or key. The same panel's **Mappings** list is the mod matrix: every link in one place.

- **Drive a control from** an audio band (level, bass, mids, treble, sub, low mids, high mids, air, beat hits), one of the LFOs, your hand in [Play by hand](performing.md#play-by-hand), or a beat or bar ramp: pick the source, press **Link to a control…**, then click the control. One source can drive any number of controls. A button driven by a source presses once each time the source rises past the middle (for example **Beat hits** pressing *Next cue*); a switch turns on above the middle.
- **Shape** on each mapping sets **From** and **To** (the part of the control's travel the knob or source covers; From above To reverses it), **Invert**, a response **Curve** written in x (`x*x` eases in, `step(x, 0.5)` makes a switch, the same grammar as macro curves) and, for MIDI knobs, **Pick up (no jump)**: soft takeover, so a knob only takes over once it reaches the control's current value.
- **Knob**, for MIDI knobs, says what the hardware sends. *Normal* is a position from 0 to 127. *Fine, 14-bit* joins two controllers, the one you learned (0 to 31) and the one 32 above it, into 16,384 steps for slow, smooth fades. The three *Endless* kinds are for knobs without an end stop, which send how far they turned: pick the one that matches what the MIDI monitor shows when you turn the knob slowly both ways. **Each click** sets how far one step moves the control. An endless knob starts from where the control is, so nothing jumps; it steps through a menu one choice at a time, and turns a switch on or off.
- **Pages** let one bank of knobs do several jobs. **Add a page** turns what is mapped into the first page and opens a second, empty one, up to eight. Learn then maps for the page that is up, so the same knob can be intensity on one page and a clip layer's opacity on the next. Change pages with their buttons, with **Shift K**, or by learning a pad onto a page button; a mapping can also count on *Every page*. Each page can *come up with* a page of the studio, for example a Projection set that appears when you open Projection. Pads that mean nothing on the page go dark.
- **Follow the chosen clip layer**, under **Shape** for a mapping on a clip layer's opacity, blend, Stop or slots, lets one fader work on whichever layer you touched last (it has a mark beside its name). **Shift J** chooses the next layer. The settings of a clip already follow the clip you have open.
- A knob on a page, or one that follows a layer, always waits until it meets the control's value, so changing pages never makes anything jump.
- **Controller echo:** with *Light controller pads* on in Settings, knobs mapped to sliders send the slider's position back to the controller, so LED rings and motor faders follow changes made on screen, by an LFO or from a remote.

## Verification

Run `node --test tests/midi.test.mjs`. The tests use synthetic MIDI bytes and simulated browser ports. They cover input and channel isolation, learning, continuous values, press/release behavior, controller reset, reassignment, stored mapping validation, permission denial, hot-plug, late permission grants, stale port opens and disposal. Physical controller drivers, operating-system permission prompts, interactive latency and device-ID stability across OS restarts require an installation check.

A headless Chrome check mounted the Live stage with an emulated MIDI input. Connecting requested access once with `sysex: false`. A learned note changed the stage blackout state, and another Note On while held left that state unchanged. After reload, the page waited for Connect and restored the saved CC mapping and simulated device selection.

## Drive the cue list with a show clock

The selected input also accepts MIDI Time Code quarter frames. In **Cue list → Show clock**, set the show's start address and enable **Follow MIDI timecode**. MIDI Learn and the timecode reader share the port. [Show clock and cue positioning](cue-performance.md)
