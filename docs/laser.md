# Laser projectors

Settings › Laser draws lines with a show laser: outlines of the running picture, a text, a
shape, an ILDA file or a test pattern. The picture of the output in the panel is live
before anything is connected, so a drawing can be set up without any light.

**Laser light can blind, also as a reflection.** The studio does not measure the light and
nothing in it makes a beam safe to look at. Do not aim at an audience with it. Keep the
projector's own key switch and emergency stop within reach, mask the beam at the
projector, and follow the rules of the place you are in.

## What was tested

The connections follow the makers' published protocols and were tested with programs that
stand in for the DACs, not with a real laser. Try yours at low light, aimed at a wall, with
nobody in the room, before you rely on it.

## Connecting

| DAC | How |
| --- | --- |
| Ether Dream | Network, through the launcher. **Find on the network** lists it. |
| IDN (ILDA Digital Network) | Network, through the launcher. |
| Helios | USB, straight from Chrome or Edge on a computer. |

FB4, ShowNET and LaserCube are not supported: their protocols are not published, or not
checked here.

## Arming and stopping

- No light leaves the projector until somebody presses **Arm the laser** and confirms that
  the beam path is clear. Arming is never saved. Cues, MIDI, OSC, the phone remote and AI
  assistants cannot arm it.
- While it is armed, **Stop the laser** stays at the top of every page. `Shift+L` does the
  same, and the `laserStop` action can be given to a MIDI button, a phone or a cue.
- Blackout, a fade to black and the master dimmer also act on the laser.
- When the studio sends nothing for a third of a second, the laser goes dark. After three
  seconds it is disarmed. A browser tab in the background sends nothing, so keep the
  studio in front. A full-screen projector window over the studio on the same display
  counts as in front of it: put it on another display.
- Closing or reloading the studio, a lost connection, and a change of address or speed
  disarm it.
- The light level starts at 20 percent. A network laser never goes above the level it was
  armed with.

A beam that stands still is turned off after two thousandths of a second, and so is a
picture too small to spread the light. Single beams and beam fans are left out for this
reason. These checks run in the page and again in the launcher. They lower the risk of a
burn from a fault in the drawing; they are not a safety device.

## Fitting it to the room

- **Corners and dark zones**: drag the four corners to fit a surface. The light stays off
  inside dark zones. The picture's outlines fill the corner area; **Corners in the
  picture's shape** keeps them undistorted.
- **Points a second**: stay at or under what the projector's mirrors are made for. Many
  are made for 20,000 to 30,000.
- **Colour delay**: choose the test pattern and change it until each line has one colour
  to its ends.
- When a drawing has too many lines to be steady, the shortest ones are left out, and the
  panel says how many.

**Save as an ILDA file** records ten seconds of the drawing for other laser programs.
