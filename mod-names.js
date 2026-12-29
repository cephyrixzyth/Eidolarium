// Names shared by performance-model.js and modulation.js, which need each other.
export const LFO_LIMIT = 16;
// What the hands do on the Play by hand panel, 0 to 1 (play-model.js), and the breath
// of the breathing guide (breath-guide.js).
export const PLAY_SOURCES = [
  ['playX', 'Hand: left to right'],
  ['playY', 'Hand: low to high'],
  ['playSpeed', 'Hand: how fast it moves'],
  ['playPress', 'Hand: how hard it presses'],
  ['playNotes', 'Hand: how many fingers or notes'],
  ['playLevel', 'Hand: note coming in and ringing out'],
  ['playBend', 'MIDI pitch wheel'],
  ['playWheel', 'MIDI modulation wheel'],
  ['breath', 'Breathing guide'],
];
