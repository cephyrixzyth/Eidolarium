// The Karaoke overlay: the pictures of a CD+G, or lines that fill as they are
// sung with their notes above, the score, and who sings next.
import { CDG_HEIGHT, CDG_WIDTH, linesAt, praise } from './karaoke.js';

/** Puts the picture of a CD+G on a canvas; `clear` leaves its background out. */
export function paintCdg(canvas, cdg, clear) {
  if (canvas.width !== CDG_WIDTH) [canvas.width, canvas.height] = [CDG_WIDTH, CDG_HEIGHT];
  const g = canvas.getContext('2d'),
    image = g.createImageData(CDG_WIDTH, CDG_HEIGHT),
    d = image.data,
    { pixels, colours, background } = cdg;
  for (let i = 0; i < pixels.length; i++) {
    const c = pixels[i],
      [r, gr, b] = colours[c];
    d[i * 4] = r;
    d[i * 4 + 1] = gr;
    d[i * 4 + 2] = b;
    d[i * 4 + 3] = clear && c === background ? 0 : 255;
  }
  g.putImageData(image, 0, 0);
}
const clamp = (v) => Math.min(1, Math.max(0, v));

/** Draws the overlay in the box x, y (its middle), w × h. Returns true while something moves. */
export function drawKaraoke(ctx, o, { x, y, w, h, size, color, font, view }) {
  if (!view || view.phase === 'idle') return false;
  const left = x - w / 2,
    top = y - h / 2,
    sung = o.sung || '#ffd23f';
  const fit = (text, px, most) => {
    ctx.font = font(px);
    const wide = ctx.measureText(text).width;
    if (wide > most) ctx.font = font((px * most) / wide);
  };
  const outlined = (text, tx, ty, fill, px) => {
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, px * 0.14);
    ctx.strokeStyle = 'rgba(0,0,0,.8)';
    ctx.strokeText(text, tx, ty);
    ctx.fillStyle = fill;
    ctx.fillText(text, tx, ty);
  };
  ctx.textBaseline = 'middle';
  if (o.back) {
    ctx.fillStyle = o.back;
    ctx.fillRect(left, top, w, h);
  }
  if (view.phase === 'next' || view.phase === 'done') {
    ctx.textAlign = 'center';
    const rows = [];
    if (view.phase === 'done' && view.points !== null) rows.push([praise(view.points) + ', ' + view.singer + '!', 1.2, sung], [view.points.toLocaleString() + ' points', 1.5, color]);
    if (view.next) rows.push([view.phase === 'done' ? 'Next: ' + view.next.singer : view.next.singer, view.phase === 'done' ? 0.9 : 1.6, view.phase === 'done' ? color : sung], [[view.next.artist, view.next.title].filter(Boolean).join(' – '), 0.8, color]);
    if (view.startsIn > 0) rows.push(['Starts in ' + Math.ceil(view.startsIn) + ' s', 0.55, color]);
    if (o.queue !== false && view.later.length) rows.push(['Then: ' + view.later.slice(0, 4).map((q) => q.singer).join(', '), 0.55, color]);
    let at = y - (rows.reduce((n, [, k]) => n + k * size * 1.35, 0) / 2);
    for (const [text, k, fill] of rows) {
      const px = size * k;
      fit(text, px, w * 0.96);
      outlined(text, x, at + px * 0.67, fill, px);
      at += px * 1.35;
    }
    return view.startsIn > 0;
  }
  if (view.video?.readyState > 1 && o.video !== false) {
    const k = Math.max(w / view.video.videoWidth, h / view.video.videoHeight);
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, w, h);
    ctx.clip();
    ctx.drawImage(view.video, x - (view.video.videoWidth * k) / 2, y - (view.video.videoHeight * k) / 2, view.video.videoWidth * k, view.video.videoHeight * k);
    ctx.restore();
  }
  if (view.cdg) {
    // What a television showed: the edge of the picture stays outside.
    const [sx, sy] = view.shift,
      k = Math.min(w / 288, h / 192);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(o.clear ? view.cdgClear() : view.cdg(), 6 + sx, 12 + sy, 288, 192, x - 144 * k, y - 96 * k, 288 * k, 192 * k);
    return true;
  }
  const many = view.voices.length;
  view.voices.forEach((voice, n) => {
    const band = h / many,
      from = top + band * n,
      { line, next, wait, done } = linesAt(voice.lines, view.time),
      bars = o.notes !== false && voice.lines.some((l) => l.parts.some((p) => p.kind === 'note')),
      base = from + band - size * (o.nextLine === false ? 0.8 : 1.9),
      fill = n ? o.sung2 || '#6fd3ff' : sung;
    ctx.textAlign = 'left';
    if (line) {
      ctx.font = font(size);
      const wide = ctx.measureText(line.parts.map((p) => p.text).join('').trimEnd()).width,
        k = Math.min(1, (w * 0.96) / wide),
        px = size * k;
      ctx.font = font(px);
      let tx = x - (wide * k) / 2;
      const starts = tx;
      line.parts.forEach((p, i) => {
        const text = i ? p.text : p.text.trimStart(),
          pw = ctx.measureText(text).width,
          shown = text.replace(/~/g, '');
        outlined(shown, tx, base, color, px);
        if (done[i] > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(tx, base - px, pw * done[i], px * 2);
          ctx.clip();
          ctx.fillStyle = p.kind.endsWith('gold') ? '#fff3b0' : fill;
          ctx.fillText(shown, tx, base);
          ctx.restore();
        }
        tx += pw;
      });
      // Counts the singer in after a pause.
      if (wait > 0 && wait < 4 && view.time > 0.2) {
        ctx.fillStyle = fill;
        for (let i = 0; i < Math.ceil(wait); i++) {
          ctx.beginPath();
          ctx.arc(starts - px * (0.55 + i * 0.5), base, px * 0.14, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (bars) drawBars(ctx, { line, x: left + w * 0.04, w: w * 0.92, y: from + size * 0.3, h: Math.max(size, base - size * 1.1 - from - size * 0.3), time: view.time, fill, color, traces: view.traces.filter((t) => t.voice === n) });
    } else if (wait > 5 && Number.isFinite(wait) && view.time > 0.5) {
      // A long pause: how long it takes.
      ctx.fillStyle = 'rgba(255,255,255,.25)';
      ctx.fillRect(x - w * 0.2, base - size * 0.06, w * 0.4, size * 0.12);
      ctx.fillStyle = fill;
      ctx.fillRect(x - w * 0.2, base - size * 0.06, w * 0.4 * clamp(1 - wait / 20), size * 0.12);
    }
    if (next && o.nextLine !== false) {
      const px = size * 0.62;
      ctx.textAlign = 'center';
      fit(next.text, px, w * 0.96);
      ctx.save();
      ctx.globalAlpha *= 0.75;
      outlined(next.text, x, base + size * 1.05, color, px);
      ctx.restore();
    }
  });
  if (view.points !== null && o.points !== false) {
    ctx.textAlign = 'right';
    view.scores.forEach((s, i) => {
      ctx.font = font(size * 0.6);
      outlined(s.points.toLocaleString(), left + w * 0.98, top + size * (0.5 + i * 0.7), i ? o.sung2 || '#6fd3ff' : sung, size * 0.6);
    });
  }
  return true;
}
// The notes of a line as bars, higher ones higher up, and what was sung over them.
function drawBars(ctx, { line, x, w, y, h, time, fill, color, traces }) {
  const notes = line.parts.filter((p) => p.kind !== 'free'),
    span = Math.max(0.5, line.end - line.start),
    low = Math.min(...notes.map((p) => p.pitch)) - 2,
    high = Math.max(...notes.map((p) => p.pitch), low + 14) + 2,
    at = (t) => x + ((t - line.start) / span) * w,
    up = (p) => y + h * (1 - (p - low) / (high - low)),
    thick = Math.min(h * 0.09, (h / (high - low)) * 1.7);
  const bar = (a, b, p, colour, k = 1) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.roundRect(a, up(p) - (thick * k) / 2, Math.max(thick * 0.5, b - a - 2), thick * k, (thick * k) / 2);
    ctx.fill();
  };
  ctx.save();
  for (const p of notes) {
    ctx.globalAlpha = 0.35;
    bar(at(p.t), at(p.t + p.d), p.pitch, p.kind.endsWith('gold') ? '#ffe27a' : color);
    ctx.globalAlpha = 1;
  }
  for (const t of traces)
    for (const [from, to, pitch, hit] of t.trace) {
      if (to < line.start || from > line.end) continue;
      ctx.globalAlpha = hit ? 1 : 0.6;
      bar(at(Math.max(from, line.start)), at(Math.min(to, line.end)) + 2.5, Math.min(high - 1, Math.max(low + 1, pitch)), hit ? fill : '#ff6b6b', hit ? 0.8 : 0.4);
    }
  ctx.globalAlpha = 0.9;
  if (time >= line.start && time <= line.end) {
    ctx.fillStyle = color;
    ctx.fillRect(at(time) - 1, y, 2, h);
  }
  ctx.restore();
}
