// What arrived from MIDI and OSC, in words, for the monitors in the MIDI panel
// and on Connections. Pure, so it is unit tested in Node.
import { OLD_OSC_ROOT } from './legacy-names.js';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
// MIDI note 60 is C4 (the convention most controllers print).
export const noteName = (n) => NOTE_NAMES[n % 12] + (Math.floor(n / 12) - 1);

const REALTIME = { 0xf8: 'Clock', 0xfa: 'Start', 0xfb: 'Continue', 0xfc: 'Stop', 0xfe: 'Active sensing', 0xff: 'Reset' };

// A short description of one MIDI message.
export function describeMidi(bytes) {
  const [status = 0, a = 0, b = 0] = bytes || [];
  if (REALTIME[status]) return REALTIME[status];
  if (status === 0xf1) return 'Timecode quarter frame';
  if (status === 0xf2) return 'Song position ' + (a + (b << 7));
  if (status >= 0xf0) return 'System 0x' + status.toString(16).toUpperCase();
  const type = status & 0xf0,
    ch = ' · ch ' + ((status & 15) + 1);
  if (type === 0x90 && b > 0) return 'Note ' + a + ' (' + noteName(a) + ') on, velocity ' + b + ch;
  if (type === 0x80 || type === 0x90) return 'Note ' + a + ' (' + noteName(a) + ') off' + ch;
  if (type === 0xb0) return 'CC ' + a + ' = ' + b + ch;
  if (type === 0xc0) return 'Program ' + a + ch;
  if (type === 0xe0) return 'Pitch bend ' + ((a + (b << 7)) - 8192) + ch;
  if (type === 0xa0) return 'Aftertouch note ' + a + ' = ' + b + ch;
  if (type === 0xd0) return 'Channel pressure ' + a + ch;
  return 'Status 0x' + status.toString(16).toUpperCase();
}

// What one OSC message did, from the bridge's log entry.
export function describeOsc({ address, args = [], command, refused }) {
  const text = address + (args.length ? ' ' + args.join(' ') : '');
  const result = refused
    ? 'refused: ' + refused + ' is not on the “Take OSC only from” list'
    : command
      ? '→ ' + command
      : address.startsWith('/eidolarium/') || address.startsWith(OLD_OSC_ROOT)
        ? 'no action (unknown address, or a button value of 0.5 or less)'
        : 'ignored (not a /eidolarium address)';
  return { text, result };
}

// A short rolling list. Repeats of the same message within `merge` ms fold into
// one line with a count, so a held fader or a running clock does not flood it.
export function createSignalLog({ limit = 40, merge = 250 } = {}) {
  let entries = [];
  let revision = 0;
  return {
    push(text, result, now = Date.now(), key = text) {
      const last = entries[0];
      if (last && last.key === key && now - last.time < merge) {
        last.text = text;
        last.result = result;
        last.time = now;
        last.count++;
      } else {
        entries.unshift({ key, text, result, time: now, count: 1 });
        if (entries.length > limit) entries.length = limit;
      }
      revision++;
    },
    clear() {
      entries = [];
      revision++;
    },
    get entries() {
      return entries;
    },
    get revision() {
      return revision;
    },
  };
}

// A merge key that keeps a fader's moves on one line: same kind, channel and number.
export function midiKey(bytes) {
  const [status = 0, a = 0] = bytes || [];
  if (status >= 0xf0) return 'sys:' + status;
  const type = status & 0xf0;
  if (type === 0xb0 || type === 0xa0) return type + ':' + (status & 15) + ':' + a;
  if (type === 0xe0 || type === 0xd0 || type === 0xc0) return type + ':' + (status & 15);
  return describeMidi(bytes);
}
