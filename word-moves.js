// Words of the text overlay that move with the music: each word arrives when it is
// sung, or on a beat, and goes on moving in the chosen style. Pure drawing.
export const WORD_MOVES = [
  ['none', 'None'],
  ['pop', 'Pop up'],
  ['jump', 'Jump on the beat'],
  ['drop', 'Drop from above'],
  ['rise', 'Rise from below'],
  ['swing', 'Swing in'],
  ['stretch', 'Stretch'],
  ['type', 'Letter by letter'],
  ['wave', 'Wave through the letters'],
  ['shake', 'Shake with the loudness'],
  ['fill', 'Fill with colour'],
  ['neon', 'Flicker on like neon'],
  ['glitch', 'Glitch'],
  ['break', 'Fly together and break apart'],
  ['scatter', 'Anywhere on the picture'],
  ['single', 'One word at a time'],
];
export const isWordMove = (v) => WORD_MOVES.some(([k]) => k === v) && v !== 'none';

const clamp = (v) => Math.min(1, Math.max(0, v));
/** Rises to 1 and shoots a little past it on the way. */
export const overshoot = (t) => {
  const x = clamp(t) - 1;
  return 1 + 2.7 * x * x * x + 1.7 * x * x;
};
const soften = (t) => 1 - (1 - clamp(t)) ** 3;
/** A steady random number from 0 to 1 for a word or letter. */
export const chance = (a, b = 0) => {
  const s = Math.sin(a * 127.1 + b * 311.7 + 1.7) * 43758.5453;
  return s - Math.floor(s);
};

/** When the words of a line without times arrive: one on every beat or half beat. */
export function arrivals(count, from, bpm) {
  const beat = 60_000 / (bpm >= 40 && bpm <= 260 ? bpm : 120);
  // A long line would take all day at one word a beat.
  const step = count > 8 ? beat / 2 : beat;
  return Array.from({ length: count }, (_, i) => from + i * step);
}

/** How a word stands `age` seconds after it arrived; null while it is not there. */
export function wordPose(style, { age, beat = 0, level = 0, amount = 1, i = 0 }) {
  const pose = { x: 0, y: 0, sx: 1, sy: 1, turn: 0, alpha: 1 };
  if (style === 'fill') return pose;
  if (age < 0) return null;
  const k = age / 0.28,
    pulse = Math.max(0, 1 - beat * 2.5); // strongest on the beat
  if (style === 'pop') {
    pose.sx = pose.sy = Math.max(0.01, 0.3 + 0.7 * overshoot(k)) + pulse * 0.06 * amount;
    pose.alpha = clamp(k * 3);
  } else if (style === 'jump') {
    pose.y = -Math.abs(Math.sin(Math.PI * clamp(beat * 2))) * 0.35 * amount * (0.4 + 0.6 * chance(i, 3)) - (1 - soften(k)) * 0.5;
    pose.sy = 1 + pulse * 0.12 * amount;
    pose.alpha = clamp(k * 3);
  } else if (style === 'drop' || style === 'rise') {
    pose.y = (style === 'drop' ? -1 : 1) * (1 - overshoot(k)) * 1.6 * amount;
    pose.alpha = clamp(k * 2);
  } else if (style === 'swing') {
    pose.turn = Math.exp(-age * 3) * Math.cos(age * 11) * 0.7 * amount;
    pose.alpha = clamp(k * 3);
  } else if (style === 'stretch') {
    pose.sx = 1 + (1 - soften(k)) * 1.8 * amount + pulse * 0.1 * amount;
    pose.sy = 1 - (1 - soften(k)) * 0.5;
    pose.alpha = clamp(k * 2);
  } else if (style === 'shake') {
    const step = Math.floor(age * 30);
    pose.x = (chance(step, i) - 0.5) * 0.35 * level * amount;
    pose.y = (chance(step, i + 50) - 0.5) * 0.35 * level * amount;
    pose.turn = (chance(step, i + 90) - 0.5) * 0.12 * level * amount;
    pose.sx = pose.sy = 1 + level * 0.15 * amount;
    pose.alpha = clamp(k * 3);
  } else if (style === 'neon') {
    // On and off a few times, well under three flashes a second, then steady.
    pose.alpha = age > 0.9 ? 1 : age < 0.12 || (age > 0.45 && age < 0.6) ? 1 : 0.25;
  } else if (style === 'single') {
    pose.sx = pose.sy = 0.6 + 0.4 * overshoot(k) + pulse * 0.08 * amount;
    pose.alpha = clamp(k * 4);
  } else if (style === 'scatter') {
    pose.turn = (chance(i, 7) - 0.5) * 0.5 * amount;
    pose.sx = pose.sy = (0.7 + chance(i, 9) * 1.1) * (0.5 + 0.5 * overshoot(k)) + pulse * 0.05 * amount;
    pose.alpha = clamp(k * 3) * clamp(1 - (age - 2.6) / 0.8);
  } else pose.alpha = clamp(k * 3);
  return pose;
}

/** Draws a line of words. `at` holds the time each word arrives, in ms; true while it moves.
 *  `leaving` is how far the line is on its way out, 0 to 1. */
export function drawMovingWords(ctx, { lines, at, now, style, amount = 1, x, y, lh, size, align, color, accent, w, h, beat = 0, level = 0, hit = 0, alpha = 1, leaving = 0 }) {
  const count = lines.reduce((n, l) => n + l.split(' ').length, 0);
  const arrived = at.filter((t) => t <= now).length;
  ctx.textAlign = 'left';
  let i = -1;
  const letters = (word, draw) => {
    let before = '';
    [...word].forEach((c, k) => {
      draw(c, ctx.measureText(before).width, k);
      before += c;
    });
  };
  const place = (word, wide, cx, cy, n) => {
    const age = (now - (at[n] ?? Infinity)) / 1000;
    const pose = wordPose(style, { age, beat, level, amount, i: n });
    if (!pose || pose.alpha <= 0) return;
    const newest = n === arrived - 1;
    ctx.save();
    ctx.globalAlpha = alpha * pose.alpha * (style === 'break' ? 1 : 1 - leaving);
    ctx.translate(cx + pose.x * size, cy + pose.y * size);
    if (pose.turn) ctx.rotate(pose.turn);
    if (pose.sx !== 1 || pose.sy !== 1) ctx.scale(pose.sx, pose.sy);
    ctx.fillStyle = newest && accent ? accent : color;
    const left = -wide / 2;
    if (style === 'fill') {
      // The part that is sung, up to the next word, in the second colour.
      const span = Math.min(1500, Math.max(120, (at[n + 1] ?? at[n] + 400) - at[n])),
        part = clamp((now - (at[n] ?? Infinity)) / span);
      ctx.fillStyle = color;
      ctx.globalAlpha *= part < 1 ? 0.55 : 1;
      if (part < 1) ctx.fillText(word, left, 0);
      ctx.globalAlpha = alpha * (1 - leaving);
      if (part > 0) {
        ctx.beginPath();
        ctx.rect(left - size * 0.2, -lh, (wide + size * 0.2) * part + size * 0.2 * (part >= 1), lh * 2);
        ctx.clip();
        ctx.fillStyle = accent || color;
        ctx.fillText(word, left, 0);
      }
    } else if (style === 'type') ctx.fillText([...word].slice(0, 1 + Math.floor(age * 28)).join(''), left, 0);
    else if (style === 'wave') letters(word, (c, dx, k) => ctx.fillText(c, left + dx, Math.sin(now / 260 - (n * 3 + k) * 0.6) * size * 0.13 * amount * (0.5 + level)));
    else if (style === 'break') {
      const away = leaving ? soften(leaving) : 1 - soften(age / 0.45);
      if (away <= 0.001) ctx.fillText(word, left, 0);
      else
        letters(word, (c, dx, k) => {
          const way = chance(n, k) * Math.PI * 2,
            far = size * (1 + chance(k, n + 20) * 3) * away * amount;
          ctx.save();
          ctx.globalAlpha *= 1 - away * 0.95;
          ctx.translate(left + dx + Math.cos(way) * far, Math.sin(way) * far);
          ctx.rotate((chance(k, n + 40) - 0.5) * 4 * away);
          ctx.fillText(c, 0, 0);
          ctx.restore();
        });
    } else if (style === 'glitch') {
      const shift = size * 0.07 * amount * Math.max(hit, 1 - soften(age / 0.35)) * (chance(Math.floor(now / 60), n) * 2 - 1);
      if (Math.abs(shift) > 0.4) {
        const full = ctx.globalAlpha;
        ctx.globalAlpha = full * 0.7;
        ctx.fillStyle = '#ff2050';
        ctx.fillText(word, left - shift, shift * 0.3);
        ctx.fillStyle = '#20e0ff';
        ctx.fillText(word, left + shift, -shift * 0.3);
        ctx.globalAlpha = full;
        ctx.fillStyle = color;
      }
      ctx.fillText(word, left, 0);
    } else ctx.fillText(word, left, 0);
    ctx.restore();
  };
  lines.forEach((line, row) => {
    const width = ctx.measureText(line).width,
      left = align === 'left' ? x : align === 'right' ? x - width : x - width / 2;
    let before = '';
    for (const word of line.split(' ')) {
      i++;
      const wide = ctx.measureText(word).width;
      if (style === 'single') {
        if (i === arrived - 1) {
          // As large as fits, where the text stands.
          const k = Math.min(2.2, (w * 0.86) / Math.max(1, wide));
          ctx.save();
          ctx.translate(align === 'left' ? x + (wide * k) / 2 : align === 'right' ? x - (wide * k) / 2 : x, y + ((lines.length - 1) * lh) / 2);
          ctx.scale(k, k);
          place(word, wide, 0, 0, i);
          ctx.restore();
        }
      } else if (style === 'scatter') {
        const cx = Math.min(w - wide * 0.8, Math.max(wide * 0.8, w * (0.12 + 0.76 * chance(i, 1)))),
          cy = h * (0.15 + 0.7 * ((i * 0.381966 + chance(i, 2) * 0.12) % 1));
        place(word, wide, cx, cy, i);
      } else place(word, wide, left + ctx.measureText(before).width + wide / 2, y + row * lh, i);
      before += word + ' ';
    }
  });
  // What moves on with the music never stands still.
  return leaving > 0 || arrived < count || now - (at[count - 1] ?? 0) < 1200 || ['pop', 'jump', 'stretch', 'shake', 'wave', 'glitch', 'single', 'scatter'].includes(style);
}
