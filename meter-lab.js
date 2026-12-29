// Displays of the sound, as an engine of the Workshop: columns, rings, needles,
// a scope for stereo, a spectrogram and more, drawn as an instrument would.
import { buildForm, clamp, colorAt, targets, validStops, validateOptions } from './lab-form.js';
import { turnHue } from './dot-painter.js';
import { NOTES } from './music-tones.js';

const limits = {
  bands: [6, 96, 1],
  gain: [0.2, 4, 0.01],
  fall: [0, 1, 0.01],
  hold: [0, 4, 0.05],
  low: [0, 0.9, 0.01],
  high: [0.1, 1, 0.01],
  wide: [0.1, 2, 0.01],
  tall: [0.05, 2, 0.01],
  size: [0.1, 3, 0.01],
  x: [-1, 1, 0.001],
  y: [-1, 1, 0.001],
  turn: [-180, 180, 0.5],
  gap: [0, 0.9, 0.01],
  thick: [0.2, 6, 0.01],
  glow: [0, 1, 0.01],
  plate: [0, 1, 0.01],
  flow: [-1, 1, 0.01],
  spin: [-1, 1, 0.005],
};
const NAMES = {
  bands: 'Bands',
  gain: 'Level',
  fall: 'Falls slowly',
  hold: 'Peaks stay, seconds',
  low: 'From the low notes',
  high: 'Up to the high notes',
  wide: 'Width',
  tall: 'Height',
  size: 'Size',
  x: 'Left or right',
  y: 'Down or up',
  turn: 'Turned',
  gap: 'Gaps',
  thick: 'Thickness of lines',
  glow: 'Glow',
  plate: 'Dark plate behind it',
  flow: 'Colours flow',
  spin: 'Turns',
};
export const DISPLAYS = {
  columns: 'Columns',
  blocks: 'Columns of small lamps',
  curve: 'A curve',
  ring: 'Columns in a ring',
  mountains: 'Mountains, one line behind the other',
  spectrogram: 'Spectrogram',
  wave: 'Wave',
  scope: 'Stereo scope',
  vu: 'Needle meters',
  ladder: 'Level meters, left and right',
  vfd: 'Display of a hi-fi',
  notes: 'Names of the notes',
};
const COLOURING = { level: 'By how loud', across: 'From low to high' };

export function meterDefaults() {
  return {
    display: 'columns', bands: 32, gain: 1, fall: 0.45, hold: 0.6, low: 0, high: 1,
    wide: 1, tall: 1, size: 1, x: 0, y: 0, turn: 0, gap: 0.25, thick: 1, glow: 0.35, plate: 0, flow: 0, spin: 0.05,
    mirror: false, labels: true, colouring: 'level',
    palette: ['#1de9b6', '#64f06a', '#ffe14a', '#ff8a30', '#ff3355'].map((color, i) => ({ color, at: i / 4 })),
  };
}
export function validateMeters(value) {
  const s = validateOptions(value, meterDefaults(), limits, { display: Object.keys(DISPLAYS), colouring: Object.keys(COLOURING) }, ['mirror', 'labels']);
  return { ...s, palette: validStops(value.palette ?? s.palette) };
}

/** n bands between `low` and `high` (parts of the range) out of a log spectrum of bytes. */
export function bandsOf(log, n, low = 0, high = 1) {
  const from = Math.min(low, high) * (log.length - 1),
    span = Math.max(0.05, Math.abs(high - low)) * (log.length - 1);
  return Array.from({ length: n }, (_, i) => {
    const a = from + (span * i) / Math.max(1, n - 1),
      k = Math.min(log.length - 1, Math.floor(a)),
      f = a - k;
    // Wider than one: the loudest inside.
    let most = log[k] * (1 - f) + (log[Math.min(log.length - 1, k + 1)] || 0) * f;
    for (let j = Math.ceil(a); j < a + span / n && j < log.length; j++) most = Math.max(most, log[j]);
    return most / 255;
  });
}
/** Loudness of one side in dB below full scale, as { rms, peak }. */
export function levelsOf(wave) {
  let [squares, peak] = [0, 0];
  for (const b of wave) {
    const v = Math.abs(b - 128) / 128;
    squares += v * v;
    if (v > peak) peak = v;
  }
  const db = (v) => Math.max(-60, 20 * Math.log10(v || 1e-6));
  return { rms: db(Math.sqrt(squares / wave.length)), peak: db(peak) };
}
/** How alike the two sides are: 1 the same, 0 nothing in common, -1 opposite. */
export function likeness(left, right) {
  let [ab, aa, bb] = [0, 0, 0];
  for (let i = 0; i < left.length; i++) {
    const [a, b] = [left[i] - 128, right[i] - 128];
    ab += a * b;
    aa += a * a;
    bb += b * b;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
/** Where a needle points (0 to 1) for a level: 0 VU at 0.71 of the way, as on the real ones. */
export const vuOf = (db, zero = -14) => clamp(Math.pow(10, (db - zero) / 20) * 0.71, 0, 1.04);

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateMeters, edit);
  const what = form.group('Display');
  form.select(what, 'display', 'Display', DISPLAYS);
  for (const key of ['bands', 'gain', 'fall', 'hold', 'low', 'high']) form.range(what, key, NAMES[key], limits[key]);
  form.check(what, 'mirror', 'Mirrored');
  form.check(what, 'labels', 'Show scales and names');
  const place = form.group('Place');
  for (const key of ['size', 'wide', 'tall', 'x', 'y', 'turn', 'spin']) form.range(place, key, NAMES[key], limits[key], key === 'turn' ? '°' : '');
  const look = form.group('Look');
  for (const key of ['gap', 'thick', 'glow', 'plate']) form.range(look, key, NAMES[key], limits[key]);
  form.select(look, 'colouring', 'Coloured', COLOURING);
  form.range(look, 'flow', NAMES.flow, limits.flow);
  form.palette(look);
  form.sync();
  return () => form.dispose();
}

const FLAT = new Uint8Array(1024).fill(128);
const ROWS = 256;
function player(canvas, initial, prepared, options = {}) {
  const g = canvas.getContext('2d');
  let s = initial,
    last = null,
    clock = 0,
    shown = [],
    peaks = [],
    needles = [0, 0],
    tops = [{ v: -60, at: 0 }, { v: -60, at: 0 }],
    notes = new Float64Array(12),
    lines = [],
    lineAt = 0,
    roll = null,
    rollAt = 0,
    colours = [],
    coloursOf = '';
  const css = (k) => colours[Math.round(clamp(k, 0, 1) * 63)];
  function paletteFor(hue, at) {
    const key = JSON.stringify([s.palette, hue, Math.round(at * 128)]);
    if (key === coloursOf) return;
    coloursOf = key;
    colours = Array.from({ length: 64 }, (_, i) => {
      let k = i / 63 + at;
      if (at) k = Math.abs(((((k + 1) % 2) + 2) % 2) - 1);
      return 'rgb(' + turnHue(colorAt(s.palette, k), hue).map(Math.round).join() + ')';
    });
  }
  const text = (words, x, y, size, align = 'center', colour = 'rgba(255,255,255,.75)') => {
    g.save();
    g.shadowBlur = 0;
    g.font = '600 ' + size + 'px system-ui, sans-serif';
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = colour;
    g.fillText(words, x, y);
    g.restore();
  };
  const across = (i, n) => (n > 1 ? i / (n - 1) : 0);

  // Every display draws around the middle, in a space w wide and h high.
  const draws = {
    columns(w, h, v) {
      const n = shown.length,
        step = w / n,
        wide = step * (1 - v.gap);
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + v.gap / 2) * step,
          tall = Math.max(h * 0.006, shown[i] * h);
        if (s.colouring === 'level') {
          const fill = g.createLinearGradient(0, h / 2, 0, s.mirror ? 0 : -h / 2);
          for (let k = 0; k <= 4; k++) fill.addColorStop(k / 4, css(k / 4));
          g.fillStyle = fill;
          if (s.mirror) g.fillStyle = css(shown[i]);
        } else g.fillStyle = css(across(i, n));
        if (s.mirror) g.fillRect(x, -tall / 2, wide, tall);
        else g.fillRect(x, h / 2 - tall, wide, tall);
        if (v.hold > 0) {
          const y = peaks[i].v * h,
            line = h * 0.012 * v.thick;
          g.fillStyle = s.colouring === 'level' ? css(peaks[i].v) : css(across(i, n));
          if (s.mirror) g.fillRect(x, -y / 2 - line, wide, line), g.fillRect(x, y / 2, wide, line);
          else g.fillRect(x, h / 2 - y - line, wide, line);
        }
      }
    },
    blocks(w, h, v) {
      const n = shown.length,
        rows = 20,
        step = w / n,
        high = h / rows,
        wide = step * (1 - v.gap);
      for (let i = 0; i < n; i++) {
        const lit = Math.round(shown[i] * rows),
          top = v.hold > 0 ? Math.round(peaks[i].v * rows) - 1 : -1;
        for (let r = 0; r < rows; r++) {
          const on = r < lit || r === top;
          g.globalAlpha = this.alpha * (on ? 1 : 0.09);
          g.fillStyle = css(s.colouring === 'level' ? r / (rows - 1) : across(i, n));
          const y = s.mirror ? null : h / 2 - (r + 1) * high;
          if (y === null) for (const side of [-1, 1]) g.fillRect(-w / 2 + (i + v.gap / 2) * step, side * (r + 0.5) * high * 0.5 - high * 0.2, wide, high * 0.5 * (1 - v.gap));
          else g.fillRect(-w / 2 + (i + v.gap / 2) * step, y, wide, high * (1 - v.gap));
        }
      }
      g.globalAlpha = this.alpha;
    },
    curve(w, h, v) {
      const n = shown.length,
        at = (i) => [-w / 2 + across(i, n) * w, s.mirror ? (-shown[i] * h) / 2 : h / 2 - shown[i] * h];
      const line = (side) => {
        g.beginPath();
        for (let i = 0; i < n; i++) {
          const [x, y] = at(i);
          if (!i) g.moveTo(x, y * side);
          else {
            const [px, py] = at(i - 1);
            g.bezierCurveTo((px + x) / 2, py * side, (px + x) / 2, y * side, x, y * side);
          }
        }
      };
      const fill = s.colouring === 'level' ? g.createLinearGradient(0, h / 2, 0, -h / 2) : g.createLinearGradient(-w / 2, 0, w / 2, 0);
      for (let k = 0; k <= 4; k++) fill.addColorStop(k / 4, css(k / 4));
      g.strokeStyle = g.fillStyle = fill;
      g.lineWidth = h * 0.012 * v.thick;
      for (const side of s.mirror ? [1, -1] : [1]) {
        line(side);
        g.stroke();
        g.lineTo(w / 2, s.mirror ? 0 : h / 2);
        g.lineTo(-w / 2, s.mirror ? 0 : h / 2);
        g.globalAlpha = this.alpha * 0.28;
        g.fill();
        g.globalAlpha = this.alpha;
      }
    },
    ring(w, h, v) {
      const n = shown.length,
        r = h * 0.24,
        many = s.mirror ? n * 2 : n;
      g.rotate(clock * v.spin);
      for (let j = 0; j < many; j++) {
        const i = j < n ? j : many - 1 - j,
          tall = Math.max(h * 0.006, shown[i] * h * 0.26),
          wide = ((2 * Math.PI * r) / many) * (1 - v.gap);
        g.save();
        g.rotate((j / many) * 2 * Math.PI);
        g.fillStyle = css(s.colouring === 'level' ? shown[i] : across(i, n));
        g.beginPath();
        g.moveTo(-wide / 2, -r);
        g.lineTo(wide / 2, -r);
        g.lineTo((wide / 2) * (1 + tall / r), -r - tall);
        g.lineTo((-wide / 2) * (1 + tall / r), -r - tall);
        g.fill();
        if (v.hold > 0) g.fillRect(-wide / 2, -r - peaks[i].v * h * 0.26 - h * 0.012 * v.thick, wide, h * 0.007 * v.thick);
        g.restore();
      }
      g.strokeStyle = css(0);
      g.lineWidth = h * 0.006 * v.thick;
      g.beginPath();
      g.arc(0, 0, r * 0.95, 0, 2 * Math.PI);
      g.stroke();
    },
    mountains(w, h, v) {
      g.lineJoin = 'round';
      // The oldest lies furthest back, so it comes first and is covered by the rest.
      for (let k = lines.length - 1; k >= 0; k--) {
        const row = lines[k],
          back = (k + lineAt) / 30,
          y = h * (0.42 - back * 0.8),
          near = s.mirror ? 1 - back * 0.45 : 1;
        g.beginPath();
        g.moveTo((-w / 2) * near, y);
        for (let i = 0; i < row.length; i++) {
          const u = (i + 0.5) / row.length,
            hill = Math.sin(Math.PI * u) ** 1.5; // flat towards both ends
          g.lineTo((u - 0.5) * w * near, y - row[i] * hill * h * 0.34 * near);
        }
        g.lineTo((w / 2) * near, y);
        g.globalCompositeOperation = 'destination-out';
        g.shadowBlur = 0;
        g.globalAlpha = 1;
        g.fill();
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = this.alpha * clamp((1 - back) * 3, 0, 1);
        g.strokeStyle = css(s.colouring === 'level' ? Math.max(...row) : back);
        g.lineWidth = h * 0.005 * v.thick;
        g.stroke();
      }
      g.globalAlpha = this.alpha;
    },
    spectrogram(w, h) {
      if (!roll) return;
      g.imageSmoothingEnabled = true;
      // The picture is a ring: the part after the newest column is the oldest.
      const cut = rollAt % ROWS,
        put = (from, many, x, wide) => many > 0 && g.drawImage(roll.canvas, from + 0.5, 0, Math.max(0.5, many - 1), 96, x, -h / 2, wide, h);
      const first = ROWS - cut;
      put(cut, first, -w / 2, (first / ROWS) * w + 0.5);
      put(0, cut, -w / 2 + (first / ROWS) * w, (cut / ROWS) * w);
      if (s.labels)
        for (const hz of [60, 250, 1000, 4000, 12000]) {
          const k = Math.log(hz / 30) / Math.log(16000 / 30),
            at = (k - v0.low) / (v0.high - v0.low || 1);
          if (at > 0 && at < 1) text(hz < 1000 ? hz + ' Hz' : hz / 1000 + ' kHz', w / 2 - h * 0.02, h / 2 - at * h, h * 0.035, 'right');
        }
    },
    wave(w, h, v, heard) {
      const data = heard.waveform?.length ? heard.waveform : FLAT,
        n = Math.min(512, data.length);
      // Begins where the wave rises through the middle, so that it stands still.
      let start = 0;
      for (let i = 1; i < data.length / 2; i++)
        if (data[i - 1] < 128 && data[i] >= 128) {
          start = i;
          break;
        }
      const span = Math.min(data.length - start, data.length / 2);
      const fill = g.createLinearGradient(-w / 2, 0, w / 2, 0);
      for (let k = 0; k <= 4; k++) fill.addColorStop(k / 4, css(s.colouring === 'level' ? clamp((heard.level || 0) * v.gain, 0, 1) : k / 4));
      g.strokeStyle = fill;
      g.lineWidth = h * 0.012 * v.thick;
      g.lineJoin = 'round';
      for (const side of s.mirror ? [1, -1] : [1]) {
        g.beginPath();
        for (let i = 0; i < n; i++) {
          const y = clamp(((data[start + Math.floor((i / n) * span)] - 128) / 128) * v.gain * 1.6, -1, 1);
          g[i ? 'lineTo' : 'moveTo'](-w / 2 + (i / (n - 1)) * w, (-y * side * h) / 2);
        }
        g.stroke();
      }
    },
    scope(w, h, v, heard) {
      const { left, right } = heard.stereo || { left: heard.waveform || FLAT, right: heard.waveform || FLAT },
        r = h * 0.42;
      g.strokeStyle = 'rgba(255,255,255,.22)';
      g.lineWidth = h * 0.003;
      if (s.labels) {
        g.beginPath();
        g.arc(0, -h * 0.05, r, 0, 2 * Math.PI);
        for (const a of [-1, 1]) g.moveTo(-r * 0.707, -h * 0.05 - a * r * 0.707), g.lineTo(r * 0.707, -h * 0.05 + a * r * 0.707);
        g.stroke();
        for (const [t, x] of [['L', -1], ['R', 1]]) text(t, x * r * 0.8, -h * 0.05 - r * 0.8, h * 0.045);
      }
      // Turned by an eighth: a sound in the middle stands upright.
      g.strokeStyle = g.fillStyle = css(clamp((heard.level || 0) * 1.4, 0, 1));
      g.lineWidth = h * 0.005 * v.thick;
      g.beginPath();
      const n = Math.min(1024, left.length, right.length);
      for (let i = 0; i < n; i++) {
        const [a, b] = [(left[i] - 128) / 128, (right[i] - 128) / 128],
          x = clamp((b - a) * 0.707 * v.gain * 1.6, -1, 1) * r,
          y = -h * 0.05 - clamp((a + b) * 0.707 * v.gain * 1.6, -1, 1) * r;
        g[i ? 'lineTo' : 'moveTo'](x, y);
      }
      g.stroke();
      if (s.labels) {
        const like = likeness(left, right),
          y = h * 0.45;
        g.fillStyle = 'rgba(255,255,255,.16)';
        g.fillRect(-r, y - h * 0.01, r * 2, h * 0.02);
        g.fillStyle = css(like < 0 ? 1 : 0.2);
        g.fillRect(like * r - h * 0.012, y - h * 0.022, h * 0.024, h * 0.044);
        text('-1', -r - h * 0.04, y, h * 0.035);
        text('+1', r + h * 0.04, y, h * 0.035);
      }
    },
    vu(w, h, v) {
      const wide = w * 0.47,
        high = Math.min(h, wide * 0.68);
      for (const side of [0, 1]) {
        g.save();
        g.translate((side - 0.5) * w * 0.51, 0);
        const face = g.createRadialGradient(0, high * 0.4, 0, 0, high * 0.2, wide * 0.7);
        face.addColorStop(0, '#fff3cf');
        face.addColorStop(1, '#c99a4c');
        g.fillStyle = face;
        g.beginPath();
        g.roundRect(-wide / 2, -high / 2, wide, high, high * 0.06);
        g.fill();
        g.shadowBlur = 0;
        g.clip();
        const foot = high * 0.62,
          long = high * 0.86,
          angle = (k) => (-0.8 + 1.6 * k) * 0.95,
          point = (k, r) => [Math.sin(angle(k)) * r, foot - Math.cos(angle(k)) * r];
        for (const [db, name] of [[-20, '20'], [-10, '10'], [-7, '7'], [-5, '5'], [-3, '3'], [-1, ''], [0, '0'], [1, ''], [2, ''], [3, '3']]) {
          const k = Math.pow(10, db / 20) * 0.71;
          g.strokeStyle = db > 0 ? '#c01c1c' : '#2a2218';
          g.lineWidth = high * 0.012;
          g.beginPath();
          g.moveTo(...point(k, long));
          g.lineTo(...point(k, long * 1.07));
          g.stroke();
          if (s.labels && name) text(name, ...point(k, long * 1.14), high * 0.07, 'center', db > 0 ? '#c01c1c' : '#2a2218');
        }
        const arc = (from, to, colour, thick) => {
          g.strokeStyle = colour;
          g.lineWidth = high * thick;
          g.beginPath();
          g.arc(0, foot, long, angle(from) - Math.PI / 2, angle(to) - Math.PI / 2);
          g.stroke();
        };
        arc(0.071, 0.71, '#2a2218', 0.012);
        arc(0.71, 1, '#c01c1c', 0.035);
        if (s.labels) text('VU', 0, high * 0.13, high * 0.13, 'center', '#2a2218'), text(side ? 'RIGHT' : 'LEFT', 0, high * 0.29, high * 0.05, 'center', '#2a2218');
        g.strokeStyle = 'rgba(0,0,0,.25)';
        g.lineWidth = high * 0.012 * v.thick;
        const needle = (dx) => (g.beginPath(), g.moveTo(dx, foot), g.lineTo(point(needles[side], long * 1.05)[0] + dx, point(needles[side], long * 1.05)[1]), g.stroke());
        needle(high * 0.02);
        g.strokeStyle = '#120d08';
        needle(0);
        g.fillStyle = '#2a2218';
        g.beginPath();
        g.arc(0, foot, high * 0.2, 0, 2 * Math.PI);
        g.fill();
        g.restore();
      }
    },
    ladder(w, h, v, heard) {
      const n = 48,
        high = h * 0.2,
        at = (db) => clamp((db + 48) / 51, 0, 1);
      for (const side of [0, 1]) {
        const y = side ? h * 0.03 : -h * 0.03 - high,
          lit = at(this.levels[side].rms + 4 + 20 * Math.log10(v.gain)),
          top = at(tops[side].v + 20 * Math.log10(v.gain));
        for (let i = 0; i < n; i++) {
          const k = (i + 0.5) / n,
            on = k <= lit || Math.abs(k - top) < 0.5 / n;
          g.globalAlpha = this.alpha * (on ? 1 : 0.1);
          g.fillStyle = css(k);
          g.fillRect(-w / 2 + (i + v.gap / 2) * (w / n), y, (w / n) * (1 - v.gap), high);
        }
        g.globalAlpha = this.alpha;
        if (s.labels) text(side ? 'R' : 'L', -w / 2 - h * 0.05, y + high / 2, h * 0.08);
      }
      if (s.labels) for (const db of [-40, -30, -20, -12, -6, -3, 0]) text(String(db), -w / 2 + at(db) * w, h * 0.3, h * 0.05);
    },
    vfd(w, h, v, heard) {
      const cyan = css(0.05),
        red = css(0.95);
      g.fillStyle = 'rgba(4,10,12,.92)';
      g.save();
      g.shadowBlur = 0;
      g.beginPath();
      g.roundRect(-w / 2, -h * 0.36, w, h * 0.72, h * 0.03);
      g.fill();
      g.restore();
      const n = Math.min(24, shown.length),
        rows = 12,
        left = -w * 0.47,
        wide = w * 0.62,
        pick = bandsNow(n);
      for (let i = 0; i < n; i++)
        for (let r = 0; r < rows; r++) {
          const on = r < Math.round(pick[i] * rows);
          g.globalAlpha = this.alpha * (on ? 1 : 0.07);
          g.fillStyle = r > rows - 3 ? red : cyan;
          g.fillRect(left + (i * wide) / n, h * 0.2 - r * h * 0.042, (wide / n) * 0.78, h * 0.026);
        }
      g.globalAlpha = this.alpha;
      if (s.labels) ['60', '250', '1k', '4k', '12k'].forEach((t, i) => text(t, left + (wide * [0.11, 0.34, 0.56, 0.78, 0.95][i]), h * 0.275, h * 0.036, 'center', cyan));
      // Left and right as two rows that grow from the middle, and the tempo.
      for (const side of [0, 1])
        for (let i = 0; i < 16; i++) {
          const on = i / 16 < clamp((this.levels[side].rms + 44) / 44, 0, 1);
          g.globalAlpha = this.alpha * (on ? 1 : 0.07);
          g.fillStyle = i > 12 ? red : cyan;
          g.beginPath();
          const x = w * 0.19 + i * w * 0.0175,
            y = (side ? 0.09 : 0.0) * h;
          g.moveTo(x + h * 0.012, y);
          g.lineTo(x + w * 0.013 + h * 0.012, y);
          g.lineTo(x + w * 0.013, y + h * 0.05);
          g.lineTo(x, y + h * 0.05);
          g.fill();
        }
      g.globalAlpha = this.alpha;
      if (s.labels) {
        text('L', w * 0.175, h * 0.025, h * 0.045, 'center', cyan);
        text('R', w * 0.175, h * 0.115, h * 0.045, 'center', cyan);
        const { chord, key } = heard.tones || {};
        text(key ? NOTES[key.root] + (key.minor ? ' MINOR' : ' MAJOR') : 'STEREO', w * 0.19, -h * 0.2, h * 0.08, 'left', cyan);
        text(chord ? NOTES[chord.root] + chord.kind : '---', w * 0.19, -h * 0.09, h * 0.08, 'left', cyan);
      }
      g.fillStyle = css(0.6);
      if ((heard.hit || 0) > 0.4) g.fillRect(w * 0.43, -h * 0.24, h * 0.06, h * 0.06);
    },
    notes(w, h, v) {
      const step = w / 12;
      for (let i = 0; i < 12; i++) {
        const k = notes[i],
          x = -w / 2 + (i + 0.5) * step,
          sharp = [1, 3, 6, 8, 10].includes(i),
          r = step * (0.12 + 0.34 * k) * (1 - v.gap * 0.4) * v.thick ** 0.3;
        g.fillStyle = css(s.colouring === 'level' ? k : i / 11);
        g.globalAlpha = this.alpha * (0.15 + 0.85 * k);
        g.beginPath();
        g.arc(x, -k * h * 0.22 - (sharp ? h * 0.06 : 0), r, 0, 2 * Math.PI);
        g.fill();
        g.globalAlpha = this.alpha * (0.35 + 0.65 * k);
        if (s.labels) text(NOTES[i], x, h * 0.2, step * (0.3 + 0.16 * k), 'center', '#fff');
      }
      g.globalAlpha = this.alpha;
    },
  };
  let v0 = s,
    logNow = new Uint8Array(64);
  const bandsNow = (n) => bandsOf(logNow, n, v0.low, v0.high).map((x) => clamp(x * v0.gain, 0, 1));
  return {
    setSettings(next) {
      s = next;
    },
    clearHistory() {
      last = null;
      clock = lineAt = rollAt = 0;
      shown = [];
      peaks = [];
      lines = [];
      roll = null;
      return true;
    },
    render(t, controls, audio, animated = {}) {
      const v = (v0 = { ...s, ...animated }),
        heard = audio || {},
        { width: cw, height: ch } = canvas,
        dt = last === null ? 0 : t < last ? 0 : Math.min(options.offline ? 1 : 0.1, t - last);
      last = t;
      clock += dt * (0.45 + 1.375 * controls.motion);
      logNow = heard.logSpectrum?.length ? heard.logSpectrum : new Uint8Array(64);
      const n = Math.round(v.bands),
        now = bandsNow(n);
      if (shown.length !== n) (shown = now.map(() => 0)), (peaks = now.map(() => ({ v: 0, at: 0 })));
      const drop = Math.exp(-dt / (0.02 + v.fall * 0.5));
      for (let i = 0; i < n; i++) {
        shown[i] = Math.max(now[i], shown[i] * drop);
        const p = peaks[i];
        if (shown[i] >= p.v) (p.v = shown[i]), (p.at = clock);
        else if (clock - p.at > v.hold) p.v = Math.max(shown[i], p.v - dt * 0.8);
      }
      const sides = heard.stereo || { left: heard.waveform || FLAT, right: heard.waveform || FLAT },
        levels = [levelsOf(sides.left), levelsOf(sides.right)];
      levels.forEach((l, i) => {
        // A needle takes about a third of a second to get there.
        needles[i] += (vuOf(l.rms, -14 - 20 * Math.log10(v.gain)) - needles[i]) * (1 - Math.exp(-dt / 0.075));
        if (l.peak >= tops[i].v) (tops[i].v = l.peak), (tops[i].at = clock);
        else if (clock - tops[i].at > v.hold) tops[i].v = Math.max(l.peak, tops[i].v - dt * 24);
      });
      const strong = (heard.level || 0) > 0.02 ? heard.tones?.notes : null;
      for (let i = 0; i < 12; i++) notes[i] = Math.max(clamp((strong?.[i] || 0) * v.gain, 0, 1), notes[i] * drop);
      paletteFor(controls.hue, clock * v.flow * 0.2);
      if (s.display === 'mountains') {
        lineAt += dt * 14 * (0.5 + controls.motion);
        while (lineAt >= 1 || !lines.length) {
          lines.unshift([...shown]);
          lineAt = Math.max(0, lineAt - 1);
        }
        lines.length = Math.min(lines.length, 30);
      }
      if (s.display === 'spectrogram') {
        roll ||= Object.assign(document.createElement('canvas'), { width: ROWS, height: 96 }).getContext('2d');
        const to = Math.floor(clock * 40),
          column = bandsNow(96);
        for (let at = Math.max(rollAt, to - ROWS); at < to; at++) {
          roll.clearRect(at % ROWS, 0, 1, 96);
          column.forEach((k, i) => {
            roll.globalAlpha = clamp(k * 1.6, 0, 1);
            roll.fillStyle = css(k);
            roll.fillRect(at % ROWS, 95 - i, 1, 1);
          });
        }
        rollAt = to;
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, cw, ch);
      const size = v.size * (0.5 + controls.scale),
        w = cw * 0.8 * v.wide * size,
        h = ch * 0.75 * v.tall * size;
      g.save();
      g.translate(cw * (0.5 + v.x / 2), ch * (0.5 - v.y / 2));
      g.rotate((v.turn * Math.PI) / 180);
      if (v.plate > 0) {
        g.fillStyle = 'rgba(8,10,14,' + v.plate + ')';
        g.beginPath();
        g.roundRect(-w / 2 - h * 0.08, -h * 0.56, w + h * 0.16, h * 1.12, h * 0.04);
        g.fill();
      }
      draws.alpha = g.globalAlpha = Math.min(1, 0.61 + 0.6 * controls.intensity);
      draws.levels = levels;
      if (v.glow > 0 && !['blocks', 'spectrogram', 'vfd', 'ladder', 'vu'].includes(s.display)) (g.shadowBlur = v.glow * h * 0.06), (g.shadowColor = css(0.5));
      draws[s.display](w, h, v, heard);
      g.restore();
    },
    dispose() {},
  };
}

export const meterLab = {
  id: 'meters',
  title: 'Displays of the sound',
  defaults: meterDefaults,
  validate: validateMeters,
  motionTargets: targets(Object.fromEntries(['gain', 'fall', 'low', 'high', 'wide', 'tall', 'size', 'x', 'y', 'turn', 'gap', 'thick', 'glow', 'plate', 'flow', 'spin'].map((k) => [k, NAMES[k]])), limits, meterDefaults()),
  mountEditor: editor,
  createPlayer: player,
};
