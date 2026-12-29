// Show control for the cue list: messages a cue sends when it is taken (OSC,
// MIDI, a web request), trigger-only cues that keep the current look, jumps
// to another cue when a cue ends, and the rehearsal log of late or missed
// cues. Pure logic, so it is unit tested in Node; app.js does the sending.
import { DROP_CHOICES } from './drops.js';
import { soundsOrder } from './sounds.js';
import { phoneOrder } from './crowd-lights.js';
import { readTimerOrder } from './stage-timers.js';
import { OBS_HELP, obsOrder } from './obs.js';

export const SEND_KINDS = [
  ['osc', 'OSC message'],
  ['midi', 'MIDI note or CC'],
  ['http', 'Web request (URL)'],
  ['camera', 'PTZ camera position'],
  ['projector', 'Projector command'],
  ['device', 'Command to another device'],
  ['obs', 'OBS Studio'],
  ['overlay', 'Overlay on, off, hit or spin'],
  ['mqtt', 'MQTT message'],
  ['picture', 'AI picture'],
  ['phones', 'Phones of the audience as lights'],
  ['prompter', 'Teleprompter'],
  ['timer', 'Stage timer'],
  ['sounds', 'Sounds from code, pictures and shaders'],
  ['drop', 'Drop effect'],
  ['say', 'Spoken cue'],
  ['sequence', 'Light sequence file'],
];
export const MAX_SENDS = 4;

const OSC_ADDRESS = /^\/[\x21-\x7e]{0,120}$/;
const clampInt = (x, a, b) => (Number.isInteger(x) && x >= a && x <= b ? x : null);

// One send, cleaned; throws on anything that would not go out as written.
export function cleanSend(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid cue send.');
  if (raw.kind === 'osc') {
    if (typeof raw.address !== 'string' || !OSC_ADDRESS.test(raw.address) || /[\s#*,?[\]{}]/.test(raw.address))
      throw new Error('OSC address must start with / and have no spaces.');
    const args = typeof raw.args === 'string' ? raw.args.slice(0, 200) : '';
    const host = typeof raw.host === 'string' ? raw.host.trim().slice(0, 120) : '';
    if (host && !/^[A-Za-z0-9.-]+$/.test(host)) throw new Error('Invalid OSC host.');
    const port = raw.port === undefined || raw.port === '' ? null : clampInt(Number(raw.port), 1, 65535);
    if (raw.port !== undefined && raw.port !== '' && port === null) throw new Error('Invalid OSC port.');
    const out = { kind: 'osc', address: raw.address };
    if (args.trim()) out.args = args.trim();
    if (host) out.host = host;
    if (port) out.port = port;
    return out;
  }
  if (raw.kind === 'midi') {
    const type = raw.type === 'cc' ? 'cc' : 'note';
    const channel = clampInt(Number(raw.channel), 1, 16),
      number = clampInt(Number(raw.number), 0, 127),
      value = clampInt(Number(raw.value ?? 127), 0, 127);
    if (channel === null || number === null || value === null) throw new Error('Invalid MIDI send.');
    return { kind: 'midi', type, channel, number, value };
  }
  if (raw.kind === 'camera') {
    const name = String(raw.name || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      preset = clampInt(Number(raw.preset), 1, 128);
    if (!name || preset === null) throw new Error('Type camera, its name and a position from 1 to 128.');
    return { kind: 'camera', name, preset };
  }
  if (raw.kind === 'projector' || raw.kind === 'device') {
    const name = String(raw.name || '').replace(/[\s:]+/g, ' ').trim().slice(0, 60),
      command = String(raw.command || '').trim().slice(0, 500);
    if (!name || !command) throw new Error('Type ' + raw.kind + ', its name, a colon and the command.');
    if (raw.kind === 'projector' && !projectorOrder(command)) throw new Error('Projectors take on, standby, close shutter, open shutter, input and its code, or light and a level from 0 to 100.');
    return { kind: raw.kind, name, command };
  }
  if (raw.kind === 'obs') {
    const command = String(raw.command || '').trim().slice(0, 500);
    if (!obsOrder(command)) throw new Error(OBS_HELP);
    return { kind: 'obs', command };
  }
  if (raw.kind === 'sequence') {
    const name = String(raw.name || '').replace(/\s+/g, ' ').trim().slice(0, 90);
    if (!name) throw new Error('Type sequence and the name of a light sequence, or off.');
    return { kind: 'sequence', name };
  }
  if (raw.kind === 'overlay') {
    const name = String(raw.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) throw new Error('Type overlay, its name, and on, off, hit or spin.');
    return { kind: 'overlay', name, on: raw.on !== false, ...(raw.hit === true && { hit: true }), ...(raw.spin === true && { spin: true }) };
  }
  if (raw.kind === 'picture') {
    const name = String(raw.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) throw new Error('Type picture and the name of an AI picture prompt, or picture off.');
    return { kind: 'picture', name };
  }
  if (raw.kind === 'sounds') {
    const command = String(raw.command || '').replace(/\s+/g, ' ').trim().slice(0, 50);
    if (!soundsOrder(command)) throw new Error('Type sounds, then music and the name of a tune, or music, picture or shader with on or off.');
    return { kind: 'sounds', command };
  }
  if (raw.kind === 'drop') {
    const name = String(raw.name || '').trim().toLowerCase();
    if (name && !DROP_CHOICES.some(([id]) => id === name)) throw new Error('Type drop, or drop and one of: ' + DROP_CHOICES.map(([id]) => id).join(', ') + '.');
    return { kind: 'drop', ...(name && { name }) };
  }
  if (raw.kind === 'say') {
    const text = String(raw.text || '').replace(/\s+/g, ' ').trim().slice(0, 280);
    if (!text) throw new Error('Type say and the sentence to speak, or say stop.');
    return { kind: 'say', text };
  }
  if (raw.kind === 'phones') {
    const command = String(raw.command || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 60);
    if (!phoneOrder(command)) throw new Error('Type phones and on, off, hit, picture, cover, or a look (steady, pulse, flash, halves, wave, sparkle, rainbow) with up to four colours like #ff2d55.');
    return { kind: 'phones', command };
  }
  if (raw.kind === 'timer') {
    const command = String(raw.command || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!readTimerOrder(command)) throw new Error('Type timer, its name and start, pause, reset, restart, +1:00, -1:00 or a new length such as 5:00.');
    return { kind: 'timer', command };
  }
  if (raw.kind === 'prompter') {
    const command = String(raw.command || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!command) throw new Error('Type prompter and start, stop, top, next, back, or the name of a part of the script.');
    return { kind: 'prompter', command };
  }
  if (raw.kind === 'mqtt') {
    const topic = String(raw.topic || '').trim();
    if (!topic || topic.length > 250 || /[\s+#]/.test(topic)) throw new Error('Type mqtt, a topic without spaces, + or #, and the message.');
    return { kind: 'mqtt', topic, value: String(raw.value ?? '').slice(0, 1000) };
  }
  if (raw.kind === 'http') {
    let url;
    try {
      url = new URL(String(raw.url || ''));
    } catch {
      throw new Error('Enter a full web address, starting with http:// or https://.');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Web requests use http:// or https://.');
    if (String(raw.url).length > 500) throw new Error('Web address is too long.');
    return { kind: 'http', method: raw.method === 'POST' ? 'POST' : 'GET', url: url.href };
  }
  throw new Error('Invalid cue send.');
}

// What a projector is told to do, in words, as [command, value]; null when it is not known.
export function projectorOrder(words) {
  const t = String(words || '').trim();
  const plain = { on: 'powerOn', standby: 'powerOff', off: 'powerOff', 'close shutter': 'shutterClose', 'open shutter': 'shutterOpen' }[t.toLowerCase()];
  if (plain) return [plain];
  const input = /^input\s+(\S.*)$/i.exec(t),
    light = /^light\s+(\d+)$/i.exec(t);
  if (input) return ['setInput', input[1]];
  return light && Number(light[1]) <= 100 ? ['light', Number(light[1])] : null;
}

// OSC arguments typed the way they read: whole numbers as int, decimals as
// float, true/false as int 1/0, anything else (or "quoted") as a string.
export function oscArgs(text = '') {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(text)) && out.length < 8) {
    if (m[1] !== undefined) out.push(m[1]);
    else if (/^-?\d+$/.test(m[2])) out.push(Number(m[2]));
    else if (/^-?\d*\.\d+(e-?\d+)?$/i.test(m[2])) out.push({ float: Number(m[2]) });
    else if (m[2] === 'true' || m[2] === 'false') out.push(m[2] === 'true' ? 1 : 0);
    else out.push(m[2]);
  }
  return out;
}

// MIDI bytes for a send: a note is note-on with the value as velocity.
export function midiBytes(send) {
  const status = (send.type === 'cc' ? 0xb0 : 0x90) | (send.channel - 1);
  return [status, send.number, send.value];
}

// The show-control fields of a cue, cleaned (used by readCueOptions).
export function readShowControl(c) {
  const out = {};
  if (c.sends !== undefined) {
    if (!Array.isArray(c.sends) || c.sends.length > MAX_SENDS) throw new Error('Invalid cue sends.');
    const sends = c.sends.map(cleanSend);
    if (sends.length) out.sends = sends;
  }
  if (c.keepLook !== undefined) {
    if (typeof c.keepLook !== 'boolean') throw new Error('Invalid trigger-only flag.');
    if (c.keepLook) out.keepLook = true;
  }
  if (c.jump !== undefined) {
    if (!Number.isInteger(c.jump) || c.jump < 0 || c.jump > 9999) throw new Error('Invalid cue jump.');
    out.jump = c.jump;
  }
  return out;
}

// Where a cue goes when it ends: its jump target if it has one (and that cue
// exists), otherwise null so the normal next cue follows.
export function followTarget(cue, count) {
  return cue && Number.isInteger(cue.jump) && cue.jump < count ? cue.jump : null;
}

// Rehearsal log: each take with when the plan expected it. Cues that a jump
// or a manual skip passed over are listed as missed.
export function createRehearsal() {
  let start = null,
    plan = 0,
    expectedIndex = null;
  const rows = [];
  return {
    get rows() {
      return rows;
    },
    reset() {
      rows.length = 0;
      start = null;
      plan = 0;
      expectedIndex = null;
    },
    // how: 'go' (manual), 'timer', 'follow', 'clock', 'jump'. seconds: this cue's
    // planned hold, or null when it waits for Go (then the next take has no plan).
    take(index, label, now, how, seconds, fade = 0, skip = () => false) {
      if (start === null) {
        start = now;
        plan = 0;
      }
      // A jump or a shuffled show skips cues on purpose; only a skip by hand counts as missed.
      if (expectedIndex !== null && index > expectedIndex && how !== 'jump' && how !== 'shuffle')
        for (let i = expectedIndex; i < index; i++) if (!skip(i)) rows.push({ cue: i + 1, label: '', at: null, planned: null, late: null, how: 'missed' });
      const at = (now - start) / 1000;
      const late = plan === null ? null : rows.length ? at - plan : 0;
      rows.push({ cue: index + 1, label, at: round(at), planned: plan === null ? null : round(plan), late: late === null ? null : round(late), how });
      plan = seconds === null ? null : at + (seconds || 0) + (fade || 0);
      expectedIndex = index + 1;
      return rows[rows.length - 1];
    },
    // Late by more than `tolerance` seconds, or missed.
    problems(tolerance = 1) {
      return rows.filter((r) => r.how === 'missed' || (r.late !== null && Math.abs(r.late) > tolerance));
    },
    csv() {
      const head = 'cue,label,taken_at_s,planned_at_s,late_s,how';
      const quote = (s) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
      return [head, ...rows.map((r) => [r.cue, quote(r.label), r.at ?? '', r.planned ?? '', r.late ?? '', r.how].join(','))].join('\n') + '\n';
    },
  };
}
const round = (x) => Math.round(x * 100) / 100;

// One-line text form of a send, for the cue panel:
//   /lights/go 1 0.5 "intro" @192.168.1.20:8000   (OSC; @host:port optional)
//   note 1 60 127   or   cc 1 20 64              (MIDI channel, number, value)
//   camera Stage left 3                          (a PTZ camera's name and position)
//   projector Main: close shutter                (or all; on, standby, open shutter, input 31, light 60)
//   device Switcher: Input 2                    (one of its commands by name, or the text to send)
//   obs scene Main camera                       (or record start, stream stop, mute Mic, …; obs.js)
//   overlay Sponsor logo on                     (or off, hit or spin)
//   picture Night city                          (an AI picture prompt, or off)
//   phones wave #ff2d55 #2d7dff                 (the audience's phones; or on, off, hit #ffffff)
//   timer Talk start                             (or pause, reset, restart, +1:00, -1:00, or a new length such as 5:00)
//   prompter start                              (or stop, top, next, back, or a part of the script)
//   sounds music Intro                          (a tune of the Sounds panel; or picture on, shader off, off)
//   drop shatter                              (a drop effect; or drop, for the one in Settings)
//   sequence Jingle bells                     (a light sequence file; or off, or with a time to start at: Jingle bells 1:30)
//   say Doors open in five minutes            (spoken by this computer; {cue}, {time} and other words are filled in)
//   mqtt home/lamp ON                           (topic, then the message)
//   https://example.com/hook   or   POST https://example.com/hook
export function parseSendText(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (t.startsWith('/')) {
    let rest = t;
    let host, port;
    const at = /\s@([A-Za-z0-9.-]+)(?::(\d+))?\s*$/.exec(rest);
    if (at) {
      host = at[1];
      port = at[2] ? Number(at[2]) : undefined;
      rest = rest.slice(0, at.index);
    }
    const [address, ...args] = rest.split(/\s+/);
    return cleanSend({ kind: 'osc', address, args: rest.slice(address.length).trim() || args.join(' '), host, port });
  }
  const midi = /^(note|cc)\s+(\d+)\s+(\d+)(?:\s+(\d+))?$/i.exec(t);
  if (midi)
    return cleanSend({ kind: 'midi', type: midi[1].toLowerCase(), channel: Number(midi[2]), number: Number(midi[3]), value: midi[4] === undefined ? 127 : Number(midi[4]) });
  const camera = /^camera\s+(.+?)\s+(\d+)$/i.exec(t);
  if (camera) return cleanSend({ kind: 'camera', name: camera[1], preset: Number(camera[2]) });
  const named = /^(projector|device)\s+([^:]+):\s*(.+)$/i.exec(t);
  if (named) return cleanSend({ kind: named[1].toLowerCase(), name: named[2], command: named[3] });
  const obs = /^obs\s+(.+)$/i.exec(t);
  if (obs) return cleanSend({ kind: 'obs', command: obs[1] });
  const overlay = /^overlay\s+(.+?)\s+(on|off|hit|spin)$/i.exec(t);
  if (overlay) return cleanSend({ kind: 'overlay', name: overlay[1], on: overlay[2].toLowerCase() !== 'off', hit: overlay[2].toLowerCase() === 'hit', spin: overlay[2].toLowerCase() === 'spin' });
  const picture = /^picture\s+(.+)$/i.exec(t);
  if (picture) return cleanSend({ kind: 'picture', name: picture[1] });
  const phones = /^phones\s+(.+)$/i.exec(t);
  if (phones) return cleanSend({ kind: 'phones', command: phones[1] });
  const words = /^prompter\s+(.+)$/i.exec(t);
  if (words) return cleanSend({ kind: 'prompter', command: words[1] });
  const timer = /^timer\s+(.+)$/i.exec(t);
  if (timer) return cleanSend({ kind: 'timer', command: timer[1] });
  const sounds = /^sounds\s+(.+)$/i.exec(t);
  if (sounds) return cleanSend({ kind: 'sounds', command: sounds[1] });
  const drop = /^drop(?:\s+(\S+))?$/i.exec(t);
  if (drop) return cleanSend({ kind: 'drop', name: drop[1] });
  const sequence = /^sequence\s+(.+)$/i.exec(t);
  if (sequence) return cleanSend({ kind: 'sequence', name: sequence[1] });
  const say = /^say\s+(.+)$/i.exec(t);
  if (say) return cleanSend({ kind: 'say', text: say[1] });
  const mqtt = /^mqtt\s+(\S+)(?:\s+(.*))?$/i.exec(t);
  if (mqtt) return cleanSend({ kind: 'mqtt', topic: mqtt[1], value: mqtt[2] || '' });
  const http = /^(?:(GET|POST)\s+)?(https?:\/\/\S+)$/i.exec(t);
  if (http) return cleanSend({ kind: 'http', method: (http[1] || 'GET').toUpperCase(), url: http[2] });
  throw new Error('Start with / for OSC, note or cc for MIDI, camera for a PTZ camera, projector, device, obs for OBS Studio, overlay for an overlay, picture for an AI picture, phones for the phones of the audience, prompter for the teleprompter, timer for a stage timer, sounds for the Sounds panel, drop for a drop effect, say for a spoken cue, sequence for a light sequence file, mqtt for an MQTT message, or http:// for a web request.');
}
export function sendText(send) {
  if (send.kind === 'sequence') return 'sequence ' + send.name;
  if (send.kind === 'osc')
    return [send.address, send.args, send.host ? '@' + send.host + (send.port ? ':' + send.port : '') : ''].filter(Boolean).join(' ');
  if (send.kind === 'obs') return 'obs ' + send.command;
  if (send.kind === 'overlay') return ['overlay', send.name, send.hit ? 'hit' : send.spin ? 'spin' : send.on ? 'on' : 'off'].join(' ');
  if (send.kind === 'picture') return 'picture ' + send.name;
  if (send.kind === 'phones') return 'phones ' + send.command;
  if (send.kind === 'prompter') return 'prompter ' + send.command;
  if (send.kind === 'timer') return 'timer ' + send.command;
  if (send.kind === 'sounds') return 'sounds ' + send.command;
  if (send.kind === 'drop') return ['drop', send.name].filter(Boolean).join(' ');
  if (send.kind === 'say') return 'say ' + send.text;
  if (send.kind === 'mqtt') return ['mqtt', send.topic, send.value].filter(Boolean).join(' ');
  if (send.kind === 'projector' || send.kind === 'device') return send.kind + ' ' + send.name + ': ' + send.command;
  if (send.kind === 'camera') return ['camera', send.name, send.preset].join(' ');
  if (send.kind === 'midi') return [send.type, send.channel, send.number, send.value].join(' ');
  return (send.method === 'POST' ? 'POST ' : '') + send.url;
}
