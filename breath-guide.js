// A guide to breathe with: a shape that grows while you breathe in and shrinks while
// you breathe out, at a chosen pace. Its size is also a source for the controls.
export const BREATHS = {
  calm: ['Calm: 4 in, 6 out', [4, 0, 6, 0]],
  even: ['Even: 5.5 in, 5.5 out', [5.5, 0, 5.5, 0]],
  box: ['Box: 4 in, 4 hold, 4 out, 4 hold', [4, 4, 4, 4]],
  long: ['Long: 4 in, 7 hold, 8 out', [4, 7, 8, 0]],
  own: ['Your own', [4, 2, 6, 2]],
};
export const BREATH_STYLES = [
  ['circle', 'Circle'],
  ['flower', 'Flower'],
  ['ring', 'Ring with a bead'],
  ['wave', 'Wave'],
];
export const BREATH_WORDS = ['Breathe in', 'Hold', 'Breathe out', 'Hold'];
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 10) / 10)) : d);

/** What a guide keeps with the show. */
export function cleanBreath(o) {
  const out = { pace: Object.hasOwn(BREATHS, o.pace) ? o.pace : 'calm', style: BREATH_STYLES.some(([v]) => v === o.style) ? o.style : 'circle' };
  if (out.pace === 'own') {
    const own = BREATHS.own[1],
      given = Array.isArray(o.steps) ? o.steps : [];
    // Breathing in and out take at least a second; the pauses can be left out.
    out.steps = own.map((d, i) => num(given[i], i % 2 ? 0 : 1, 30, d));
  }
  if (Array.isArray(o.words)) {
    const words = BREATH_WORDS.map((d, i) => (typeof o.words[i] === 'string' ? o.words[i].slice(0, 40) : d));
    if (words.some((w, i) => w !== BREATH_WORDS[i])) out.words = words;
  }
  if (o.silent === true) out.silent = true;
  if (o.counts === true) out.counts = true;
  return out;
}
export const stepsOf = (o) => (o.pace === 'own' && o.steps) || BREATHS[o.pace]?.[1] || BREATHS.calm[1];
/** Where the breath is `t` seconds after the start: { phase (0 to 3), left (s), level (0 empty to 1 full), round }. */
export function breathAt(steps, t) {
  const all = steps.reduce((a, b) => a + b, 0);
  let at = ((t % all) + all) % all,
    phase = 0;
  while (phase < 3 && at >= steps[phase]) at -= steps[phase++];
  const part = steps[phase] ? Math.min(1, at / steps[phase]) : 1,
    soft = 0.5 - 0.5 * Math.cos(Math.PI * part);
  return { phase, left: Math.max(0, steps[phase] - at), level: [soft, 1, 1 - soft, 0][phase], round: Math.floor(t / all) };
}

/** Draws the guide `size` high with its middle at x, y. */
export function drawBreath(ctx, o, { x, y, size, color, font, seconds }) {
  const steps = stepsOf(o),
    b = breathAt(steps, seconds),
    full = ctx.globalAlpha,
    r = size * (0.2 + 0.28 * b.level);
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = ctx.strokeStyle = color;
  if (o.style === 'flower') {
    ctx.globalAlpha = full * 0.22;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + b.level * 0.8 - 0.4,
        away = r * 0.5;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * away, Math.sin(a) * away, r * 0.5, 0, 7);
      ctx.fill();
    }
  } else if (o.style === 'ring') {
    // The bead goes round once for each breath, a part of the ring for each step.
    const all = steps.reduce((p, c) => p + c, 0),
      big = size * 0.42,
      done = (seconds % all) / all;
    ctx.lineWidth = size * 0.012;
    ctx.globalAlpha = full * 0.3;
    ctx.beginPath();
    ctx.arc(0, 0, big, 0, 7);
    ctx.stroke();
    let at = 0;
    ctx.globalAlpha = full * 0.8;
    for (const s of steps) {
      if (s) {
        const a = (at / all) * 2 * Math.PI - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * big * 0.95, Math.sin(a) * big * 0.95);
        ctx.lineTo(Math.cos(a) * big * 1.05, Math.sin(a) * big * 1.05);
        ctx.stroke();
      }
      at += s;
    }
    ctx.globalAlpha = full;
    ctx.beginPath();
    ctx.arc(Math.cos(done * 2 * Math.PI - Math.PI / 2) * big, Math.sin(done * 2 * Math.PI - Math.PI / 2) * big, size * 0.035, 0, 7);
    ctx.fill();
    ctx.globalAlpha = full * 0.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.75, 0, 7);
    ctx.fill();
  } else if (o.style === 'wave') {
    // What comes is to the right, what was to the left; the bead rides on it.
    const wide = size * 1.6,
      high = (t) => size * (0.25 - 0.5 * breathAt(steps, t).level);
    ctx.lineWidth = size * 0.015;
    const line = ctx.createLinearGradient(-wide / 2, 0, wide / 2, 0);
    line.addColorStop(0, 'transparent');
    line.addColorStop(0.3, color);
    line.addColorStop(0.8, color);
    line.addColorStop(1, 'transparent');
    ctx.strokeStyle = line;
    ctx.globalAlpha = full * 0.6;
    ctx.beginPath();
    for (let i = 0; i <= 120; i++) ctx.lineTo((i / 120 - 0.5) * wide, high(seconds + (i / 120 - 0.5) * 16));
    ctx.stroke();
    ctx.globalAlpha = full;
    ctx.beginPath();
    ctx.arc(0, high(seconds), size * 0.04, 0, 7);
    ctx.fill();
  } else {
    ctx.globalAlpha = full * 0.25;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 7);
    ctx.fill();
    ctx.globalAlpha = full * 0.9;
    ctx.lineWidth = size * 0.01;
    ctx.stroke();
    // The places it reaches, full and empty.
    ctx.globalAlpha = full * 0.25;
    ctx.lineWidth = size * 0.004;
    for (const edge of [0.2, 0.48]) {
      ctx.beginPath();
      ctx.arc(0, 0, size * edge, 0, 7);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = full;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const words = (o.words || BREATH_WORDS)[b.phase],
    under = o.style === 'wave' ? size * 0.42 : 0;
  if (!o.silent && words) {
    ctx.font = font(size * 0.062);
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = size * 0.02;
    ctx.fillText(words, 0, under - (o.counts ? size * 0.035 : 0), size * 1.4);
  }
  if (o.counts) {
    ctx.font = font(size * 0.08);
    ctx.fillText(String(Math.max(1, Math.ceil(b.left - 1e-6))), 0, under + (o.silent ? 0 : size * 0.05));
  }
  ctx.restore();
}
