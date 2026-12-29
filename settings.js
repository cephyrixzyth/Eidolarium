import { DROP_CHOICES, DROP_WHEN } from './drops.js';
import { SCENE_TAKES } from './ableton-scenes.js';
import { INTERFACE_LANGUAGES } from './interface-language.js';
import { WORD_MOVES } from './word-moves.js';
import { MOVEMENTS } from './body-movement.js';
import { FRAMINGS, SHAPES } from './second-picture.js';
import { SPLITTERS } from './song-split-ui.js';
import { OUT_RATES } from './timecode-out.js';
import { isFormat } from './legacy-names.js';
import { gamepadSettings } from './gamepad.js';
import { CLIP_TRIGGERS, CLIP_FITS, CLIP_ENDS } from './clip-layers.js';
import { accentWarning } from './contrast.js';
import { SCHEMES as NOTE_SCHEMES } from './music-tones.js';
import { DEFAULT_THEME, THEMES } from './themes.js';
import { TARGETS, XFADE_BLENDS, XFADE_CURVES } from './performance-model.js';
import { playItems } from './play-model.js';
import { WEIGHTINGS } from './audio-weighting.js';
import { AUTO_LEVELS } from './auto-level.js';
import { PRIORITY_OPTIONS } from './control-priority.js';
import { CLICK_PANS } from './metronome.js';
import { PICTURE_SIZES } from './picture-sizes.js';

// Studio preferences belong to this computer, not to a show file. They live in
// their own storage slot so show autosave, export and import never touch them.
export const SETTINGS_KEY = 'eidolarium.settings.v1';
const HOST = /^$|^[A-Za-z0-9.-]{1,120}$/;

const fits = [
  ['contain', 'Fit inside (letterbox)'],
  ['cover', 'Fill screen (crop edges)'],
  ['fill', 'Stretch to screen'],
];
const pages = [
  ['remember', 'Last page used'],
  ['stage', 'Live stage'],
  ['presets', 'Preset library'],
  ['workshop', 'Scene workshop'],
  ['cues', 'Cue list'],
  ['mapping', 'Projection'],
  ['venue', 'Plan'],
];

// Keyboard bindings use KeyboardEvent.code with an optional "Shift+" prefix, so
// they follow key position and work on any keyboard layout.
export const ACTIONS = [
  ['togglePlay', 'Pause or resume animation', 'Space'],
  ['blackout', 'Blackout', 'KeyB'],
  ['fadeBlack', 'Fade to black and back', 'KeyK'],
  ['freeze', 'Freeze frame', 'KeyZ'],
  ['present', 'Present on this screen', 'KeyP'],
  ['openOutput', 'Open projector window', 'KeyO'],
  ['pip', 'Floating preview window', 'KeyI'],
  ['miniMonitor', 'Show or hide mini monitor', 'KeyM'],
  ['nextCue', 'Go to next cue (crossfade)', 'ArrowRight'],
  ['cutCue', 'Cut to next cue', 'Shift+ArrowRight'],
  ['prevCue', 'Back to previous cue', 'ArrowLeft'],
  ['nextSong', 'Next song in the cue list', 'Shift+ArrowDown'],
  ['prevSong', 'Previous song in the cue list', 'Shift+ArrowUp'],
  ['nextScene', 'Next scene in library', 'Period'],
  ['prevScene', 'Previous scene in library', 'Comma'],
  ['randomScene', 'Random scene', 'KeyR'],
  ['speedUp', 'Speed up', 'BracketRight'],
  ['speedDown', 'Slow down', 'BracketLeft'],
  ['speedReset', 'Normal speed', 'Backslash'],
  ['dimUp', 'Master dimmer up', 'Equal'],
  ['dimDown', 'Master dimmer down', 'Minus'],
  ['tap', 'Tap tempo', 'KeyT'],
  ['autopilot', 'Autopilot on or off', 'KeyA'],
  ['strobe', 'Strobe on or off', 'KeyX'],
  ['xfadeAuto', 'Auto crossfade A ↔ B', 'KeyC'],
  ['swapAB', 'Take deck B live', 'Shift+KeyC'],
  ['learn', 'Learn mode for MIDI and keys', 'KeyL'],
  ['knobPage', 'Next controller page', 'Shift+KeyK'],
  ['nextLayer', 'Choose the next clip layer', 'Shift+KeyJ'],
  ['textNext', 'Show next text or lyric line', 'KeyN'],
  ['textPrev', 'Show previous text line', 'Shift+KeyN'],
  ['textClear', 'Hide text overlay', 'KeyH'],
  ['prompter', 'Start or stop the teleprompter', 'Shift+KeyP'],
  ['toneCode', 'Start or stop the music written as code', ''],
  ['pictureSound', 'Start or stop the sound of the picture', ''],
  ['logoHit', 'Throw the logo on for a moment', 'Shift+KeyO'],
  ['drop', 'Throw a drop effect over the picture', 'KeyD'],
  ['fxReset', 'Turn master effects off', 'Shift+KeyX'],
  ['hud', 'Show or hide performance HUD', 'Shift+KeyH'],
  ['laserStop', 'Stop the laser', 'Shift+KeyL'],
  ['still', 'Save program image', 'KeyS'],
  ['record', 'Start or stop recording', 'Shift+KeyR'],
  ['replay', 'Save the last seconds as a video', 'Shift+KeyS'],
  ['replayClip', 'Put the last seconds in a clip slot', 'Shift+KeyG'],
  ['settings', 'Open settings', 'Shift+Comma'],
  ['help', 'Show keyboard shortcuts', 'Shift+Slash'],
];

// What body control (camera pose) can move: a macro or any live control.
const BODY_TARGETS = [
  ['', 'Nothing'],
  ...Array.from({ length: 8 }, (_, i) => ['macro.' + (i + 1), 'Macro ' + (i + 1)]),
  ['control.intensity', 'Intensity'],
  ['control.scale', 'Scale'],
  ['control.motion', 'Motion'],
  ['control.hue', 'Hue shift'],
  ['playback.speed', 'Speed'],
  ['look.dimmer', 'Master dimmer'],
  ['look.hue', 'Hue rotate'],
  ['look.saturation', 'Saturation'],
  ['perf.crossfader', 'A/B crossfader'],
  ['strobe.rate', 'Strobe rate'],
];
// Gestures cannot open windows, go fullscreen or enter Learn (they need a click).
const BODY_BLOCKED = new Set(['present', 'openOutput', 'pip', 'learn', 'settings', 'help', 'record', 'replay', 'still']);
const BODY_ACTIONS = [['', 'Does nothing'], ...ACTIONS.filter(([id]) => !BODY_BLOCKED.has(id)).map(([id, label]) => [id, label])];

// Sections hidden in the Simple view (Settings › Interface › View).
export const ADVANCED_SECTIONS = ['hdr', 'alerts', 'fx', 'drops', 'play', 'text', 'analysis', 'strobe', 'failover', 'revisions', 'defaults', 'capture', 'gamepad', 'connections', 'guests', 'speech', 'chat', 'obs', 'timecode', 'video', 'stream', 'tall', 'studios', 'body', 'lights'];
export const SECTIONS = [
  {
    id: 'present',
    title: 'Present on this computer',
    description:
      'Run the show on the screen you are using, with no second computer or projector window. Press the present key or the Present button; Escape returns to the studio.',
    items: [
      { key: 'present.fullscreen', label: 'Use fullscreen', type: 'bool', default: true,
        help: 'Off fills the browser window instead, which is handy beside other apps.' },
      { key: 'present.fit', label: 'Picture fit', type: 'select', options: fits, default: 'contain' },
      { key: 'present.source', label: 'Image', type: 'select', default: 'program',
        options: [['program', 'Program canvas'], ['mapped', 'Selected projection output (corners, crop, blends)']] },
      { key: 'present.hideCursor', label: 'Hide the pointer when idle', type: 'bool', default: true },
      { key: 'present.hudSeconds', label: 'Hide on-screen controls after', type: 'number', unit: 's',
        min: 0, max: 60, step: 0.5, default: 2.5, help: '0 keeps the controls visible.' },
      { key: 'present.showInfo', label: 'Show scene and cue in the controls', type: 'bool', default: true },
      { key: 'present.background', label: 'Letterbox colour', type: 'color', default: '#000000' },
    ],
  },
  {
    id: 'output',
    title: 'Projector windows',
    description: 'Windows opened from Projection or the Open output button.',
    items: [
      { key: 'output.display', label: 'Open on display', type: 'display', default: 'auto',
        help: 'Choose Detect displays to list every screen attached to this computer (Chrome and Edge).' },
      { key: 'output.coverDisplay', label: 'Size the window to cover that display', type: 'bool', default: true },
      { key: 'output.width', label: 'Window width', type: 'number', unit: 'px', min: 320, max: 7680, step: 1, default: 960 },
      { key: 'output.height', label: 'Window height', type: 'number', unit: 'px', min: 180, max: 4320, step: 1, default: 540 },
      { key: 'output.clickFullscreen', label: 'Single click enters fullscreen', type: 'bool', default: false },
      { key: 'output.hideCursor', label: 'Hide the pointer when idle', type: 'bool', default: true },
      { key: 'output.hudSeconds', label: 'Hide the window label after', type: 'number', unit: 's',
        min: 0.5, max: 60, step: 0.5, default: 2.6 },
      { key: 'output.background', label: 'Background colour', type: 'color', default: '#000000' },
    ],
  },
  {
    id: 'hdr',
    title: 'HDR screens',
    description: 'For projectors, TVs and LED walls that show HDR: the brightest parts of the show shine brighter than white, in projector windows and when presenting on this computer. Needs Chrome or Edge, and HDR switched on in the display settings of the computer.',
    items: [
      { key: 'output.hdr', label: 'Brighter highlights on HDR screens', type: 'bool', default: false,
        help: 'Screens without HDR keep showing the ordinary picture. A receiver on another computer has its own switch.' },
      { key: 'output.hdrBoost', label: 'Brightest parts, times white', type: 'range', unit: '×', min: 1.5, max: 8, step: 0.1, default: 3 },
      { key: 'output.hdrFrom', label: 'Starts at brightness', type: 'range', min: 0.3, max: 0.95, step: 0.01, default: 0.7,
        help: 'Anything darker stays exactly as it is.' },
    ],
  },
  {
    id: 'playback',
    title: 'Playback',
    description: 'How the program animates. Speed and dimmer are also on the Live stage.',
    items: [
      { key: 'xfade.curve', label: 'A/B crossfader curve', type: 'select', default: 'linear', options: XFADE_CURVES,
        help: 'How deck B rises as the fader moves. Smooth eases both ends; Cut switches at the middle.' },
      { key: 'xfade.deadZone', label: 'A/B crossfader end dead zone', type: 'range', min: 0, max: 0.2, step: 0.01, default: 0.02, unit: '%',
        help: 'Near either end the fader snaps to fully A or fully B, so a worn fader still reaches the end.' },
      { key: 'xfade.blend', label: 'A/B crossfade blend', type: 'select', default: 'source-over', options: XFADE_BLENDS,
        help: 'How deck B mixes over deck A as it fades in.' },
      { key: 'playback.speed', label: 'Animation speed', type: 'range', min: 0.1, max: 4, step: 0.05, default: 1, unit: '×' },
      { key: 'fx.crt', label: 'CRT screen', type: 'range', min: 0, max: 1, step: 0.01, default: 0, unit: '%' },
      { key: 'playback.fpsCap', label: 'Frame rate limit', type: 'select', default: '0',
        options: [['0', 'Display rate'], ['60', '60 fps'], ['50', '50 fps'], ['30', '30 fps'], ['25', '25 fps'], ['24', '24 fps'], ['15', '15 fps (low power)']] },
      { key: 'quality.preset', label: 'Quality preset', type: 'select', default: 'custom',
        options: [['custom', 'Custom'], ['low', 'Low (50% scale, 30 fps)'], ['medium', 'Medium (75%, 30 fps)'], ['high', 'High (100%, display rate)'], ['show', 'Show (100%, steady 60 fps)']],
        help: 'Sets render scale and frame rate limit together.' },
      { key: 'quality.renderScale', label: 'Render scale', type: 'range', min: 0.25, max: 2, step: 0.05, default: 1, unit: '%',
        help: 'Renders scenes smaller (faster) or larger (sharper) than the program size. Applies from the next scene change.' },
      { key: 'quality.milkMesh', label: 'MilkDrop detail', type: 'select', default: '32',
        options: [['32', 'Normal (32 × 24)'], ['48', 'Fine (48 × 36)'], ['64', 'Finer (64 × 48)'], ['96', 'Finest (96 × 72)']],
        help: 'How finely MilkDrop presets bend the picture. Finer looks smoother and needs more processor time. Used from the next preset that opens.' },
      { key: 'quality.fine', label: 'Finer colour (16 bits)', type: 'bool', default: false,
        help: 'Layers, cues and outputs are put together in half floats, for smooth slow fades and dark gradients on HDR and 10-bit screens. Needs about twice the graphics memory. Takes effect after a reload.' },
      { key: 'quality.adaptive', label: 'Lower the scale when frames run long', type: 'bool', default: false,
        help: 'Steps down by 10% (to 50% at most) and back up when there is headroom. Applies from the next scene change.' },
      { key: 'quality.batterySaver', label: 'Battery saver (30 fps while unplugged)', type: 'bool', default: false },
      { key: 'playback.fadeBlackSeconds', label: 'Fade to black time', type: 'number', unit: 's', min: 0, max: 30, step: 0.1, default: 2 },
      { key: 'playback.speedStep', label: 'Speed key step', type: 'number', unit: '×', min: 0.01, max: 1, step: 0.01, default: 0.1 },
      { key: 'playback.dimStep', label: 'Dimmer key step', type: 'number', unit: '%', min: 1, max: 50, step: 1, default: 10 },
      { key: 'playback.prewarm', label: 'Load the next cue early', type: 'bool', default: true,
        help: 'While a cue holds, prepare the next one so Go starts without a stall. Uses a little more graphics memory.' },
      { key: 'playback.keepRendering', label: 'Keep rendering when this window is hidden', type: 'bool', default: true,
        help: 'Projector windows, recordings and network outputs keep moving when the studio is minimised or covered.' },
      { key: 'playback.wakeLock', label: 'Keep the screen awake while playing', type: 'bool', default: true,
        help: 'Stops this computer dimming or sleeping its displays while the show plays. Browsers release it when the studio tab is hidden.' },
    ],
  },
  {
    id: 'look',
    title: 'Master look',
    description:
      'Final adjustments applied to the program before it reaches the monitor, projector windows, network receivers and recordings. Saved on this computer, not in the show.',
    items: [
      { key: 'look.dimmer', label: 'Master dimmer', type: 'range', min: 0, max: 1, step: 0.01, default: 1, unit: '%' },
      { key: 'look.brightness', label: 'Brightness', type: 'range', min: 0, max: 2, step: 0.01, default: 1, unit: '%' },
      { key: 'look.contrast', label: 'Contrast', type: 'range', min: 0, max: 2, step: 0.01, default: 1, unit: '%' },
      { key: 'look.saturation', label: 'Saturation', type: 'range', min: 0, max: 3, step: 0.01, default: 1, unit: '%' },
      { key: 'look.hue', label: 'Hue rotate', type: 'range', min: -180, max: 180, step: 1, default: 0, unit: '°' },
      { key: 'look.blur', label: 'Soften', type: 'range', min: 0, max: 12, step: 0.5, default: 0, unit: 'px' },
      { key: 'look.invert', label: 'Invert colours', type: 'bool', default: false },
      { key: 'look.grayscale', label: 'Monochrome', type: 'bool', default: false },
      { key: 'look.flipH', label: 'Mirror left to right (rear projection)', type: 'bool', default: false },
      { key: 'look.flipV', label: 'Flip upside down (ceiling mount)', type: 'bool', default: false },
    ],
  },
  {
    id: 'fx',
    title: 'Master effects',
    description:
      'Effects on the finished program, before the master look. They reach the monitor, projector windows, network receivers and recordings.',
    items: [
      { key: 'fx.mirror', label: 'Mirror', type: 'select', default: 'off',
        options: [['off', 'Off'], ['horizontal', 'Left half mirrored'], ['vertical', 'Top half mirrored'], ['quad', 'Four-way']] },
      { key: 'fx.kaleido', label: 'Kaleidoscope segments', type: 'range', min: 0, max: 16, step: 1, default: 0, unit: '',
        help: '0 or 1 is off.' },
      { key: 'fx.kaleidoSpin', label: 'Kaleidoscope spin', type: 'range', min: -2, max: 2, step: 0.05, default: 0.1, unit: '' },
      { key: 'fx.split', label: 'RGB split', type: 'range', min: 0, max: 1, step: 0.01, default: 0, unit: '%' },
      { key: 'fx.splitAudio', label: 'RGB split on bass', type: 'range', min: 0, max: 1, step: 0.01, default: 0, unit: '%' },
      { key: 'fx.pixel', label: 'Pixelate', type: 'range', min: 1, max: 64, step: 1, default: 1, unit: 'px' },
      { key: 'fx.trails', label: 'Trails', type: 'range', min: 0, max: 0.97, step: 0.01, default: 0, unit: '%' },
      { key: 'fx.zoom', label: 'Zoom', type: 'range', min: 0.5, max: 3, step: 0.01, default: 1, unit: '×' },
      { key: 'fx.slice', label: 'Glitch slices', type: 'range', min: 0, max: 1, step: 0.01, default: 0, unit: '%',
        help: 'Horizontal bands of the picture slide sideways.' },
      { key: 'fx.blocks', label: 'Glitch blocks', type: 'range', min: 0, max: 1, step: 0.01, default: 0, unit: '%',
        help: 'Square blocks jump out of place and lose colour, like a damaged video stream.' },
      { key: 'fx.vhs', label: 'VHS tape', type: 'range', min: 0, max: 1, step: 0.01, default: 0, unit: '%',
        help: 'Smeared colour, wobbling lines, grain and a tracking band that rolls down the picture.' },
      { key: 'fx.glitchHit', label: 'Glitch on hits', type: 'range', min: 0, max: 1, step: 0.01, default: 0, unit: '%',
        help: 'Adds slices and blocks on each detected hit in the music.' },
      { key: 'fx.scope', label: 'Oscilloscope', type: 'select', default: 'off',
        options: [['off', 'Off'], ['line', 'Line across the middle'], ['circle', 'Ring round the centre']],
        help: 'Draws the audio input’s waveform over the program.' },
      { key: 'fx.scopeSize', label: 'Oscilloscope size', type: 'range', min: 0.05, max: 1, step: 0.01, default: 0.3, unit: '%' },
      { key: 'fx.scopeWidth', label: 'Oscilloscope line', type: 'range', min: 1, max: 12, step: 0.5, default: 2, unit: 'px' },
      { key: 'fx.scopeColor', label: 'Oscilloscope colour', type: 'color', default: '#ffffff' },
      { key: 'fx.theme', label: 'Colour theme', type: 'select', default: 'off',
        options: [['off', 'Off'], ['ember', 'Ember'], ['ice', 'Ice'], ['acid', 'Acid'], ['mono', 'Mono'], ['sunset', 'Sunset'], ['ultraviolet', 'Ultraviolet'], ['teal', 'Teal'], ['cover', 'Cover art of the track'], ['chord', 'The chord that is heard'], ['key', 'The key of the song'], ['mood', 'The mood of the music']],
        help: 'Recolours the program from shadows to highlights, so every scene shares one palette. Cover art takes its colours from the cover of the track in Now playing, and does nothing without one. Chord, key and mood are heard in the audio input and are guesses.' },
      { key: 'fx.noteColours', label: 'Colours of the notes', type: 'select', default: 'fifths', options: Object.entries(NOTE_SCHEMES),
        help: 'For the colour themes of the chord and the key: which colour belongs to which note.' },
      { key: 'fx.themeMix', label: 'Colour theme amount', type: 'range', min: 0, max: 1, step: 0.01, default: 1, unit: '%' },
      { key: 'fx.dome', label: 'Fulldome output', type: 'select', default: 'off',
        options: [['off', 'Off'], ['wrap', 'Wrap round the dome'], ['front', 'Front screen']],
        help: 'Turns the program into a domemaster for planetarium and dome projectors: a circle with the zenith in the middle and the front at the bottom edge. Pick the Dome 2K or Dome 4K resolution for a square output.' },
      { key: 'fx.domeTilt', label: 'Dome screen tilt', type: 'range', min: 0, max: 60, step: 1, default: 20, unit: '°',
        help: 'For Front screen: how far above the horizon the middle of the picture sits.' },
      { key: 'fx.domeTurn', label: 'Dome turn', type: 'range', min: -180, max: 180, step: 1, default: 0, unit: '°',
        help: 'Turns the picture round the dome, to line it up with the seating.' },
    ],
  },
  {
    id: 'play',
    title: 'Play by hand',
    description: 'The instrument on the Play by hand panel of the Live stage, where these same controls lie beside the pad. Switch it on there.',
    items: playItems(TARGETS.filter(([id]) => !/^(play|perf|audio)\./.test(id)).map(([id, label]) => [id, label])),
  },
  {
    id: 'text',
    title: 'Text and lyrics overlay',
    description: 'Type a line or paste lyrics on the Live stage, then show them line by line over the program.',
    items: [
      { key: 'text.font', label: 'Typeface', type: 'select', default: 'system-ui, sans-serif',
        options: [['system-ui, sans-serif', 'Sans serif'], ['Georgia, serif', 'Serif'], ['ui-monospace, monospace', 'Monospace'], ['Impact, Haettenschweiler, sans-serif', 'Condensed bold']] },
      { key: 'text.size', label: 'Text size', type: 'range', min: 0.03, max: 0.3, step: 0.005, default: 0.08, unit: '%',
        help: 'As a share of the picture height.' },
      { key: 'text.bold', label: 'Bold', type: 'bool', default: true },
      { key: 'text.color', label: 'Colour', type: 'color', default: '#ffffff' },
      { key: 'text.position', label: 'Position', type: 'select', default: 'bottom',
        options: [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']] },
      { key: 'text.align', label: 'Alignment', type: 'select', default: 'center',
        options: [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']] },
      { key: 'text.box', label: 'Dark band behind text', type: 'bool', default: false },
      { key: 'text.moves', label: 'Words move', type: 'select', default: 'none', options: WORD_MOVES,
        help: 'Each word arrives as it is sung when Light up word by word is on, and on the beat otherwise.' },
      { key: 'text.movesAmount', label: 'How far they move', type: 'range', min: 0.1, max: 2, step: 0.05, default: 1, unit: '×' },
      { key: 'text.accent', label: 'Colour of the newest word', type: 'color', default: '#ffd54f' },
      { key: 'text.fade', label: 'Fade in and out', type: 'number', unit: 's', min: 0, max: 5, step: 0.1, default: 0.3 },
    ],
  },
  {
    id: 'audio',
    title: 'Audio response',
    description: 'Shapes how strongly the live input drives the visuals.',
    items: [
      { key: 'audio.auto', label: 'Settle the levels', type: 'select', default: 'off', options: AUTO_LEVELS,
        help: 'Learns each song in a few seconds, so nobody has to follow the sensitivity by hand. The sensitivity and weights below still count on top.' },
      { key: 'audio.gain', label: 'Input sensitivity', type: 'range', min: 0, max: 4, step: 0.05, default: 1, unit: '×' },
      { key: 'audio.gate', label: 'Noise gate', type: 'range', min: 0, max: 0.5, step: 0.01, default: 0, unit: '%',
        help: 'Ignore levels below this, so room noise does not move the picture.' },
      { key: 'audio.bass', label: 'Bass weight', type: 'range', min: 0, max: 3, step: 0.05, default: 1, unit: '×' },
      { key: 'audio.mid', label: 'Mid weight', type: 'range', min: 0, max: 3, step: 0.05, default: 1, unit: '×' },
      { key: 'audio.treble', label: 'Treble weight', type: 'range', min: 0, max: 3, step: 0.05, default: 1, unit: '×' },
      { key: 'audio.smoothing', label: 'Smoothing', type: 'range', min: 0, max: 0.95, step: 0.01, default: 0, unit: '%',
        help: 'Higher values make the picture follow the music more gently.' },
      { key: 'audio.attack', label: 'Attack (rise)', type: 'range', min: 0, max: 0.95, step: 0.01, default: 0, unit: '%',
        help: 'Slows how fast bands rise. 0 reacts instantly.' },
      { key: 'audio.release', label: 'Release (fall)', type: 'range', min: 0, max: 0.98, step: 0.01, default: 0, unit: '%',
        help: 'Slows how fast bands fall back, for a longer glow after each hit.' },
      { key: 'audio.hitSensitivity', label: 'Hit detection threshold', type: 'range', min: 1.1, max: 3, step: 0.05, default: 1.5, unit: '×',
        help: 'How far above the recent average a sound must jump to count as a hit. Lower catches more hits.' },
      { key: 'audio.delay', label: 'Delay audio reactions', type: 'range', min: 0, max: 500, step: 5, default: 0, unit: 'ms',
        help: 'For a sound system heard later than the picture is seen (delay towers, a long wireless chain, a stream): visuals react this much later.' },
      { key: 'split.how', label: 'Split a track into parts', type: 'select', default: 'quick', options: SPLITTERS,
        help: 'For a local audio file. Demucs has to be installed on the computer that runs Eidolarium.' },
      { key: 'split.every', label: 'Split every track by itself', type: 'bool', default: false },
    ],
  },
  {
    id: 'analysis',
    title: 'Audio analysis',
    description:
      'How the input is split into bass, mid and treble. The defaults match earlier versions. A larger FFT resolves low notes better but reacts a little later.',
    items: [
      { key: 'audio.fftSize', label: 'FFT size', type: 'select', default: '1024',
        options: [['512', '512 (fastest)'], ['1024', '1024'], ['2048', '2048'], ['4096', '4096'], ['8192', '8192 (most detail)']] },
      { key: 'audio.monitor', label: 'Play the input through the speakers', type: 'range', min: 0, max: 1, step: 0.05, default: 0, unit: '%',
        help: 'Lets you hear a microphone, line in, NDI or Audiotheca input on this computer. Use headphones with a microphone, or it will feed back. Tab, system and computer audio already play where they come from.' },
      { key: 'audio.weighting', label: 'Frequency weighting', type: 'select', default: 'none', options: WEIGHTINGS,
        help: 'Makes bands follow how loud sounds seem. A tames rumble and boosts the presence range; C is flatter for loud rooms.' },
      { key: 'audio.analyserSmoothing', label: 'Analyser smoothing', type: 'range', min: 0, max: 0.95, step: 0.01, default: 0.68, unit: '%' },
      { key: 'audio.lowCut', label: 'Bass / mid crossover', type: 'number', unit: 'Hz', min: 40, max: 1000, step: 5, default: 250 },
      { key: 'audio.highCut', label: 'Mid / treble crossover', type: 'number', unit: 'Hz', min: 500, max: 8000, step: 50, default: 2500 },
      { key: 'audio.topCut', label: 'Treble upper limit', type: 'number', unit: 'Hz', min: 4000, max: 20000, step: 100, default: 12000 },
      { key: 'audio.device', label: 'Microphone or line input', type: 'hidden', default: '' },
    ],
  },
  {
    id: 'tempo',
    title: 'Tempo and autopilot',
    description:
      'Tap the tempo on the Live stage (or with the tap key) and let the studio change scenes on the beat. Useful when one person runs music and visuals.',
    items: [
      { key: 'tempo.bpm', label: 'Tempo', type: 'number', unit: 'BPM', min: 20, max: 300, step: 0.1, default: 120 },
      { key: 'tempo.source', label: 'Tempo source', type: 'select', default: 'tap',
        options: [['tap', 'Tap or typed tempo'], ['midi', 'MIDI clock from the selected MIDI input'], ['link', 'Ableton Link (DJ apps, Live, Bitwig)'], ['djlink', 'Pioneer Pro DJ Link (CDJ and XDJ players)'], ['stagelinq', 'Denon StagelinQ (Engine DJ players and mixers)'], ['os2l', 'OS2L (VirtualDJ and other DJ software)'], ['tcnet', 'TCNet (ProDJ Link Bridge and show control)']],
        help: 'MIDI clock follows a drum machine, DAW or DJ app that sends clock to the MIDI input chosen under MIDI controls. Ableton Link joins rekordbox, Serato, Traktor, djay, VirtualDJ, Engine DJ, Live and Bitwig on this network. Pro DJ Link follows Pioneer players and StagelinQ follows Denon DJ and Numark players on the same network. With OS2L, DJ software sends its beats, buttons and faders here. TCNet follows a show control program that reads the players. All but MIDI need launch.py.' },
      { key: 'tempo.djPlayer', label: 'Follow player', type: 'select', default: '0',
        options: [['0', 'The tempo master, or whichever player is playing'], ['1', 'Player 1'], ['2', 'Player 2'], ['3', 'Player 3'], ['4', 'Player 4'], ['5', 'Player 5'], ['6', 'Player 6'], ['7', 'Player 7'], ['8', 'Player 8']],
        help: 'For Pro DJ Link, StagelinQ and TCNet (where 5 to 8 are its layers A, B, M and C). On StagelinQ decks count through all players. Automatic follows the deck marked tempo master when the players report it to this computer, otherwise the deck that started first. With several decks playing, choosing the deck is the surest.' },
      { key: 'tempo.djTitles', label: 'Ask Pioneer players for track titles', type: 'bool', default: false,
        help: 'For Pro DJ Link. The title, artist and album of the followed deck go to Now playing, where a track can start its own cue. For this the studio joins the players as one more device and takes a free number from 1 to 4, so it works with up to three players. Denon players send titles without this.' },
      { key: 'tempo.tcnetClock', label: 'Timecode from TCNet', type: 'select', default: 'off',
        options: [['off', 'Do not use it'], ['layer', 'The timecode of the followed layer'], ['track', 'The place in the track it plays']],
        help: 'With TCNet as the tempo source, cues with a clock start can follow it, as they follow MIDI timecode (Cue list › Show clock).' },
      { key: 'tempo.clockOut', label: 'Send MIDI clock', type: 'bool', default: false,
        help: 'Drum machines, synths, effects and light controllers then run at the tempo of the studio, whatever sets it: 24 pulses to the beat. The browser asks once to use MIDI.' },
      { key: 'tempo.clockPort', label: 'Send the clock to', type: 'text', default: '', placeholder: 'every MIDI output',
        help: 'Part of the name of a MIDI output. Leave out the device the tempo comes from, or it hears its own clock.' },
      { key: 'tempo.clockTransport', label: 'Send Start and Stop too', type: 'bool', default: true,
        help: 'Start goes out on the first beat of a bar when the show plays and Stop when it pauses, so patterns begin together.' },
      { key: 'tempo.clockShift', label: 'Clock runs early by', type: 'range', min: -100, max: 100, step: 1, default: 0, unit: 'ms',
        help: 'Makes up for a device that answers late. Below zero the clock runs late.' },
      { key: 'tempo.linkLead', label: 'Send my tempo changes to Link', type: 'bool', default: true,
        help: 'Tapping or typing a tempo changes it for every app in the Link session.' },
      { key: 'tempo.detect', label: 'Follow the audio tempo automatically', type: 'bool', default: false,
        help: 'Listens to the audio input when Tap or typed tempo is selected. External clocks take precedence. Tapping a tempo turns detection off.' },
      { key: 'tempo.detectMin', label: 'Detected tempo at least', type: 'number', unit: 'BPM', min: 40, max: 200, step: 1, default: 70,
        help: 'Narrow the range when the detector reads half or double time: drum and bass at 170-180, say, or hip-hop at 80-100.' },
      { key: 'tempo.detectMax', label: 'Detected tempo at most', type: 'number', unit: 'BPM', min: 60, max: 300, step: 1, default: 180 },
      { key: 'tempo.detectConfidence', label: 'Follow only when at least this sure', type: 'range', min: 0.1, max: 0.9, step: 0.05, default: 0.35, unit: '%' },
      { key: 'tempo.lead', label: 'Picture runs late by', type: 'range', min: 0, max: 300, step: 5, default: 0, unit: 'ms',
        help: 'Projector or LED processor delay. Beat-synced cue changes, autopilot, clip launches and beat ramps run this much early, so they land on the beat in the room.' },
      { key: 'tempo.beatsPerBar', label: 'Beats per bar', type: 'number', min: 2, max: 12, step: 1, default: 4 },
      { key: 'tempo.click', label: 'Metronome click', type: 'bool', default: false,
        help: 'Clicks on every beat, higher on the downbeat. Choose its output beside the Click button on the Live stage (headphones, say).' },
      { key: 'tempo.clickPan', label: 'Click plays on', type: 'select', default: 'both', options: CLICK_PANS,
        help: 'One channel only lets you keep the click in one ear of a cue mix.' },
      { key: 'tempo.clickLevel', label: 'Click level', type: 'range', min: 0, max: 1, step: 0.05, default: 0.6, unit: '%' },
      { key: 'tempo.autopilot', label: 'Autopilot changes scenes on the beat', type: 'bool', default: false },
      { key: 'tempo.beats', label: 'Change every', type: 'select', default: '32',
        options: [['4', '4 beats (1 bar)'], ['8', '8 beats (2 bars)'], ['16', '16 beats (4 bars)'], ['32', '32 beats (8 bars)'], ['64', '64 beats (16 bars)']] },
      { key: 'tempo.mode', label: 'Autopilot picks', type: 'select', default: 'next',
        options: [['next', 'Next scene in the library'], ['random', 'A random scene'], ['cue', 'The next cue']] },
      { key: 'tempo.pool', label: 'Autopilot and random choose from', type: 'select', default: 'all',
        options: [['all', 'Every scene not marked "never auto-pick"'], ['rated', 'Scenes rated 3 stars or more'], ['top', '5-star scenes'], ['playlist', 'The playlist chosen on the Live stage']],
        help: 'Mark scenes with the stars, labels and playlist buttons under the program monitor.' },
      { key: 'tempo.matchEnergy', label: 'Autopilot matches the energy of the music', type: 'bool', default: false,
        help: 'Calm looks while the music is quiet, busy ones when it is loud, judged against the last few minutes. Works for the next and the random scene.' },
      { key: 'tempo.fade', label: 'Autopilot crossfade', type: 'select', default: 'show',
        options: [['show', 'Show crossfade'], ['0', 'Cut'], ['beat', 'One beat'], ['bar', 'One bar']] },
      { key: 'tempo.land', label: 'Autopilot crossfades finish on the beat', type: 'bool', default: false,
        help: 'Starts each autopilot crossfade early, rounded to whole beats, so the new look is fully in on the change beat instead of starting there.' },
    ],
  },
  {
    id: 'drops',
    title: 'Drop effects',
    description:
      'A short effect over the finished program, thrown with the key D, a controller, a cue or the drop of the music: a shockwave, a zoom punch, shattered glass, a blinder and more. The flash limiter still softens the bright ones.',
    items: [
      { key: 'drops.kind', label: 'Effect', type: 'select', default: 'mix', options: DROP_CHOICES },
      { key: 'drops.when', label: 'Comes by itself', type: 'select', default: 'off', options: DROP_WHEN },
      { key: 'drops.strength', label: 'Strength', type: 'range', min: 0.1, max: 1, step: 0.01, default: 0.8, unit: '%' },
      { key: 'drops.length', label: 'Length', type: 'range', min: 0.3, max: 4, step: 0.05, default: 1, unit: '×' },
    ],
  },
  {
    id: 'strobe',
    title: 'Strobe, flash safety and crossfader',
    description:
      'The flash limiter is on by default. It caps the strobe and softens any sudden full-picture brightness swings so the output stays at or under the chosen number of flashes per second, following photosensitive-epilepsy guidance (three per second). It is an aid, not a guarantee: check content before showing it to an audience.',
    items: [
      { key: 'safety.limiter', label: 'Flash limiter', type: 'bool', default: true,
        help: 'Softens rapid brightness flashes of the whole picture or of a quarter of it or more, and saturated red flashes. It reduces risk but cannot guarantee safety: use Check scene for flashes and the clip check before a public show.' },
      { key: 'safety.maxFlashes', label: 'Maximum flashes per second', type: 'number', unit: '/s', min: 1, max: 3, step: 1, default: 3 },
      { key: 'safety.threshold', label: 'Brightness change counted as a flash', type: 'range', min: 0.05, max: 0.5, step: 0.01, default: 0.1, unit: '%' },
      { key: 'strobe.mode', label: 'Strobe style', type: 'select', default: 'white',
        options: [['white', 'White flashes'], ['black', 'Black gaps'], ['color', 'Colour flashes'], ['invert', 'Invert flashes']] },
      { key: 'strobe.color', label: 'Strobe colour', type: 'color', default: '#ffffff' },
      { key: 'strobe.sync', label: 'Strobe timing', type: 'select', default: '0',
        options: [['0', 'Free rate'], ['1', 'Every beat'], ['0.5', 'Eighth notes'], ['0.25', 'Sixteenth notes'], ['2', 'Every other beat']] },
      { key: 'strobe.rate', label: 'Strobe rate', type: 'range', min: 0.5, max: 20, step: 0.5, default: 3, unit: ' Hz' },
      { key: 'strobe.duty', label: 'Flash length', type: 'range', min: 0.05, max: 0.9, step: 0.05, default: 0.3, unit: '%' },
    ],
  },
  {
    id: 'cues',
    title: 'Cues',
    description:
      'Each cue can also have its own fade time, curve, transition, pre-wait and notes: use the gear button on its row in the Cue list.',
    items: [
      { key: 'cues.quantize', label: 'Go waits for', type: 'select', default: 'off',
        options: [['off', 'Nothing (take immediately)'], ['beat', 'The next beat'], ['bar', 'The next bar']],
        help: 'Lines manual Go presses up with the tempo on the Live stage.' },
      { key: 'clips.loopFade', label: 'Clip loop crossfade', type: 'number', unit: 's', min: 0.2, max: 5, step: 0.1, default: 1,
        help: 'How long the end of a clip blends into its start when you press ⟳ on a clip layer slot.' },
      { key: 'cues.soundLevel', label: 'Cue sounds level', type: 'range', min: 0, max: 1, step: 0.01, default: 1, unit: '%',
        help: 'For the sound files set on cues. Choose their output on the Cue list, under Cue sounds.' },
      { key: 'cues.soundVisuals', label: 'Visuals listen to cue sounds', type: 'bool', default: false,
        help: 'Switches the audio input to the cue sounds when one starts.' },
      { key: 'cues.soundDevice', label: 'Cue sounds output', type: 'hidden', default: '' },
      { key: 'sounds.level', label: 'Level of the Sounds panel', type: 'range', min: 0, max: 1.5, step: 0.01, default: 0.8, unit: '%',
        help: 'For music written as code, pictures you can hear and sound from a shader.' },
      { key: 'sounds.device', label: 'Output of the Sounds panel', type: 'hidden', default: '' },
    ],
  },
  {
    id: 'failover',
    title: 'Input failover',
    description:
      'Keeps the show reacting when an input drops. The live video backup is chosen beside the live video source in the Media workshop.',
    items: [
      { key: 'failover.audio', label: 'If the audio input goes silent, switch to', type: 'select', default: 'off',
        options: [['off', 'Nothing (stay on it)'], ['pulse', 'Internal pulse'], ['mic', 'Microphone / line in'], ['desktop', 'Computer audio (Windows launcher)']],
        help: 'Applies to live inputs: microphone, tab or system audio, computer audio, NDI audio and Audiotheca.' },
      { key: 'failover.audioSeconds', label: 'Silent for', type: 'number', unit: 's', min: 2, max: 300, step: 1, default: 15 },
      { key: 'failover.videoSeconds', label: 'Switch live video when NDI, OMT, Spout or Syphon stops sending for', type: 'number', unit: 's',
        min: 0, max: 30, step: 0.5, default: 3, help: 'Plus one second to notice. An unplugged camera switches at once.' },
    ],
  },
  {
    id: 'revisions',
    title: 'Revisions',
    description: 'Saved versions of the show, opened from Revisions in the sidebar. They live in this browser; export the show to keep a copy elsewhere.',
    items: [
      { key: 'revisions.autoMinutes', label: 'Keep a checkpoint every', type: 'number', unit: 'min', min: 0, max: 120, step: 1, default: 10,
        help: 'Only while the show changes. 0 turns automatic checkpoints off.' },
      { key: 'revisions.keepAuto', label: 'Checkpoints to keep', type: 'number', min: 1, max: 100, step: 1, default: 20,
        help: 'The oldest checkpoints are dropped first. Named revisions are always kept.' },
    ],
  },
  {
    id: 'defaults',
    title: 'Defaults',
    description:
      'What new things start with. Changing these never alters cues, clips or layers you already have. The Cue list Crossfade menu is the show\'s own fade for Go; the deck crossfade below is the A/B Auto button.',
    items: [
      { key: 'defaults.cueSeconds', label: 'New cue length', type: 'number', unit: 's', min: 1, max: 3600, step: 1, default: 20 },
      { key: 'xfade.seconds', label: 'Deck A/B Auto crossfade time', type: 'number', unit: 's', min: 0.1, max: 60, step: 0.1, default: 3 },
      { key: 'defaults.clipTrigger', label: 'New clip trigger', type: 'select', default: 'toggle', options: CLIP_TRIGGERS },
      { key: 'defaults.clipFit', label: 'New clip fit', type: 'select', default: 'fill', options: CLIP_FITS },
      { key: 'defaults.clipEnd', label: 'New clip ending', type: 'select', default: 'loop', options: CLIP_ENDS },
      { key: 'defaults.pictureSize', label: 'Largest picture', type: 'select', default: '1600', options: PICTURE_SIZES.map(([edge]) => [String(edge), edge.toLocaleString('en') + ' pixels']),
        help: 'The longest side of pictures you add to layers, surfaces and presets. Bigger pictures stay sharper on large outputs but make the show file larger, and a show holds 8 MB. Pictures already in the show stay as they are.' },
    ],
  },
  {
    id: 'startup',
    title: 'Startup',
    description: 'What the studio does when it opens. Your saved show always reopens.',
    items: [
      { key: 'startup.window', label: 'Show the Start window', type: 'select', default: 'never',
        options: [['never', 'Only when I open it'], ['always', 'Every time the studio opens']],
        help: 'Starter shows, recent shows, example shows and venue layouts. It is always under Start in the menu. After a crash the show comes back without it.' },
      { key: 'startup.page', label: 'Open on', type: 'select', options: pages, default: 'remember' },
      { key: 'startup.paused', label: 'Start paused', type: 'bool', default: false },
      { key: 'startup.blackout', label: 'Start in blackout', type: 'bool', default: false },
      { key: 'startup.resume', label: 'Resume the show after a crash', type: 'bool', default: true,
        help: 'If the studio closes unexpectedly mid-show, reopening it goes back to the same cue, time, play and blackout state.' },
      { key: 'output.gpu', label: 'Graphics chip', type: 'select', default: 'default',
        options: [['default', 'Let the browser choose'], ['high-performance', 'Fastest (dedicated graphics card)'], ['low-power', 'Battery saver (built-in graphics)']],
        help: 'For laptops with two graphics chips. Takes effect after a reload. The browser or operating system may still override it.' },
      { key: 'startup.lastPage', label: 'Last page', type: 'hidden', default: 'stage' },
    ],
  },
  {
    id: 'interface',
    title: 'Interface',
    items: [
      { key: 'ui.depth', label: 'View', type: 'select', default: 'full',
        options: [['full', 'Full: every page and setting'], ['simple', 'Simple: play, cue and present']],
        help: 'Simple hides the workshop, editor, effect and lighting panels and the advanced settings. Nothing is turned off; switch back any time from the menu.' },
      { key: 'ui.language', label: 'Language of the studio', type: 'select', default: 'en', options: INTERFACE_LANGUAGES,
        help: 'The five languages under English come with Eidolarium: menus, headings and the usual buttons. The rest stays English unless the browser translates it. The picture your audience sees does not change.' },
      { key: 'ui.languageRest', label: 'Translate the rest with the browser', type: 'bool', default: false,
        help: 'The translator of a recent Chrome or Edge fills in what is missing. The text stays on this computer. It works through the words little by little and remembers them.' },
      { key: 'ui.theme', label: 'Theme', type: 'select', default: DEFAULT_THEME,
        options: THEMES.map((t) => [t.id, t.name + ': ' + t.about]),
        help: 'Colours of the studio on this computer. It never changes the picture your audience sees. Also in the top bar.' },
      { key: 'ui.rail', label: 'Menu', type: 'select', default: 'full',
        options: [['full', 'Icons and names'], ['icons', 'Icons only'], ['hidden', 'Hidden']],
        help: 'Ctrl+\\ switches the names on and off, and Ctrl+Shift+\\ hides the menu. In a window up to 900 pixels wide, the menu opens from a button in the top bar instead.' },
      { key: 'ui.labels', label: 'Panel names', type: 'select', default: 'shown',
        options: [['shown', 'Shown'], ['hover', 'When you point at the panel'], ['hidden', 'Hidden']],
        help: 'A quieter studio with less text. A folded panel keeps its name, and screen readers always hear it.' },
      { key: 'ui.cleanNames', label: 'Mask strong words in scene names', type: 'bool', default: false,
        help: 'For imported presets. The real name stays in the show file.' },
      { key: 'ui.accent', label: 'Accent colour', type: 'color', default: '#e8ba7c', check: accentWarning,
        help: 'Used for focus rings, selections and sliders, in place of the colour of the theme. A warning shows when it is too dark to see.' },
      { key: 'ui.noticeSeconds', label: 'Keep messages on screen for', type: 'number', unit: 's', min: 1, max: 60, step: 0.5, default: 5.2 },
      { key: 'ui.showFps', label: 'Show frame rate', type: 'bool', default: true },
      { key: 'ui.hud', label: 'Performance HUD on the program monitor', type: 'bool', default: false,
        help: 'Frame time graph, program size, render scale, slow frames and graphics card.' },
      { key: 'ui.miniMonitor', label: 'Mini monitor on other pages', type: 'bool', default: false,
        help: 'A small live view of the program while you work in the library, workshop or projection pages.' },
      { key: 'ui.miniCorner', label: 'Mini monitor position', type: 'select', default: 'bottom-right',
        options: [['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['top-right', 'Top right'], ['top-left', 'Top left']] },
      { key: 'ui.miniSize', label: 'Mini monitor width', type: 'number', unit: 'px', min: 160, max: 640, step: 10, default: 280 },
      { key: 'ui.offline', label: 'Keep a copy for offline use', type: 'bool', default: false,
        help: 'Stores the studio’s files in this browser as you use them, so it opens when the server can’t be reached. Presets and effects you never opened are not in the copy.' },
      { key: 'ui.helpLine', label: 'Help line', type: 'bool', default: true,
        help: 'A line at the foot of the studio that says what the control under the pointer does. Hold Alt over a control for a card with a link into the manual, or press F1 to go there.' },
      { key: 'ui.confirmClose', label: 'Ask before closing a live studio', type: 'bool', default: true,
        help: 'When output windows, network receivers or a recording are running, closing or reloading the studio asks first.' },
      { key: 'library.address', label: 'Community library address', type: 'text', default: '', max: 300, pattern: /^(https?:\/\/\S+)?$/, invalid: 'The address starts with https://.', placeholder: 'The Eidolarium library',
        help: 'Where the Library window looks for community items. Empty is the library of the Eidolarium project. It is only asked when you press Look for new community items or open an item that is not on this computer.' },
      { key: 'ui.reduceMotion', label: 'Reduce interface animation', type: 'select', default: 'auto',
        options: [['auto', 'Follow this computer'], ['on', 'Always reduce'], ['off', 'Never reduce']],
        legacy: { true: 'on', false: 'auto' },
        help: 'Follow this computer uses the operating system\'s reduce-motion setting.' },
      { key: 'ui.contrast', label: 'Contrast', type: 'select', default: 'auto',
        options: [['auto', 'Follow this computer'], ['normal', 'Normal'], ['high', 'High contrast']],
        help: 'High contrast uses stronger borders, brighter text and a clearer focus ring.' },
      { key: 'ui.scale', label: 'Interface size', type: 'range', min: 0.75, max: 1.75, step: 0.05, default: 1, unit: '×',
        help: 'Scales the studio without changing browser zoom. Output windows are not affected.' },
      { key: 'ui.spacing', label: 'Spacing', type: 'select', default: 'normal',
        options: [['compact', 'Compact: more on screen'], ['normal', 'Normal'], ['roomy', 'Roomy: more space between things']],
        help: 'The space around rows, panels and controls. The size of text and pictures stays the same.' },
      { key: 'ui.titleStatus', label: 'Save status in the tab title', type: 'bool', default: true,
        help: 'A dot before the show name while edits wait to be saved, and a warning if saving failed.' },
    ],
  },
  {
    id: 'capture',
    title: 'Stills and recording',
    items: [
      { key: 'capture.stillFormat', label: 'Still image format', type: 'select', default: 'png',
        options: [['png', 'PNG (lossless)'], ['jpeg', 'JPEG'], ['webp', 'WebP']] },
      { key: 'capture.stillQuality', label: 'JPEG / WebP quality', type: 'range', min: 0.3, max: 1, step: 0.01, default: 0.92, unit: '%' },
      { key: 'capture.recordFormat', label: 'Recording format', type: 'select', default: 'auto',
        options: [['auto', 'Automatic (WebM VP8)'], ['vp9', 'WebM VP9'], ['av1', 'AV1 (newer browsers)'], ['h264', 'MP4 H.264 (where the browser supports it)']],
        help: 'Falls back to the automatic format when this browser cannot encode the choice.' },
      { key: 'capture.recordSize', label: 'Recording size', type: 'select', default: 'program',
        options: [['program', 'Same as the program'], ['half', 'Half size'], ['720', '720p height'], ['1080', '1080p height'], ['2160', '2160p height']] },
      { key: 'capture.filename', label: 'File name pattern', type: 'select', default: 'show',
        options: [['show', 'Show name'], ['show-date', 'Show name and date-time'], ['date', 'Date-time only']] },
      { key: 'capture.recordFps', label: 'Recording frame rate', type: 'select', default: '30',
        options: [['24', '24 fps'], ['25', '25 fps'], ['30', '30 fps'], ['50', '50 fps'], ['60', '60 fps']] },
      { key: 'capture.recordBitrate', label: 'Recording quality', type: 'select', default: '0',
        options: [['0', 'Browser default'], ['4', '4 Mbit/s'], ['8', '8 Mbit/s'], ['16', '16 Mbit/s'], ['32', '32 Mbit/s'], ['64', '64 Mbit/s']] },
      { key: 'capture.replaySeconds', label: 'Always keep the last', type: 'select', default: '0',
        options: [['0', 'Off'], ['10', '10 seconds'], ['30', '30 seconds'], ['60', '1 minute'], ['120', '2 minutes'], ['300', '5 minutes']],
        help: 'Lets you save what was just on screen although you were not recording. Uses the recording size, rate and quality above, and some computing power all the time.' },
      { key: 'capture.replaySound', label: 'Keep the sound too', type: 'bool', default: true,
        help: 'The selected audio input, for the seconds that are always kept.' },
    ],
  },
  {
    id: 'machine',
    title: 'Edit from another computer',
    description:
      'One computer shows the picture, and you edit its show from another one, such as a laptop at the desk. Each change arrives a moment later, with its videos. On the show machine, turn on the phone remote too: the other computer uses its address and PIN.',
    items: [
      { key: 'machine.role', label: 'This computer', type: 'select', default: 'off',
        options: [['off', 'Works alone'], ['machine', 'Is the show machine: others may edit its show'], ['editor', 'Edits a show machine']] },
      { key: 'machine.address', label: 'Show machine', type: 'text', default: '', max: 200, placeholder: '192.168.1.21:4864',
        help: 'For the computer that edits: the remote address of the show machine.' },
      { key: 'machine.pin', label: 'Its PIN', type: 'text', default: '', max: 12, pattern: /^(\d{4,12})?$/, placeholder: '4 to 12 digits', invalid: 'A PIN has 4 to 12 digits.',
        help: 'For the computer that edits. Set a Remote PIN on the show machine, or it changes each time that starts.' },
    ],
  },
  {
    id: 'studios',
    title: 'Linked studios',
    description:
      'Run several computers as one show, or keep a second one ready as a backup. One is the lead; the others copy its cue, scene, play, freeze, blackout and sliders. Turn on the phone remote on the followers: the lead uses its address and PIN.',
    items: [
      { key: 'studios.role', label: 'This studio', type: 'select', default: 'off',
        options: [['off', 'Works alone'], ['lead', 'Leads the others'], ['follow', 'Follows the lead'], ['backup', 'Stands by as a backup (dark until the lead fails)']] },
      { key: 'studios.addresses', label: 'Other studios', type: 'text', default: '', max: 1000, placeholder: '192.168.1.21:4864, 192.168.1.22:4864',
        help: 'For the lead: the remote addresses of the others, with commas between them.' },
      { key: 'studios.pin', label: 'Their PIN', type: 'text', default: '', max: 12, pattern: /^(\d{4,12})?$/, placeholder: '4 to 12 digits', invalid: 'A PIN has 4 to 12 digits.',
        help: 'For the lead. Give the others the same Remote PIN, or it changes each time they start.' },
      { key: 'studios.takeover', label: 'A backup takes over after', type: 'number', unit: 's', min: 2, max: 120, step: 1, default: 5, help: 'Seconds without a word from the lead.' },
    ],
  },
  {
    id: 'stream',
    title: 'Live streaming',
    description:
      'Send the program with the selected sound input to YouTube, Twitch, a church or venue server, OBS or MediaMTX. Go live is on the Live stage under Program recording. RTMP and WHIP work as they are in Chrome and Edge on Windows and macOS; SRT, and RTMP from other browsers, need ffmpeg on this computer.',
    items: [
      { key: 'stream.kind', label: 'Stream over', type: 'select', default: 'rtmp',
        options: [['rtmp', 'RTMP (YouTube, Twitch, Facebook)'], ['srt', 'SRT'], ['whip', 'WHIP (WebRTC, under a second late)']] },
      { key: 'stream.url', label: 'Server address', type: 'text', default: '', max: 1000, placeholder: 'rtmp://a.rtmp.youtube.com/live2' },
      { key: 'stream.key', label: 'Stream key', type: 'text', default: '', max: 500, placeholder: 'From your streaming service',
        help: 'Kept in this browser, never in the show file. Anyone with the key can stream to your channel.' },
      { key: 'stream.size', label: 'Picture width', type: 'select', default: '1280',
        options: [['854', '854'], ['1280', '1280'], ['1920', '1920'], ['2560', '2560'], ['3840', '3840']] },
      { key: 'stream.fps', label: 'Stream frame rate', type: 'select', default: '30', options: [['25', '25 fps'], ['30', '30 fps'], ['50', '50 fps'], ['60', '60 fps']] },
      { key: 'stream.kbps', label: 'Stream quality', type: 'select', default: '4500',
        options: [['1500', '1.5 Mbit/s'], ['3000', '3 Mbit/s'], ['4500', '4.5 Mbit/s'], ['6000', '6 Mbit/s'], ['9000', '9 Mbit/s'], ['15000', '15 Mbit/s']],
        help: 'Stay under two thirds of what your line can upload.' },
    ],
  },
  {
    id: 'tall',
    title: 'Second picture for phones',
    description:
      'An upright or square version of the show, made at the same time as the wide one and with a framing of its own. See it, record it and send it to a stream under Program recording on the Live stage.',
    items: [
      { key: 'tall.on', label: 'Make a second picture', type: 'bool', default: false, help: 'Takes a little of the graphics card all the time.' },
      { key: 'tall.shape', label: 'Shape', type: 'select', default: '9:16', options: SHAPES },
      { key: 'tall.size', label: 'Longer side', type: 'select', default: '1920', options: [['1280', '1280'], ['1920', '1920'], ['2560', '2560'], ['3840', '3840']] },
      { key: 'tall.framing', label: 'Framing', type: 'select', default: 'crop', options: FRAMINGS },
      { key: 'tall.follow', label: 'Follow what moves', type: 'bool', default: false, help: 'The cut glides to the busiest part of the picture. Left to right then takes no effect.' },
      { key: 'tall.x', label: 'Left to right', type: 'range', min: 0, max: 1, step: 0.01, default: 0.5, unit: '%' },
      { key: 'tall.y', label: 'Top to bottom', type: 'range', min: 0, max: 1, step: 0.01, default: 0.5, unit: '%' },
      { key: 'tall.zoom', label: 'Closer', type: 'range', min: 1, max: 4, step: 0.05, default: 1, unit: '×' },
      { key: 'tall.text', label: 'Text and overlays', type: 'select', default: 'own',
        options: [['own', 'Laid out again for this shape'], ['wide', 'Cut out with the picture'], ['none', 'Leave them out']], },
      { key: 'tall.kind', label: 'Stream it over', type: 'select', default: 'rtmp', options: [['rtmp', 'RTMP'], ['srt', 'SRT'], ['whip', 'WHIP (WebRTC, under a second late)']] },
      { key: 'tall.url', label: 'Its server address', type: 'text', default: '', max: 1000, placeholder: 'rtmp://…' },
      { key: 'tall.key', label: 'Its stream key', type: 'text', default: '', max: 500, placeholder: 'From your streaming service',
        help: 'Kept in this browser, never in the show file. Frame rate and quality are those of Live streaming.' },
    ],
  },
  {
    id: 'gamepad',
    title: 'Gamepad',
    description:
      'A game controller works as a pocket control surface. Buttons run any shortcut action; sticks and triggers move sliders. Uses the standard layout of Xbox and PlayStation pads.',
    items: gamepadSettings(ACTIONS),
  },
  {
    id: 'keys',
    title: 'Keyboard shortcuts',
    description:
      'Click a shortcut and press the new key. Shortcuts are ignored while you type in a field. Backspace clears a shortcut.',
    items: [
      { key: 'keys.enabled', label: 'Enable keyboard shortcuts', type: 'bool', default: true },
      { key: 'midi.feedback', label: 'Light controller pads', type: 'bool', default: true,
        help: 'Pads mapped with Learn to buttons and switches light up while they are on (for controllers that accept it).' },
      { key: 'keys.cueNumbers', label: 'Number keys 1 to 9 take that cue', type: 'bool', default: true },
      ...ACTIONS.map(([id, label, key]) => ({ key: 'keys.' + id, label, type: 'key', default: key })),
    ],
  },
  {
    id: 'connections',
    title: 'Remote control and OSC',
    description:
      'Drive the show from TouchOSC, a lighting desk, a DAW, Stream Deck (through Bitfocus Companion) or a phone. These need the studio to be running from launch.py on this computer.',
    items: [
      { key: 'bridge.oscEnabled', label: 'Listen for OSC', type: 'bool', default: false,
        help: 'Addresses start with /eidolarium, for example /eidolarium/go, /eidolarium/macro/1 0.5 or /eidolarium/set/look.dimmer 0.8.' },
      { key: 'bridge.oscPort', label: 'OSC input port', type: 'number', min: 1024, max: 65535, step: 1, default: 9000 },
      { key: 'bridge.oscAllow', label: 'Take OSC only from', type: 'text', default: '', max: 400, pattern: /^[0-9a-fA-F:./,\s]*$/,
        placeholder: 'any address', invalid: 'Enter IP addresses separated by commas, such as 192.168.1.20 or 192.168.1.0/24.',
        help: 'IP addresses separated by commas; 192.168.1.0/24 is a whole network. This computer is always allowed. Blank takes OSC from anybody on the network.' },
      { key: 'bridge.liveScenes', label: 'A scene that starts in Ableton Live takes', type: 'select', default: 'both', options: SCENE_TAKES,
        help: 'Needs the script from the ableton folder in Live, and Listen for OSC. It happens on the beat on which Live starts the scene.' },
      { key: 'bridge.oscOutHost', label: 'Send OSC feedback to', type: 'text', default: '', max: 120, pattern: HOST,
        placeholder: 'IP address, blank for none', invalid: 'Enter an IP address or host name.',
        help: 'Scene, cue, tempo, dimmer and macro values are sent here when they change.' },
      { key: 'bridge.oscOutPort', label: 'OSC feedback port', type: 'number', min: 1, max: 65535, step: 1, default: 9001 },
      { key: 'bridge.remoteEnabled', label: 'Phone and tablet remote', type: 'bool', default: false,
        help: 'Opens a control page for devices on the same network. Anyone on the network who knows the PIN can run the show.' },
      { key: 'bridge.remoteSecure', label: 'Secure remote (HTTPS)', type: 'bool', default: false,
        help: 'Needed for the phone camera, and for tilt and compass on iPhone. The phone warns once about the certificate; docs/control-bridge.md shows how to trust it.' },
      { key: 'bridge.remotePort', label: 'Remote port', type: 'number', min: 1024, max: 65535, step: 1, default: 4864 },
      { key: 'bridge.pin', label: 'Remote PIN', type: 'text', default: '', max: 12, pattern: /^(\d{4,12})?$/,
        placeholder: 'Blank uses a new PIN each launch', invalid: 'Use 4 to 12 digits.' },
      { key: 'bridge.previewFps', label: 'Picture on the remote', type: 'select', default: '2',
        options: [['0', 'Off'], ['1', '1 frame a second'], ['2', '2 frames a second'], ['5', '5 frames a second']] },
      { key: 'control.priority', label: 'When two sources move the same control', type: 'select', default: 'off', options: PRIORITY_OPTIONS,
        help: 'The source earlier in the list keeps a control while it is moving it. A lower one takes over once the control has been still for the hold time. Your own hands on the studio always win. Audio and LFO modulation are not sources.' },
      { key: 'control.hold', label: 'Hold a control for', type: 'number', unit: 's', min: 0.2, max: 30, step: 0.1, default: 2 },
    ],
  },
  {
    id: 'guests',
    title: 'Guest page',
    description: 'A page for the audience. It has its own address and cannot run the show, so you can put it on the screen as a QR code. Votes and what guests send appear in Audience on the Live stage; nothing is shown before you let it through.',
    items: [
      { key: 'guests.enabled', label: 'Guest page', type: 'bool', default: false,
        help: 'Opens the page for every device on this network. Guests must be on the same network as this computer.' },
      { key: 'guests.title', label: 'Heading', type: 'text', default: '', max: 80, placeholder: 'Join in' },
      { key: 'guests.photos', label: 'Guests may send photos', type: 'bool', default: true },
      { key: 'guests.messages', label: 'Guests may send messages', type: 'bool', default: true },
      { key: 'guests.songs', label: 'Guests may ask for songs', type: 'bool', default: false },
      { key: 'guests.cheer', label: 'Guests may cheer', type: 'bool', default: false,
        help: 'A big button. Add Cheering of the audience in Live data to let it move the picture.' },
      { key: 'guests.lights', label: 'Guests may use their phone as a light', type: 'bool', default: false,
        help: 'Their screens then light up together, in the colours and the look chosen in Audience on the Live stage.' },
      { key: 'guests.captions', label: 'Guests may read the captions on their phone', type: 'bool', default: false,
        help: 'In large print, and in the languages chosen under Captions on the Live stage.' },
      { key: 'guests.perAddress', label: 'Votes from one network address', type: 'number', min: 0, max: 10000, step: 1, default: 10,
        help: 'Stops one computer from voting many times. Use 0 for no limit when all phones reach you through one router or proxy.' },
      { key: 'guests.port', label: 'Port', type: 'number', min: 1024, max: 65535, step: 1, default: 4866 },
    ],
  },
  {
    id: 'speech',
    title: 'Speech recognition',
    description: 'Used by captions, the teleprompter and live data that hears what is said. It works in Chrome and Edge and needs the microphone.',
    items: [
      { key: 'speech.lang', label: 'Language spoken', type: 'text', default: '', max: 12, placeholder: 'en-GB, nl-NL, …',
        help: 'Empty takes the language of the browser.' },
      { key: 'speech.local', label: 'Recognise on this computer', type: 'bool', default: false,
        help: 'The sound is not sent to Google or Microsoft. The browser fetches the language once, which needs the internet. Not every language is available.' },
    ],
  },
  {
    id: 'chat',
    title: 'Stream chat',
    description: 'Lets the people watching your stream take part: vote, send words to the picture, and set things off with a word, channel points, bits or Super Chats. The rules are in Audience on the Live stage. Eidolarium only reads the chat and never writes in it.',
    items: [
      { key: 'chat.enabled', label: 'Read the chat', type: 'bool', default: false,
        help: 'The computer that runs Eidolarium connects to Twitch or YouTube while this is on.' },
      { key: 'chat.twitch', label: 'Twitch channel', type: 'text', default: '', max: 200, placeholder: 'yourchannel',
        help: 'The name or the address of the channel. No sign-in is needed.' },
      { key: 'chat.youtube', label: 'YouTube stream', type: 'text', default: '', max: 300, placeholder: 'https://www.youtube.com/watch?v=…',
        help: 'The address of the live stream. Every stream has a new one.' },
      { key: 'chat.youtubeKey', label: 'YouTube API key', type: 'text', default: '', max: 200, placeholder: 'Only for YouTube',
        help: 'A free key from the Google Cloud console with YouTube Data API v3 turned on. Kept in this browser, never in the show file.' },
      { key: 'chat.youtubeEvery', label: 'Ask YouTube every', type: 'number', unit: 's', min: 2, max: 120, step: 1, default: 8,
        help: 'A key has an allowance for each day. Ask less often when a long stream uses it up.' },
      { key: 'chat.vote', label: 'The chat may vote', type: 'bool', default: true,
        help: 'People write the number of a choice, such as 2, or its name. Votes count together with those from the guest page.' },
      { key: 'chat.say', label: 'Messages with !say', type: 'select', default: 'ask', options: [['off', 'Leave them in the chat'], ['ask', 'Wait for you in Audience'], ['show', 'Go straight to the picture']],
        help: 'They appear in the overlay Photos and messages of guests.' },
      { key: 'chat.songs', label: 'Song wishes with !song', type: 'bool', default: false },
    ],
  },
  {
    id: 'ai',
    title: 'AI assistants',
    description:
      'What an assistant connected through eidolarium_mcp.py may do, and the language model that writes shaders for you in the Workshop and finds surfaces in a photo on the Projection page.',
    items: [
      { key: 'ai.control', label: 'An assistant may change the show', type: 'select', default: 'allow',
        options: [['allow', 'Yes'], ['ask', 'Ask me each time'], ['off', 'No, only look']],
        help: 'Ask me each time shows every change here first; it is dropped when nobody answers within 25 seconds. An assistant can always read the show and try a scene or shader out of sight.' },
      { key: 'ai.url', label: 'Language model server', type: 'text', default: 'http://127.0.0.1:11434/v1', max: 300, pattern: /^(https?:\/\/[^\s?#]+)?$/,
        placeholder: 'http://127.0.0.1:11434/v1', invalid: 'Enter an address starting with http:// or https://.',
        help: 'Any server with OpenAI-style chat: Ollama (port 11434), LM Studio (port 1234), or a service you have a key for. Descriptions and shader code are sent to it, and a photo when you ask it to find surfaces.' },
      { key: 'ai.model', label: 'Model name', type: 'text', default: '', max: 120, placeholder: 'As the server lists it' },
      { key: 'ai.key', label: 'Key', type: 'text', default: '', max: 300, placeholder: 'Blank for a model on this computer',
        help: 'Kept in this browser as plain text, and included when you export settings.' },
    ],
  },
  {
    id: 'ai-pictures',
    title: 'AI pictures',
    description:
      'The image model behind AI pictures on the Live stage. Your prompts are sent to it, and the picture on screen when a prompt starts from that. Nothing is sent until you make a picture.',
    items: [
      { key: 'aiPictures.kind', label: 'Kind of server', type: 'select', default: 'webui',
        options: [['webui', 'Stable Diffusion WebUI (AUTOMATIC1111, Forge, SD.Next)'], ['openai', 'OpenAI-style (LocalAI, OpenAI)']],
        help: 'A WebUI must be started with --api.' },
      { key: 'aiPictures.url', label: 'Server address', type: 'text', default: '', max: 300, pattern: /^(https?:\/\/[^\s?#]+)?$/,
        placeholder: 'http://127.0.0.1:7860', invalid: 'Enter an address starting with http:// or https://.',
        help: 'A WebUI’s own address, or an OpenAI-style address ending in /v1.' },
      { key: 'aiPictures.model', label: 'Model name', type: 'text', default: '', max: 200, placeholder: 'Blank for the WebUI’s current model' },
      { key: 'aiPictures.key', label: 'Key', type: 'text', default: '', max: 300, placeholder: 'Blank for a model on this computer',
        help: 'Kept in this browser as plain text, and included when you export settings.' },
      { key: 'aiPictures.size', label: 'Picture size', type: 'select', default: '1024x576',
        options: ['768x432', '1024x576', '1024x1024', '1344x768', '1536x1024', '1792x1024'].map((v) => [v, v.replace('x', ' × ')]),
        help: 'Services accept only some sizes; their answer says which.' },
      { key: 'aiPictures.steps', label: 'Steps (WebUI)', type: 'number', min: 1, max: 100, step: 1, default: 20, help: 'Fewer is faster. Turbo and Lightning models need about 4 to 8.' },
      { key: 'aiPictures.limit', label: 'Most pictures in an hour', type: 'number', min: 0, max: 3600, step: 1, default: 60, help: '0 for no limit.' },
      { key: 'aiPictures.price', label: 'Price of one picture', type: 'number', min: 0, max: 100, step: 0.001, default: 0, help: 'What the service charges, to see the running total on the panel.' },
    ],
  },
  {
    id: 'ai-video',
    title: 'AI video',
    description:
      'The video model behind AI video on the Live stage. Your words are sent to it, with the pictures or the clip you choose. Nothing is sent until you press Make a clip.',
    items: [
      { key: 'aiVideo.kind', label: 'Made by', type: 'select', default: 'comfyui',
        options: [['comfyui', 'ComfyUI (your own computer)'], ['fal', 'fal (paid, with your key)'], ['replicate', 'Replicate (paid, with your key)']] },
      { key: 'aiVideo.url', label: 'ComfyUI address', type: 'text', default: '', max: 300, pattern: /^(https?:\/\/[^\s?#]+)?$/,
        placeholder: 'http://127.0.0.1:8188', invalid: 'Enter an address starting with http:// or https://.' },
      { key: 'aiVideo.key', label: 'Key', type: 'text', default: '', max: 300, placeholder: 'Only for fal and Replicate',
        help: 'Kept in this browser as plain text, and included when you export settings.' },
      { key: 'aiVideo.words', label: 'Model for words', type: 'text', default: '', max: 200, placeholder: 'owner/model',
        help: 'A text-to-video model, as the service writes its name.' },
      { key: 'aiVideo.pictures', label: 'Model for pictures', type: 'text', default: '', max: 200, placeholder: 'owner/model', help: 'An image-to-video model. Not every one takes an end picture.' },
      { key: 'aiVideo.clip', label: 'Model for clips', type: 'text', default: '', max: 200, placeholder: 'owner/model', help: 'A model that enlarges or restyles a video.' },
      { key: 'aiVideo.lines', label: 'Size', type: 'select', default: '720', options: [['480', '480 lines'], ['720', '720 lines'], ['1080', '1080 lines']],
        help: 'Models that choose their own size ignore this.' },
      { key: 'aiVideo.price', label: 'Price of one clip', type: 'number', min: 0, max: 1000, step: 0.01, default: 0, help: 'What the service charges, to see the running total on the panel.' },
    ],
  },
  {
    id: 'timecode',
    title: 'Timecode',
    description:
      'Follow timecode from other gear, or send it. Following is switched on under Cue list › Show clock; choose the outputs there too.',
    items: [
      { key: 'timecode.artnet', label: 'Listen for Art-Net timecode', type: 'bool', default: false,
        help: 'From lighting desks and timecode boxes on the network. Needs launch.py. Follow timecode must be on for it to run the cues.' },
      { key: 'timecode.freewheel', label: 'Carry on without timecode for', type: 'number', unit: 's', min: 0, max: 60, step: 0.5, default: 0,
        help: 'When the timecode drops out, the show goes on at the same speed for this long before it holds. 0 holds at once.' },
      { key: 'timecode.inOffset', label: 'Shift incoming timecode by', type: 'number', unit: 'ms', min: -5000, max: 5000, step: 1, default: 0,
        help: 'Above 0 plays the show earlier, to make up for a slow projector or a late feed.' },
      { key: 'timecode.outMidi', label: 'Send MIDI timecode', type: 'bool', default: false },
      { key: 'timecode.outLtc', label: 'Send LTC as audio', type: 'bool', default: false,
        help: 'A loud buzz. Send it to an output that feeds the other device, never to the speakers.' },
      { key: 'timecode.outArtnet', label: 'Send Art-Net timecode', type: 'bool', default: false,
        help: 'To lighting desks and media servers on the network. Needs launch.py. It uses the network adapter chosen under Lights.' },
      { key: 'timecode.outHost', label: 'Send Art-Net timecode to', type: 'text', default: '', max: 120, pattern: HOST,
        placeholder: 'Blank: everyone on the network', invalid: 'Enter an IP address or host name.' },
      { key: 'timecode.outRate', label: 'Frame rate to send', type: 'select', default: '25', options: OUT_RATES },
      { key: 'timecode.outSource', label: 'Time to send', type: 'select', default: 'show',
        options: [['show', 'The position in the cue list'], ['clock', 'The time of day']] },
      { key: 'timecode.outOffset', label: 'Shift sent timecode by', type: 'number', unit: 'ms', min: -5000, max: 5000, step: 1, default: 0 },
      { key: 'timecode.outLevel', label: 'LTC level', type: 'range', min: 0.05, max: 1, step: 0.05, default: 0.5, unit: '%' },
      { key: 'timecode.midiPort', label: 'MIDI timecode output', type: 'hidden', default: '' },
      { key: 'timecode.device', label: 'LTC audio output', type: 'hidden', default: '' },
    ],
  },
  {
    id: 'video',
    title: 'Video sharing (NDI, OMT, Spout, Syphon)',
    description:
      'Send the program to Resolume, TouchDesigner, OBS, vMix, MadMapper and other video software, on this computer (Spout on Windows, Syphon on macOS) or across the network (NDI and OMT). Needs launch.py, plus NDI Tools for NDI, the cyomtlib module for OMT or the syphon-python module for Syphon.',
    items: [
      { key: 'video.ndi', label: 'Share over NDI', type: 'bool', default: false },
      { key: 'video.omt', label: 'Share over OMT', type: 'bool', default: false,
        help: 'Open Media Transport: an open way to send video over the network, which OBS (with its plugin) and vMix take.' },
      { key: 'video.spout', label: 'Share over Spout (Windows)', type: 'bool', default: false },
      { key: 'video.syphon', label: 'Share over Syphon (macOS)', type: 'bool', default: false },
      { key: 'video.webcam', label: 'Virtual camera', type: 'bool', default: false,
        help: 'Zoom, Teams, OBS and browsers can choose the program as a camera. Needs the pyvirtualcam module and OBS Studio’s virtual camera (v4l2loopback on Linux).' },
      { key: 'video.overlay', label: 'Over the desktop (Windows)', type: 'bool', default: false,
        help: 'Lays the show over everything on a screen of this computer, for streams and parties. Black is see-through and clicks reach the windows below. Other shared pictures become see-through as well while this is on.' },
      { key: 'video.overlayScreen', label: 'Overlay: screen', type: 'select', default: 'primary',
        options: [['primary', 'Main screen'], ['2', 'Second screen'], ['3', 'Third screen'], ['4', 'Fourth screen'], ['all', 'All screens as one']] },
      { key: 'video.overlayOpacity', label: 'Overlay: strength', type: 'range', min: 0.05, max: 1, step: 0.01, default: 1, unit: '%' },
      { key: 'video.name', label: 'Source name', type: 'text', default: 'Eidolarium', max: 63,
        help: 'The name other apps list for this picture.' },
      { key: 'video.size', label: 'Picture size', type: 'select', default: '1280',
        options: [['640', '640 × 360'], ['960', '960 × 540'], ['1280', '1280 × 720'], ['1920', '1920 × 1080']],
        help: 'Larger pictures cost more processor time. The height follows the program shape.' },
      { key: 'video.fps', label: 'Frames per second', type: 'select', default: '30',
        options: [['15', '15'], ['24', '24'], ['30', '30'], ['60', '60']] },
      { key: 'video.region', label: 'Part to share', type: 'select', default: 'all',
        options: [['all', 'The whole program'], ['selected', 'Selected output’s source region'], ...Array.from({ length: 16 }, (_, i) => [String(i + 1), 'Output ' + (i + 1) + '’s source region'])],
        help: 'Source regions are set on the Projection page. The picture height follows the shape of the region.' },
      { key: 'video.alpha', label: 'Make black transparent', type: 'bool', default: false,
        help: 'Sends an alpha channel made from brightness, so the visuals can sit over another picture in OBS, vMix or a media server.' },
      { key: 'video.tallyHost', label: 'Send tally to (IP address)', type: 'text', default: '', max: 120,
        help: 'Tells a multiviewer, tally light or Tally Arbiter whether the studio is live or in blackout, with the name of the cue (TSL UMD 3.1 over UDP). Empty sends nothing.' },
      { key: 'video.tallyPort', label: 'Tally port', type: 'number', min: 1, max: 65535, step: 1, default: 8900 },
      { key: 'video.tallyAddress', label: 'Tally display number', type: 'number', min: 0, max: 126, step: 1, default: 1 },
    ],
  },
  {
    id: 'body',
    title: 'Camera effects and body control',
    description:
      'Person detection runs on this computer, in the browser, with no internet connection. Add a camera layer to a media scene and choose a person effect there, or let your movements drive the show here.',
    items: [
      { key: 'body.enabled', label: 'Body control', type: 'bool', default: false,
        help: 'Watches the default camera and moves the controls below as you move. The camera light stays on while this is on.' },
      { key: 'body.leftHand', label: 'Left hand height moves', type: 'select', default: 'macro.1', options: BODY_TARGETS },
      { key: 'body.rightHand', label: 'Right hand height moves', type: 'select', default: 'macro.2', options: BODY_TARGETS },
      { key: 'body.spread', label: 'Hands apart moves', type: 'select', default: '', options: BODY_TARGETS },
      { key: 'body.position', label: 'Left–right position moves', type: 'select', default: '', options: BODY_TARGETS },
      { key: 'body.energy', label: 'Movement energy moves', type: 'select', default: '', options: BODY_TARGETS },
      ...MOVEMENTS.map(([id, label, help]) => ({ key: 'body.' + id, label: label + ' movement moves', type: 'select', default: '', options: BODY_TARGETS, help })),
      { key: 'body.gesture', label: 'Both hands up for half a second', type: 'select', default: '',
        options: BODY_ACTIONS },
      { key: 'body.onSudden', label: 'A sudden move', type: 'select', default: '', options: BODY_ACTIONS },
      { key: 'body.onJump', label: 'A jump', type: 'select', default: '', options: BODY_ACTIONS, help: 'The feet need to be in the picture.' },
      { key: 'body.onStill', label: 'Standing still for three seconds', type: 'select', default: '', options: BODY_ACTIONS },
      { key: 'body.smoothing', label: 'Smoothing', type: 'range', min: 0, max: 0.95, step: 0.01, default: 0.6, unit: '%' },
      { key: 'body.mirror', label: 'Mirror (camera faces you)', type: 'bool', default: true },
    ],
  },
  {
    id: 'lights',
    title: 'Lights (DMX)',
    description:
      'Send colours from the picture to DMX lights and LED strips over Art-Net, sACN or DDP (WLED). Add fixtures below and choose where on the picture each one takes its colour from.',
    items: [
      { key: 'dmx.enabled', label: 'Send to lights', type: 'bool', default: false },
      { key: 'dmx.releaseOnStop', label: 'Black out the lights when sending stops', type: 'bool', default: true,
        help: 'DMX lights keep their last colours when frames stop arriving. With this on, switching off Send to lights or closing the studio sends one all-dark frame first. Turn it off to let the lights hold their last look.' },
      { key: 'dmx.protocol', label: 'Protocol', type: 'select', default: 'artnet',
        options: [['artnet', 'Art-Net'], ['sacn', 'sACN (E1.31)'], ['ddp', 'DDP (WLED, xLights, ESPixelStick)'], ['openrgb', 'OpenRGB (lights in and on this PC)'], ['hue', 'Philips Hue bulbs'], ['hue-area', 'Philips Hue entertainment area (fast)'], ['nanoleaf', 'Nanoleaf panels'], ['lifx', 'LIFX lights'], ['govee', 'Govee lights']],
        help: 'DDP sends pixels straight to a WLED or other DDP controller: set Send to address to its IP. Each universe is 170 LEDs, so universe 0 is LEDs 1-170, universe 1 is LEDs 171-340 and so on. OpenRGB, Hue, Nanoleaf, LIFX and Govee count the same way: the first pixel is the first LED, bulb or panel.' },
      { key: 'dmx.host', label: 'Send to address', type: 'text', default: '', max: 120, pattern: HOST,
        placeholder: 'Blank: broadcast (Art-Net), multicast (sACN) or this PC (OpenRGB); DDP and Hue need an address. LIFX, Govee and paired Nanoleaf: blank for all of them', invalid: 'Enter an IP address or host name.' },
      { key: 'dmx.adapter', label: 'Network adapter', type: 'text', default: '', max: 15, pattern: /^$|^\d{1,3}(\.\d{1,3}){3}$/,
        placeholder: 'Blank: let the computer choose', invalid: 'Enter one of this computer\'s IP addresses.',
        help: 'With Wi-Fi and a wired lighting network at once, type the address this computer has on the lighting network (the Light fixtures panel lists them). Art-Net broadcasts and sACN multicast then go out on that network only.' },
      { key: 'dmx.fps', label: 'Updates per second', type: 'number', min: 1, max: 44, step: 1, default: 30 },
      { key: 'dmx.master', label: 'Lights master level', type: 'range', min: 0, max: 1, step: 0.01, default: 1, unit: '%' },
      { key: 'dmx.smoothing', label: 'Colour smoothing', type: 'range', min: 0, max: 0.95, step: 0.01, default: 0.3, unit: '%',
        help: 'Softens fast flicker on lights. The flash limiter still applies to the picture they sample.' },
      { key: 'dmx.dither', label: 'Smoother dim colours', type: 'bool', default: false,
        help: 'Dithering over time: slow fades on dim LEDs stop moving in steps. Needs 30 updates a second or more, and controllers that show every frame.' },
      { key: 'dmx.sync', label: 'Keep controllers in step', type: 'bool', default: false,
        help: 'Sends ArtSync or sACN synchronization after each frame, so an LED wall over several universes does not tear. The controllers must support it.' },
      { key: 'dmx.priority', label: 'sACN priority', type: 'number', min: 1, max: 200, step: 1, default: 100,
        help: 'When a lighting desk sends the same universe, receivers follow the higher number. Use a number below the desk to act as its backup.' },
      { key: 'dmx.merge', label: 'Merge with the lighting desk', type: 'select', default: 'off',
        options: [['off', 'Off'], ['htp', 'Highest level wins, channel by channel'], ['backup', 'Desk first: take over when it goes silent']],
        help: 'Combines the lights with the same universe from the desk chosen in Desk and tracking input. Let the desk send here and only this studio send to the lights.' },
      { key: 'dmx.hueKey', label: 'Hue Bridge key', type: 'text', default: '', max: 128, pattern: /^[A-Za-z0-9-]*$/,
        placeholder: 'Filled in by Pair with the Hue Bridge', invalid: 'Use the key the bridge gave.',
        help: 'As ordinary bulbs, the bridge passes on about ten colours a second for all of them together. An entertainment area, made in the Hue app, follows without that limit, with up to 20 lights.' },
      { key: 'dmx.hueClientKey', label: 'Hue entertainment key', type: 'hidden', default: '', max: 32 },
      { key: 'dmx.hueArea', label: 'Hue entertainment area', type: 'hidden', default: '', max: 36 },
      { key: 'dmx.nanoleafKeys', label: 'Nanoleaf keys', type: 'hidden', default: '', max: 8000 },
      { key: 'dmx.goveeParts', label: 'Pieces in each Govee lamp', type: 'number', min: 1, max: 84, step: 1, default: 1,
        help: 'At 1 every Govee lamp shows one colour. For strips and light bars with several segments, set how many colours each one should show. Lamps without segments stay on their last colour then, so put this back to 1 for them.' },
      { key: 'dmx.wledSound', label: 'Send the music to WLED', type: 'bool', default: false,
        help: 'WLED controllers with the audio reactive module set to receive (Sync, port 11988) follow the sound heard here. Works with every protocol, and while Send to lights is off.' },
    ],
  },
  {
    id: 'desk',
    title: 'Desk and tracking input',
    description:
      'Let a lighting desk or a stage tracking system move the controls of the studio. Choose the channels in Desk control below. Needs launch.py.',
    items: [
      { key: 'desk.protocol', label: 'Listen to a lighting desk', type: 'select', default: 'off',
        options: [['off', 'Off'], ['artnet', 'Art-Net'], ['sacn', 'sACN (E1.31)']] },
      { key: 'desk.triggers', label: 'Take cues from ArtTrigger', type: 'bool', default: false,
        help: 'Macro and show numbers take the cue with that number. The keys space, B and F are next cue, blackout and freeze.' },
      { key: 'desk.citp', label: 'Show cues and clips on the desk (CITP)', type: 'bool', default: false,
        help: 'Desks that speak CITP/MSEX list the cues and clips with pictures and can watch the program. They pick them with the channels set in Desk control.' },
      { key: 'desk.tracking', label: 'Tracking', type: 'select', default: 'off',
        options: [['off', 'Off'], ['psn', 'PosiStageNet (stage trackers)'], ['tuio', 'TUIO (touch tables, reacTIVision)']] },
      { key: 'desk.hands', label: 'Hands over a Leap Motion controller', type: 'bool', default: false,
        help: 'Reads the hand tracking service on the computer that runs the launcher. Each hand gives its place, height, fist, pinch and turn, to choose in Desk control.' },
      { key: 'desk.eyes', label: 'Eye tracker (Gazepoint)', type: 'bool', default: false,
        help: 'Reads where you look on the screen from Gazepoint Control on the same computer. Without an eye tracker, a camera can watch your eyes: see Live data.' },
    ],
  },
  {
    id: 'alerts',
    title: 'Alerts',
    description: 'For installations: a message to your phone or chat when the studio page closes or stops responding, an output window closes, the picture runs slowly or the sound stops, and again when it is over. Sent by the launcher, so it works while the page is stuck. Needs launch.py.',
    items: [
      { key: 'alerts.kind', label: 'Send through', type: 'select', default: 'json',
        options: [['json', 'A web address (JSON)'], ['ntfy', 'ntfy'], ['discord', 'Discord'], ['slack', 'Slack'], ['telegram', 'Telegram']] },
      { key: 'alerts.url', label: 'Address', type: 'text', default: '', max: 500, pattern: /^(https?:\/\/\S+)?$/, placeholder: 'Blank for off', invalid: 'Enter an address starting with http:// or https://.',
        help: 'The web hook of your channel, https://ntfy.sh/your-topic, or https://api.telegram.org/bot<token>/sendMessage. Anyone with it can post there. Kept in this browser as plain text, and included when you export settings.' },
      { key: 'alerts.chat', label: 'Telegram chat id', type: 'text', default: '', max: 80 },
      { key: 'alerts.name', label: 'Name of this installation', type: 'text', default: '', max: 80, placeholder: 'For example: Lobby wall' },
      { key: 'alerts.fps', label: 'Tell me below', type: 'number', unit: 'fps', min: 0, max: 240, step: 1, default: 20, help: 'After 30 seconds of a slower picture. 0 for never.' },
      { key: 'alerts.silence', label: 'Tell me after silence of', type: 'number', unit: 'min', min: 0, max: 1440, step: 1, default: 0, help: '0 for never.' },
    ],
  },
  {
    id: 'updates',
    title: 'Updates',
    description: 'For the portable studio. Copies from the Microsoft Store, Docker and Git are updated there.',
    items: [
      { key: 'updates.mode', label: 'New versions', type: 'select', default: 'tell',
        options: [['tell', 'Tell me'], ['auto', 'Download, and use it at the next start'], ['off', 'Do not look']],
        help: 'Looks at the project’s releases on GitHub about once a day. Nothing about you or your show is sent. EIDOLARIUM_UPDATES=off turns it off for everyone on this computer.' },
    ],
  },
  {
    id: 'obs',
    title: 'OBS Studio',
    description: 'Lets cues switch scenes and start recordings and streams in OBS, and OBS scenes take cues. In OBS turn on Tools › WebSocket Server Settings › Enable WebSocket server. A cue sends “obs scene Main” or “obs record start”.',
    items: [
      { key: 'obs.host', label: 'Address of OBS', type: 'text', default: '', max: 120, pattern: /^([A-Za-z0-9.-]+)?$/, placeholder: 'Blank for off, 127.0.0.1 for this computer', invalid: 'Enter an IP address or host name.' },
      { key: 'obs.port', label: 'Port', type: 'number', default: 4455, min: 1, max: 65535, step: 1 },
      { key: 'obs.password', label: 'Password', type: 'text', default: '', max: 200, placeholder: 'From Show Connect Info in OBS',
        help: 'Kept in this browser as plain text, and included when you export settings.' },
      { key: 'obs.follow', label: 'When OBS changes scene', type: 'select', default: 'off',
        options: [['off', 'Do nothing'], ['cue', 'Take the cue with the same name']],
        help: 'An OBS scene called “Cue 3” takes the third cue. Scenes that a cue here asked for do not count.' },
    ],
  },
  {
    id: 'mqtt',
    title: 'Live data (MQTT)',
    description: 'The broker of a home automation or sensor network. Its topics can drive controls and overlays, and cues and scripts can send to it. Choose topics in Live data on the Live stage. Needs launch.py.',
    items: [
      { key: 'mqtt.host', label: 'Broker address', type: 'text', default: '', max: 120, pattern: /^([A-Za-z0-9.-]+)?$/, placeholder: 'Blank for off', invalid: 'Enter an IP address or host name.' },
      { key: 'mqtt.port', label: 'Port', type: 'number', default: 1883, min: 1, max: 65535, step: 1, help: 'Usually 1883, or 8883 with encryption.' },
      { key: 'mqtt.tls', label: 'Encryption', type: 'select', default: 'off', options: [['off', 'Off'], ['on', 'Encrypted'], ['unchecked', 'Encrypted, certificate not checked']],
        help: 'Encrypted checks that the broker is the one it says it is, as a browser does. The last choice is for a broker of your own with a home-made certificate: nobody can listen in, but a stranger on the network could pose as the broker.' },
      { key: 'mqtt.user', label: 'User name', type: 'text', default: '', max: 120, placeholder: 'Blank for none' },
      { key: 'mqtt.password', label: 'Password', type: 'text', default: '', max: 120, placeholder: 'Blank for none',
        help: 'Kept in this browser as plain text, and included when you export settings.' },
    ],
  },
];

export const ITEMS = new Map(SECTIONS.flatMap((s) => s.items.map((item) => [item.key, { ...item, section: s.id }])));

export function defaults() {
  return Object.fromEntries([...ITEMS.values()].map((item) => [item.key, item.default]));
}

const COLOR = /^#[0-9a-f]{6}$/i;
const KEY = /^(Shift\+)?[A-Za-z][A-Za-z0-9]{0,24}$/;

// Returns a clean value for one setting, or undefined when the input is unusable.
export function coerce(key, value) {
  const item = ITEMS.get(key);
  if (!item) return undefined;
  switch (item.type) {
    case 'bool':
      return typeof value === 'boolean' ? value : undefined;
    case 'number':
    case 'range': {
      const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
      if (typeof n !== 'number' || !Number.isFinite(n)) return undefined;
      return Math.min(item.max, Math.max(item.min, n));
    }
    case 'select':
      if (item.legacy && typeof value === 'boolean') return item.legacy[String(value)];
      return item.options.some(([v]) => v === String(value)) ? String(value) : undefined;
    case 'color':
      return typeof value === 'string' && COLOR.test(value) ? value.toLowerCase() : undefined;
    case 'key':
      return value === '' || (typeof value === 'string' && KEY.test(value)) ? value : undefined;
    case 'text':
      return typeof value === 'string' && value.length <= (item.max || 160) && (!item.pattern || item.pattern.test(value.trim()))
        ? value.trim()
        : undefined;
    case 'display':
    case 'hidden':
      return typeof value === 'string' && value.length <= 160 ? value : undefined;
    default:
      return undefined;
  }
}

export function sanitize(raw) {
  const clean = defaults();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
  for (const [key, value] of Object.entries(raw)) {
    const v = coerce(key, value);
    if (v !== undefined) clean[key] = v;
  }
  return clean;
}

export function keyLabel(code) {
  if (!code) return 'None';
  const shift = code.startsWith('Shift+');
  const base = shift ? code.slice(6) : code;
  const names = {
    Space: 'Space', Period: '.', Comma: ',', Slash: '/', Backslash: '\\', BracketLeft: '[',
    BracketRight: ']', Equal: '=', Minus: '−', Semicolon: ';', Quote: "'", Backquote: '`',
    ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Enter: 'Enter', Escape: 'Esc',
  };
  const label =
    names[base] ||
    (base.startsWith('Key') ? base.slice(3) : base.startsWith('Digit') ? base.slice(5) : base);
  return (shift ? 'Shift ' : '') + label;
}

export function eventCode(e) {
  return (e.shiftKey ? 'Shift+' : '') + e.code;
}

// Two actions sharing a key would both fire; report the clash so the page can refuse it.
export function keyConflict(values, key, code) {
  if (!code) return null;
  for (const [id, label] of ACTIONS)
    if ('keys.' + id !== key && values['keys.' + id] === code) return label;
  if (values['keys.cueNumbers'] && /^Digit[1-9]$/.test(code)) return 'Take cue by number';
  return null;
}

export function readSettingsImport(text) {
  const data = JSON.parse(text);
  if (!isFormat(data?.format, 'eidolarium-settings') || !data.settings ||
      typeof data.settings !== 'object' || Array.isArray(data.settings))
    throw new Error('This is not an Eidolarium settings file.');
  return data;
}

export function createSettings(storage = globalThis.localStorage) {
  let values = defaults();
  try {
    const raw = storage?.getItem(SETTINGS_KEY);
    if (raw) values = sanitize(JSON.parse(raw));
  } catch {
    /* Unreadable preferences fall back to defaults. */
  }
  const listeners = new Set();
  let timer = 0;
  // The settings changed here since the last save. Only these are written over what
  // is stored, so that two studio tabs never undo each other's changes.
  const unsaved = new Set();
  function save() {
    clearTimeout(timer);
    const mine = [...unsaved];
    unsaved.clear();
    try {
      if (!storage) return false;
      let stored = null;
      try {
        stored = JSON.parse(storage.getItem(SETTINGS_KEY));
      } catch {
        /* Nothing readable is stored: write everything. */
      }
      if (stored && mine.length) {
        const old = values;
        values = sanitize({ ...stored, ...Object.fromEntries(mine.map((k) => [k, old[k]])) });
        const changed = Object.keys(values).filter((k) => old[k] !== values[k]);
        if (changed.length) emit(changed);
      }
      storage.setItem(SETTINGS_KEY, JSON.stringify(values));
      return true;
    } catch {
      /* Preferences are a convenience; the show keeps working without them. */
      return false;
    }
  }
  function emit(changed) {
    for (const fn of listeners) fn(changed, values);
  }
  function set(key, value) {
    const v = coerce(key, value);
    if (v === undefined || values[key] === v) return values[key];
    values = { ...values, [key]: v };
    unsaved.add(key);
    clearTimeout(timer);
    timer = setTimeout(save, 200);
    emit([key]);
    return v;
  }
  function replace(next) {
    const old = values;
    values = sanitize(next);
    unsaved.clear(); // All of it counts, whatever is stored.
    const saved = save();
    emit(Object.keys(values).filter((k) => old[k] !== values[k]));
    return saved;
  }
  return {
    get: (key) => values[key],
    // Live, read-only view for per-frame code; use set() to change a value.
    values: () => values,
    all: () => ({ ...values }),
    set,
    replace,
    reset(section) {
      if (!section) return replace({});
      const next = { ...values };
      for (const item of ITEMS.values()) if (item.section === section) next[item.key] = item.default;
      replace(next);
    },
    // Writes a pending change now; never overwrites storage with unchanged values.
    flush() {
      if (unsaved.size) save();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    // Takes on values another studio tab saved, without writing them back.
    adopt(text) {
      try {
        const old = values;
        const next = sanitize(JSON.parse(text));
        for (const key of unsaved) next[key] = old[key];
        values = next;
        emit(Object.keys(values).filter((k) => old[k] !== values[k]));
      } catch {
        /* Ignore a partial or foreign write. */
      }
    },
    exportJSON: () => JSON.stringify({ format: 'eidolarium-settings', version: 1, settings: values }, null, 2),
    importJSON(text) {
      const data = readSettingsImport(text);
      return replace({ ...values, ...data.settings });
    },
  };
}

// Canvas filter string for the master look, or '' when no filter is needed.
export function lookFilter(v) {
  const parts = [];
  const dim = v['look.dimmer'] * v['look.brightness'];
  if (dim !== 1) parts.push('brightness(' + dim.toFixed(3) + ')');
  if (v['look.contrast'] !== 1) parts.push('contrast(' + v['look.contrast'] + ')');
  if (v['look.saturation'] !== 1) parts.push('saturate(' + v['look.saturation'] + ')');
  if (v['look.hue']) parts.push('hue-rotate(' + v['look.hue'] + 'deg)');
  if (v['look.grayscale']) parts.push('grayscale(1)');
  if (v['look.invert']) parts.push('invert(1)');
  if (v['look.blur']) parts.push('blur(' + v['look.blur'] + 'px)');
  return parts.join(' ');
}

// The fixed LFO bands (sub, lowMid, highMid, air) take the gain, gate and
// smoothing too, with no weight of their own.
const BANDS = ['bass', 'mid', 'treble', 'level', 'sub', 'lowMid', 'highMid', 'air'];
// Returns a function that scales an analysed audio frame in place. Spectrum and
// waveform stay raw so presets that read them see the true input. Smoothing
// advances once per distinct time value, however many readers sample a frame.
export function createAudioShaper() {
  const held = Object.fromEntries(BANDS.map((b) => [b, 0]));
  const shaped = { ...held };
  let lastT = NaN;
  return function shapeAudio(signal, v, t) {
    const gain = v['audio.gain'],
      gate = v['audio.gate'],
      smooth = v['audio.smoothing'],
      rise = Math.max(smooth, v['audio.attack'] || 0),
      fall = Math.max(smooth, v['audio.release'] || 0);
    const weight = { bass: v['audio.bass'], mid: v['audio.mid'], treble: v['audio.treble'], level: 1, sub: 1, lowMid: 1, highMid: 1, air: 1 };
    if (gain === 1 && !gate && !rise && !fall && weight.bass === 1 && weight.mid === 1 && weight.treble === 1) {
      lastT = NaN;
      return signal;
    }
    const fresh = t !== lastT;
    lastT = t;
    for (const band of BANDS) {
      if (fresh) {
        const x = signal[band] || 0;
        const g = x <= gate ? 0 : gate ? (x - gate) / (1 - gate) : x;
        const target = Math.min(1, Math.max(0, g * gain * weight[band]));
        const k = target > held[band] ? rise : fall;
        held[band] = k ? held[band] * k + target * (1 - k) : target;
        shaped[band] = held[band];
      }
      signal[band] = shaped[band];
    }
    return signal;
  };
}

// Tap tempo: averages the gaps between recent taps; a long pause starts over.
export function tapTempo(taps, now) {
  const recent = taps.filter((t) => now - t < 2500).slice(-7);
  recent.push(now);
  if (recent.length < 2) return { taps: recent, bpm: null };
  const gaps = recent.slice(1).map((t, i) => t - recent[i]);
  const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const bpm = Math.round((60000 / avg) * 10) / 10;
  return { taps: recent, bpm: bpm >= 20 && bpm <= 300 ? bpm : null };
}

// Keyboard focus rules shared by shortcuts and Learn.
export const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
// True for fields where keys type text or choose options, so shortcuts stay out of the way.
export function typingTarget(t) {
  if (t?.closest?.('textarea,select,[contenteditable]:not([contenteditable="false"])')) return true;
  const input = t?.closest?.('input');
  return !!input && !['range', 'checkbox', 'radio', 'button', 'color', 'file', 'submit', 'reset'].includes(input.type);
}
