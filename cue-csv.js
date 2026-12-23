// The cue list as a spreadsheet: every cue on a row, to plan or print a show and
// bring the changes back. Pure logic, unit tested in Node.

import { readCueOptions } from './cue-timing.js';
import { splitRow } from './marker-import.js';
import { followMoves } from './show-flow.js';

const CONTROLS = ['intensity', 'scale', 'motion', 'hue'];
export const COLUMNS = ['cue', 'song', 'name', 'scene', 'scene id', 'starts', 'timecode', 'seconds', 'moves on', 'fade', 'curve', 'transition', 'pre-wait', 'color', 'tempo', 'notes', ...CONTROLS];

const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
// A cell that a spreadsheet would run as a formula is kept as text with a leading apostrophe.
const guard = (s) => (/^[=+\-@\t]/.test(s) ? "'" + s : s);
const unguard = (s) => (/^'[=+\-@\t]/.test(s) ? s.slice(1) : s);
function cell(v) {
  const s = typeof v === 'string' ? guard(v) : String(v ?? '');
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function cueCsv(cues, { sceneName = () => '', starts = [], timecode = () => '' } = {}) {
  const rows = cues.map((c, i) => [
    i + 1, c.song || '', c.label || '', sceneName(c.scene), c.scene, clock(starts[i] || 0), timecode(i), c.seconds,
    c.advance || 'timer', c.fade ?? '', c.curve || '', c.transition || '', c.preWait || '', c.color || '', c.bpm ?? '', c.notes || '',
    ...CONTROLS.map((k) => Math.round(c.controls[k] * 1000) / 1000),
  ]);
  return [COLUMNS, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

// Rows of a CSV with quoted cells, which may hold line breaks.
export function csvRows(text) {
  const lines = [];
  let line = '',
    quoted = false;
  for (const ch of String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')) {
    if (ch === '"') quoted = !quoted;
    if (ch === '\n' && !quoted) {
      lines.push(line);
      line = '';
    } else line += ch;
  }
  lines.push(line);
  const filled = lines.filter((l) => l.trim());
  if (!filled.length) return [];
  const head = filled[0];
  const sep = head.includes('\t') ? '\t' : head.includes(';') && !head.includes(',') ? ';' : ',';
  return filled.map((l) => splitRow(l, sep));
}

// Whether a file is a cue sheet rather than a list of markers.
export function isCueSheet(text) {
  const head = (csvRows(String(text).split(/\r?\n/, 1)[0])[0] || []).map((h) => h.toLowerCase());
  return head.includes('seconds') && (head.includes('scene') || head.includes('scene id'));
}

// Cues from a sheet. A row whose "cue" number is in the current list starts from
// that cue, so messages, jumps and anything without a column are kept; a missing
// column changes nothing. Returns { cues, problems }.
export function cuesFromCsv(text, current, { scenes, fallback }) {
  const [head, ...rows] = csvRows(text);
  const names = (head || []).map((h) => h.toLowerCase());
  if (!isCueSheet(text)) throw new Error('This file has no "seconds" and "scene" columns.');
  if (!rows.length) throw new Error('This cue sheet has no cues.');
  if (rows.length > 256) throw new Error('The cue list holds up to 256 cues; this sheet has ' + rows.length + '.');
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const byName = new Map(scenes.map((s) => [s.name.toLowerCase(), s]));
  const problems = [];
  const order = [];
  const cues = rows.map((row, r) => {
    const get = (name) => {
      const k = names.indexOf(name);
      return k < 0 ? undefined : unguard(row[k] ?? '').trim();
    };
    const where = 'Row ' + (r + 2) + ': ';
    const number = Number(get('cue'));
    const from = Number.isInteger(number) ? current[number - 1] : undefined;
    order.push(from ? number - 1 : -1);
    const cue = from ? structuredClone(from) : { scene: fallback, controls: {}, seconds: 20 };
    const id = get('scene id'),
      name = get('scene');
    // A changed scene name wins over the id beside it: names are what people edit.
    const known = byId.get(id);
    const scene = known && (!name || known.name.toLowerCase() === name.toLowerCase()) ? known : (name && byName.get(name.toLowerCase())) || known;
    if (scene) cue.scene = scene.id;
    else if ((id || name) && !from) problems.push(where + 'scene "' + (name || id) + '" is not in this studio; the current scene is used.');
    else if (id || name) problems.push(where + 'scene "' + (name || id) + '" is not in this studio; the cue keeps its scene.');
    const num = (column, key, lo, hi, { drop = false } = {}) => {
      const t = get(column);
      if (t === undefined) return;
      if (t === '') {
        if (drop) delete cue[key];
        return;
      }
      const n = Number(t.replace(',', '.'));
      if (!Number.isFinite(n) || n < lo || n > hi) problems.push(where + column + ' "' + t + '" is not between ' + lo + ' and ' + hi + '.');
      else cue[key] = n;
    };
    num('seconds', 'seconds', 0.1, 3600);
    cue.seconds = Math.round(cue.seconds * 100) / 100;
    num('fade', 'fade', 0, 60, { drop: true });
    num('pre-wait', 'preWait', 0, 600, { drop: true });
    num('tempo', 'bpm', 20, 300, { drop: true });
    for (const [column, key, max] of [['name', 'label', 72], ['song', 'song', 72], ['notes', 'notes', 500], ['curve', 'curve', 40], ['transition', 'transition', 60], ['color', 'color', 20], ['moves on', 'advance', 20]]) {
      const t = get(column);
      if (t === undefined) continue;
      if (t) cue[key] = t.slice(0, max);
      else delete cue[key];
    }
    const controls = { intensity: 0.7, scale: 0.5, motion: 0.5, hue: 0, ...cue.controls };
    for (const k of CONTROLS) {
      const t = get(k);
      if (!t) continue;
      const n = Number(t.replace(',', '.'));
      if (n >= 0 && n <= 1) controls[k] = n;
      else problems.push(where + k + ' "' + t + '" is not between 0 and 1.');
    }
    const clean = { scene: cue.scene, controls, seconds: cue.seconds };
    if (cue.label) clean.label = cue.label;
    // One bad cell loses that cell, not the whole sheet.
    const options = { ...cue };
    for (let tries = 0; ; tries++) {
      try {
        Object.assign(clean, readCueOptions(options));
        break;
      } catch (e) {
        const bad = ['curve', 'transition', 'color', 'advance'].find((k) => {
          try {
            readCueOptions({ [k]: options[k] });
            return false;
          } catch {
            return true;
          }
        });
        if (!bad || tries > 4) throw new Error(where + e.message);
        problems.push(where + '"' + options[bad] + '" is not a known ' + bad + '.');
        delete options[bad];
      }
    }
    return clean;
  });
  followMoves(cues, null, order);
  return { cues, problems, order };
}
