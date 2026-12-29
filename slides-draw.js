// Paints a slide that slides-file.js has read onto a 2D canvas.
import { EMU } from './slides-file.js';

const FACES = { calibri: 'Calibri, Carlito, "Segoe UI", system-ui, sans-serif', cambria: 'Cambria, Caladea, Georgia, serif', arial: 'Arial, "Liberation Sans", Helvetica, sans-serif', 'times new roman': '"Times New Roman", "Liberation Serif", serif', 'courier new': '"Courier New", "Liberation Mono", monospace' };
const family = (face) => FACES[String(face || '').toLowerCase()] || '"' + String(face || 'Calibri').replace(/["\\]/g, '') + '", Calibri, Carlito, "Segoe UI", system-ui, sans-serif';

function points(shape, w, h, a) {
  const s = Math.min(w, h), v = (key, d) => a[key] ?? d;
  const P = {
    triangle: () => [[w * v('adj', 0.5), 0], [w, h], [0, h]],
    rtTriangle: () => [[0, 0], [w, h], [0, h]],
    diamond: () => [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]],
    parallelogram: () => { const d = s * v('adj', 0.25); return [[d, 0], [w, 0], [w - d, h], [0, h]]; },
    trapezoid: () => { const d = s * v('adj', 0.25); return [[d, 0], [w - d, 0], [w, h], [0, h]]; },
    hexagon: () => { const d = s * v('adj', 0.25); return [[d, 0], [w - d, 0], [w, h / 2], [w - d, h], [d, h], [0, h / 2]]; },
    octagon: () => { const d = s * v('adj', 0.29289); return [[d, 0], [w - d, 0], [w, d], [w, h - d], [w - d, h], [d, h], [0, h - d], [0, d]]; },
    homePlate: () => { const d = s * v('adj', 0.5); return [[0, 0], [w - d, 0], [w, h / 2], [w - d, h], [0, h]]; },
    chevron: () => { const d = s * v('adj', 0.5); return [[0, 0], [w - d, 0], [w, h / 2], [w - d, h], [0, h], [d, h / 2]]; },
    rightArrow: () => { const t = h * (1 - v('adj1', 0.5)) / 2, d = s * v('adj2', 0.5); return [[0, t], [w - d, t], [w - d, 0], [w, h / 2], [w - d, h], [w - d, h - t], [0, h - t]]; },
    leftArrow: () => P.rightArrow().map(([x, y]) => [w - x, y]),
    downArrow: () => { const t = w * (1 - v('adj1', 0.5)) / 2, d = s * v('adj2', 0.5); return [[t, 0], [w - t, 0], [w - t, h - d], [w, h - d], [w / 2, h], [0, h - d], [t, h - d]]; },
    upArrow: () => P.downArrow().map(([x, y]) => [x, h - y]),
    leftRightArrow: () => { const t = h * (1 - v('adj1', 0.5)) / 2, d = s * v('adj2', 0.5); return [[0, h / 2], [d, 0], [d, t], [w - d, t], [w - d, 0], [w, h / 2], [w - d, h], [w - d, h - t], [d, h - t], [d, h]]; },
    plus: () => { const d = s * v('adj', 0.25); return [[d, 0], [w - d, 0], [w - d, d], [w, d], [w, h - d], [w - d, h - d], [w - d, h], [d, h], [d, h - d], [0, h - d], [0, d], [d, d]]; },
  };
  const star = /^star(\d+)$/.exec(shape);
  if (star || shape === 'pentagon') {
    const n = star ? Number(star[1]) : 5, inner = star ? v('adj', { 4: 0.125, 5: 0.19098 }[n] ?? 0.375) * 2 : 1;
    const count = star ? n * 2 : n;
    return Array.from({ length: count }, (_, i) => {
      const t = (i * 2 * Math.PI) / count - Math.PI / 2, r = star && i % 2 ? inner : 1;
      // Five points reach the edges of their box only when they are stretched a little.
      const [fx, fy, cy] = n === 5 ? [1.05146, 1.10557, 0.55279] : [1, 1, 0.5];
      return [w / 2 + (Math.cos(t) * r * w * fx) / 2, h * cy + (Math.sin(t) * r * h * fy) / 2];
    });
  }
  return P[shape]?.() || null;
}
function outline(g, item, w, h) {
  g.beginPath();
  const { shape, adjust: a = {} } = item;
  const pts = points(shape, w, h, a);
  if (pts) {
    pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
    g.closePath();
  } else if (/^(ellipse|flowChartConnector)$/.test(shape)) g.ellipse(w / 2, h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
  else if (shape === 'donut') {
    const d = Math.min(w, h) * (a.adj ?? 0.25);
    g.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    g.moveTo(w - d, h / 2);
    g.ellipse(w / 2, h / 2, Math.max(0, w / 2 - d), Math.max(0, h / 2 - d), 0, 0, Math.PI * 2, true);
  } else if (/^(line|straightConnector1|bentConnector\d|curvedConnector\d)$/.test(shape)) {
    g.moveTo(0, 0);
    if (/^bent/.test(shape)) (g.lineTo(w * (a.adj1 ?? 0.5), 0), g.lineTo(w * (a.adj1 ?? 0.5), h));
    if (/^curved/.test(shape)) g.bezierCurveTo(w / 2, 0, w / 2, h, w, h);
    else g.lineTo(w, h);
  } else if (/^(roundRect|flowChartAlternateProcess|flowChartTerminator|round2SameRect|round1Rect)$/.test(shape) || /[cC]allout$/.test(shape)) {
    const r = Math.min(w, h) * Math.min(0.5, shape === 'flowChartTerminator' ? 0.5 : (a.adj ?? (shape === 'round2SameRect' ? a.adj1 : undefined) ?? 0.16667));
    g.roundRect(0, 0, w, h, shape === 'round2SameRect' ? [r, r, 0, 0] : shape === 'round1Rect' ? [0, r, 0, 0] : r);
  } else g.rect(0, 0, w, h);
}
function trace(g, path, w, h) {
  const [sx, sy] = [path.w ? w / path.w : 1, path.h ? h / path.h : 1];
  let at = [0, 0];
  g.beginPath();
  for (const s of path.steps) {
    const p = s.points.map(([x, y]) => [x * sx, y * sy]);
    if (s.do === 'close') g.closePath();
    else if (s.do === 'arc') {
      const [rx, ry, from, sweep] = [s.arc[0] * sx, s.arc[1] * sy, (s.arc[2] / 60000) * (Math.PI / 180), (s.arc[3] / 60000) * (Math.PI / 180)];
      const c = [at[0] - rx * Math.cos(from), at[1] - ry * Math.sin(from)];
      g.ellipse(...c, Math.abs(rx), Math.abs(ry), 0, from, from + sweep, sweep < 0);
      at = [c[0] + rx * Math.cos(from + sweep), c[1] + ry * Math.sin(from + sweep)];
    } else if (p.length) {
      g[{ move: 'moveTo', line: 'lineTo', cubic: 'bezierCurveTo', quad: 'quadraticCurveTo' }[s.do]](...p.flat());
      at = p.at(-1);
    }
  }
}
function paint(g, fill, w, h, pictures) {
  if (fill.kind === 'solid') g.fillStyle = fill.colour;
  else if (fill.kind === 'gradient') {
    const t = (fill.angle * Math.PI) / 180, reach = (Math.abs(w * Math.cos(t)) + Math.abs(h * Math.sin(t))) / 2,
      shade = fill.round ? g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2) : g.createLinearGradient(w / 2 - Math.cos(t) * reach, h / 2 - Math.sin(t) * reach, w / 2 + Math.cos(t) * reach, h / 2 + Math.sin(t) * reach);
    for (const [at, c] of fill.stops) shade.addColorStop(Math.min(1, Math.max(0, at)), c);
    g.fillStyle = shade;
  } else {
    const image = pictures.get(fill.name);
    if (!image) return;
    const [l, t, r, b] = fill.crop, iw = image.width, ih = image.height;
    g.save();
    g.clip();
    g.globalAlpha *= fill.alpha;
    if (fill.tile) {
      g.fillStyle = g.createPattern(image, 'repeat');
      g.fillRect(0, 0, w, h);
    } else {
      // Cut by placing the whole picture so that the part that shows fills the shape; it may also be smaller than the shape.
      const [pw, ph] = [w / Math.max(0.001, 1 - l - r), h / Math.max(0.001, 1 - t - b)];
      g.drawImage(image, 0, 0, iw, ih, -l * pw, -t * ph, pw, ph);
    }
    g.restore();
    return;
  }
  g.fill('evenodd');
}

/** Breaks runs into rows of at most `width`: [{ parts: [{ run, text, x, w }], w, size }]. */
function rowsOf(g, p, width, fontOf, wrap) {
  const rows = [];
  let row = { parts: [], w: 0, size: 0 };
  const next = () => {
    const last = row.parts.at(-1);
    if (last) {
      // Spaces at the end of a row do not count.
      const cut = last.text.replace(/ +$/, '');
      g.font = fontOf(last.run);
      row.w -= last.w - (last.w = g.measureText(cut).width);
      last.text = cut;
    }
    rows.push(row);
    row = { parts: [], w: 0, size: 0 };
  };
  for (const run of p.runs) {
    g.font = fontOf(run);
    g.letterSpacing = '0px';
    for (const piece of run.text.replace(/\t/g, '    ').split(/(\n)|(?<=[ \-\u2010-\u2014\u3000-\u9fff\uac00-\ud7af])/).filter((t) => t)) {
      if (piece === '\n') {
        row.size ||= run.size;
        next();
        continue;
      }
      const w = g.measureText(piece).width;
      if (wrap && row.parts.length && row.w + g.measureText(piece.trimEnd()).width > width + 0.5) next();
      const last = row.parts.at(-1);
      if (last?.run === run) (last.text += piece), (last.w += w);
      else row.parts.push({ run, text: piece, w });
      row.w += w;
      row.size = Math.max(row.size, run.size);
    }
  }
  if (!row.parts.length && !rows.length) row.size = p.size;
  if (row.parts.length || !rows.length) rows.push(row);
  return rows;
}
const INSET = {
  ellipse: [0.146, 0.146, 0.146, 0.146], triangle: [0.25, 0.5, 0.25, 0], rtTriangle: [0.083, 0.583, 0.417, 0.083], diamond: [0.25, 0.25, 0.25, 0.25], hexagon: [0.12, 0.12, 0.12, 0.12],
  chevron: [0.31, 0, 0.31, 0], homePlate: [0, 0, 0.15, 0], parallelogram: [0.15, 0.1, 0.15, 0.1], trapezoid: [0.12, 0.17, 0.12, 0], star5: [0.31, 0.38, 0.31, 0.24], pentagon: [0.19, 0.22, 0.19, 0],
  rightArrow: [0, 0.25, 0.1, 0.25], leftArrow: [0.1, 0.25, 0, 0.25], plus: [0.12, 0.25, 0.12, 0.25],
};
function write(g, item, w, h, unit) {
  const b = item.body;
  if (/^(vert|eaVert)$/.test(b.vert)) (g.translate(w, 0), g.rotate(Math.PI / 2), ([w, h] = [h, w]));
  else if (b.vert === 'vert270') (g.translate(0, h), g.rotate(-Math.PI / 2), ([w, h] = [h, w]));
  // Shapes that are not boxes keep their words inside: shares of the width and height.
  const [il, it, ir, ib] = INSET[item.shape] || [0, 0, 0, 0],
    [left, top, right, bottom] = [b.left * unit + w * il, b.top * unit + h * it, w - b.right * unit - w * ir, h - b.bottom * unit - h * ib],
    px = (points_) => points_ * EMU * unit * shrink;
  let shrink = b.shrink;
  const fontOf = (r) => (r.italic ? 'italic ' : '') + (r.bold ? '700 ' : '400 ') + px(r.size) * (r.lift ? 0.66 : 1) + 'px ' + family(r.face);
  const lay = () => {
    const out = [];
    let y = 0;
    item.text.forEach((p, i) => {
      const inner = p.left * unit, first = (p.left + p.indent) * unit,
        rows = rowsOf(g, p, right - left - inner, fontOf, b.wrap),
        gap = (s) => (!s ? 0 : s.points !== undefined ? px(s.points) : px(rows[0].size) * s.share * 1.2);
      if (i) y += gap(p.before);
      rows.forEach((row, k) => {
        const natural = px(row.size) * 1.2,
          high = p.spacing?.points !== undefined ? px(p.spacing.points) : natural * Math.max(0.5, (p.spacing?.share ?? 1) - b.tight);
        out.push({ p, row, y: y + high - natural * 0.25 * Math.min(1, high / natural), bullet: k === 0 && p.bullet, inner, first });
        y += high;
      });
      y += gap(p.after);
    });
    return { out, high: y };
  };
  let laid = lay();
  // Words that do not fit: this computer's letters may be wider than the ones the slide was made with.
  while (laid.high > (bottom - top) * 1.08 && shrink > 0.4 && item.shrinks !== false && b.shrink < 1) (shrink *= 0.95), (laid = lay());
  const from = b.anchor === 'ctr' ? top + (bottom - top - laid.high) / 2 : b.anchor === 'b' ? bottom - laid.high : top;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  for (const { p, row, y, bullet, inner, first } of laid.out) {
    const room = right - left - inner,
      align = p.rtl && p.align === 'left' ? 'right' : p.align;
    let x = left + inner + (align === 'center' ? (room - row.w) / 2 : align === 'right' ? room - row.w : 0);
    if (bullet) {
      g.font = '400 ' + px(row.size) + 'px ' + family(row.parts[0]?.run.face);
      g.fillStyle = p.bulletColour || row.parts[0]?.run.colour || '#000';
      const sign = /[\uf000-\uf0ff]/.test(bullet) ? '•' : bullet,
        wide = g.measureText(sign + ' ').width;
      g.fillText(sign, align === 'left' ? left + Math.min(first, inner) : x - Math.max(wide, inner - first), from + y);
      if (align === 'left' && first >= inner) x += wide;
    }
    for (const { run, text, w: wide } of row.parts) {
      g.font = fontOf(run);
      g.fillStyle = run.colour || '#000';
      const base = from + y - (run.lift || 0) * px(run.size);
      g.fillText(text, x, base);
      if (run.under) g.fillRect(x, base + px(run.size) * 0.1, wide, Math.max(1, px(run.size) * 0.05));
      if (run.strike) g.fillRect(x, base - px(run.size) * 0.28, wide, Math.max(1, px(run.size) * 0.05));
      x += wide;
    }
  }
}
function arrow(g, [x, y], angle, size, kind) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.beginPath();
  if (kind === 'oval') g.arc(0, 0, size / 2, 0, Math.PI * 2);
  else {
    g.moveTo(0, 0);
    g.lineTo(-size, size / 2);
    if (kind === 'diamond') g.lineTo(-size * 2, 0);
    g.lineTo(-size, -size / 2);
  }
  g.closePath();
  g.fill();
  g.restore();
}

/** `pictures` maps the names in the slide to images. The canvas gets the slide from edge to edge. */
export function drawSlide(canvas, deck, slide, pictures) {
  const g = canvas.getContext('2d'), unit = canvas.width / deck.width;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  if (slide.background && slide.background !== 'none') {
    g.beginPath();
    g.rect(0, 0, canvas.width, canvas.height);
    paint(g, slide.background, canvas.width, canvas.height, pictures);
  }
  for (const item of slide.items) {
    const { at } = item, w = at.w * unit, h = at.h * unit;
    g.save();
    g.translate(at.x * unit + w / 2, at.y * unit + h / 2);
    g.rotate((at.turn * Math.PI) / 180);
    g.save();
    g.scale(at.flipH ? -1 : 1, at.flipV ? -1 : 1);
    g.translate(-w / 2, -h / 2);
    const stroke = () => {
      const l = item.line, wide = Math.max(0.75, l.width * unit);
      g.strokeStyle = g.fillStyle = l.colour;
      g.lineWidth = wide;
      g.setLineDash({ dash: [4, 3], sysDash: [3, 1], dot: [1, 3], sysDot: [1, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3] }[l.dash]?.map((d) => d * wide) || []);
      g.stroke();
    };
    if (item.paths)
      for (const p of item.paths) {
        trace(g, p, w, h);
        if (item.fill && p.filled) paint(g, item.fill, w, h, pictures);
        if (item.line && p.lined) stroke();
      }
    else {
      outline(g, item, w, h);
      const open = /^(line|straightConnector1|bentConnector|curvedConnector)/.test(item.shape);
      if (item.fill && !open) paint(g, item.fill, w, h, pictures);
      if (item.line) {
        stroke();
        g.setLineDash([]);
        const size = Math.max(3 * item.line.width * unit, 4), slope = /^(line|straight)/.test(item.shape) ? Math.atan2(h, w) : 0;
        if (open && item.line.tail) arrow(g, [w, h], slope, size, item.line.tail);
        if (open && item.line.head) arrow(g, [0, 0], slope + Math.PI, size, item.line.head);
      }
    }
    g.restore();
    if (item.text) {
      g.translate(-w / 2, -h / 2);
      write(g, item, w, h, unit);
    }
    g.restore();
  }
}
