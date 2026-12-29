// Draws the characters of the Avatar layer from puppet numbers (puppet-model.js)
// on a 2D canvas. A head is a ball: eyes, nose and mouth sit on it and turn with it.

export const CHARACTERS = {
  monster: 'Monster', cat: 'Cat', rabbit: 'Rabbit', robot: 'Robot', ghost: 'Ghost', skull: 'Skull', alien: 'Alien', pumpkin: 'Pumpkin',
  dots: 'Your own face, in dots', wires: 'Your own face, in threads', pictures: 'My own pictures',
};
export const DRAWN = { solid: 'Painted', outline: 'Lines only', glow: 'Glowing lines' };
const TAU = Math.PI * 2;
const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));

// Where the parts of each head sit (angles from the middle of the face) and which kind they are.
const HEADS = {
  monster: { wide: 1.02, high: 0.95, eyes: [0.36, 0.2, 0.3], eye: 'round', mouth: -0.38, teeth: 'fangs', horns: true, spots: true },
  cat: { wide: 1.05, high: 0.88, eyes: [0.42, 0.14, 0.27], eye: 'slit', mouth: -0.4, teeth: 'none', ears: 'cat', nose: 'button', whiskers: true },
  rabbit: { wide: 0.88, high: 0.98, eyes: [0.42, 0.14, 0.25], eye: 'round', mouth: -0.42, teeth: 'front', ears: 'rabbit', nose: 'button', whiskers: true },
  robot: { wide: 0.98, high: 0.9, box: 0.3, eyes: [0.4, 0.2, 0.28], eye: 'lamp', mouth: -0.42, teeth: 'bars', antenna: true, bolts: true },
  ghost: { wide: 0.9, high: 1.02, eyes: [0.34, 0.16, 0.24], eye: 'hollow', mouth: -0.3, teeth: 'none', skirt: true },
  skull: { wide: 0.94, high: 0.95, eyes: [0.38, 0.06, 0.32], eye: 'socket', mouth: -0.55, teeth: 'row', nose: 'hole', jawed: true },
  alien: { wide: 0.88, high: 1.12, chin: 0.42, eyes: [0.42, 0.02, 0.36], eye: 'almond', mouth: -0.62, small: 0.6, teeth: 'none' },
  pumpkin: { wide: 1.12, high: 0.9, eyes: [0.42, 0.2, 0.3], eye: 'triangle', mouth: -0.4, teeth: 'pegs', stalk: true, ribs: true, nose: 'triangle' },
};

const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function shade(hex, by) {
  const to = by < 0 ? 0 : 255,
    k = Math.abs(by);
  return 'rgb(' + parse(hex).map((v) => Math.round(v + (to - v) * k)).join() + ')';
}

/** Draws one character. `g` is at the middle of the head, one unit is half a head. */
export function drawCharacter(g, id, f, body, hands, look) {
  const pen = penOf(g, look);
  if (body || hands.left || hands.right) drawBody(pen, f, body, id, look);
  drawHead(pen, HEADS[id], f, look);
  if (body || hands.left || hands.right) drawLimbs(pen, f, body, hands, look, id !== 'ghost');
}
function penOf(g, { style, line, width }) {
  const glow = style === 'glow';
  g.lineJoin = g.lineCap = 'round';
  return {
    g, style,
    /** Fills and outlines the path that `draw` makes; `wide` is the line's width against the chosen one. */
    shape(draw, fill, { edge = null, wide = 1, stroke = true } = {}) {
      g.beginPath();
      draw(g);
      if (style === 'solid') {
        if (fill) {
          g.fillStyle = fill;
          g.fill();
        }
        if (stroke) {
          g.strokeStyle = edge || line;
          g.lineWidth = width * wide;
          g.stroke();
        }
        return;
      }
      const colour = typeof fill === 'string' && fill !== DARK ? fill : edge || look0(line);
      if (glow) {
        g.strokeStyle = colour;
        g.globalAlpha *= 0.22;
        for (const k of [5, 3]) {
          g.lineWidth = width * wide * k;
          g.stroke();
        }
        g.globalAlpha /= 0.22;
      }
      g.strokeStyle = colour;
      g.lineWidth = width * wide;
      g.stroke();
    },
    line(draw, colour, wide = 1) {
      this.shape(draw, null, { edge: colour, wide });
    },
  };
}
const DARK = '#140d18';
const look0 = (line) => (line === DARK ? '#ffffff' : line);
const ellipse = (x, y, rx, ry = rx, turn = 0) => (g) => g.ellipse(x, y, Math.max(0.001, rx), Math.max(0.001, ry), turn, 0, TAU);

function drawHead(pen, h, f, look) {
  const { g } = pen,
    { skin, second, accent } = look,
    solid = pen.style === 'solid';
  const [cy, sy, cp, sp] = [Math.cos(f.yaw), Math.sin(f.yaw), Math.cos(f.pitch), Math.sin(f.pitch)];
  // A place on the ball, as angles across and up from the middle of the face.
  const spot = (across, up, r = 1) => {
    let [x, y, z] = [Math.sin(across) * Math.cos(up) * r, Math.sin(up) * r, Math.cos(across) * Math.cos(up) * r];
    [y, z] = [y * cp + z * sp, z * cp - y * sp];
    [x, z] = [x * cy + z * sy, z * cy - x * sy];
    return [x * h.wide * (r > 1 ? 1 : 0.93), -y * h.high, z];
  };
  /** Draws a part flat on the ball there; parts that face away are left out. */
  const on = (across, up, draw) => {
    const [x, y, z] = spot(across, up);
    if (z < 0.05) return;
    g.save();
    g.translate(x, y);
    g.scale(clamp(Math.cos(across + f.yaw), 0.12, 1), clamp(Math.cos(up + f.pitch * 0.8), 0.3, 1));
    draw();
    g.restore();
  };
  const drop = f.jaw * (h.jawed ? 0.1 : 0.2); // the chin goes down with the jaw
  const fill = (hex, x = -0.3, y = -0.45) => {
    if (!solid) return hex;
    const c = g.createRadialGradient(x, y, 0.1, 0, 0, 1.45);
    c.addColorStop(0, shade(hex, 0.35));
    c.addColorStop(0.55, hex);
    c.addColorStop(1, shade(hex, -0.45));
    return c;
  };
  g.save();
  g.rotate(-f.roll);

  // Behind the head.
  if (h.ears === 'cat')
    for (const side of [-1, 1]) {
      const [x, y] = spot(side * 0.62, 0.85),
        [tx, ty] = spot(side * 0.66, 1.0, 1.65),
        [ix, iy] = spot(side * 1.05, 0.45),
        [ox, oy] = spot(side * 0.15, 1.15);
      pen.shape((c) => (c.moveTo(ix, iy), c.quadraticCurveTo((ix + tx) / 2 + side * 0.12, (iy + ty) / 2, tx, ty), c.quadraticCurveTo((ox + tx) / 2, (oy + ty) / 2 - 0.06, ox, oy), c.closePath()), fill(skin));
      if (f.pitch > -0.7) pen.shape((c) => (c.moveTo((ix + x) / 2, (iy + y) / 2), c.lineTo(x + (tx - x) * 0.72, y + (ty - y) * 0.72), c.lineTo((ox + x * 2) / 3, (oy + y * 2) / 3), c.closePath()), second, { wide: 0.5 });
    }
  if (h.ears === 'rabbit')
    for (const side of [-1, 1]) {
      // The ears lag behind: a quick turn of the head bends them.
      const [x, y] = spot(side * 0.32, 1.15),
        lean = side * 0.18 - f.yaw * 0.25 + f.roll * 0.5 - (side * (f.browL + f.browR)) / 12;
      g.save();
      g.translate(x, y);
      g.rotate(lean);
      pen.shape(ellipse(0, -0.62, 0.22, 0.75), fill(skin));
      pen.shape(ellipse(0, -0.6, 0.11, 0.55), second, { wide: 0.5 });
      g.restore();
    }
  if (h.horns)
    for (const side of [-1, 1]) {
      const [x, y] = spot(side * 0.6, 0.85);
      pen.shape((c) => (c.moveTo(x - 0.17, y + 0.1), c.quadraticCurveTo(x + side * 0.1, y - 0.3, x + side * 0.38, y - 0.42), c.quadraticCurveTo(x + side * 0.32, y - 0.05, x + 0.17, y + 0.14), c.closePath()), fill(second));
    }
  if (h.antenna) {
    const [x, y] = spot(0, 1.45),
      sway = -f.yaw * 0.2 - f.roll * 0.35;
    pen.line((c) => (c.moveTo(x, y), c.quadraticCurveTo(x, y - 0.25, x + sway, y - 0.45)), second, 1.8);
    pen.shape(ellipse(x + sway, y - 0.5, 0.1 + 0.05 * f.jaw), accent);
  }
  if (h.stalk) {
    const [x, y] = spot(0, 1.4);
    pen.shape((c) => (c.moveTo(x - 0.16, y + 0.12), c.quadraticCurveTo(x - 0.05, y - 0.1, x + 0.02, y - 0.38), c.lineTo(x + 0.2, y - 0.34), c.quadraticCurveTo(x + 0.1, y - 0.1, x + 0.17, y + 0.12), c.closePath()), fill(second));
  }

  // The head itself.
  if (h.jawed) {
    // The lower jaw is its own piece.
    const [x, y] = spot(0, -0.75);
    pen.shape((c) => c.roundRect(x - 0.44, y - 0.22 + drop * 2.2, 0.88, 0.5, 0.2), fill(skin));
  }
  if (h.box)
    pen.shape((c) => c.roundRect(-h.wide, -h.high, h.wide * 2, h.high * 2 + drop, h.box), fill(skin));
  else if (h.skirt)
    pen.shape((c) => {
      const low = 1.35 + drop;
      c.moveTo(-h.wide, low);
      c.bezierCurveTo(-h.wide * 1.05, -h.high * 1.75, h.wide * 1.05, -h.high * 1.75, h.wide, low);
      for (let i = 0; i < 4; i++) {
        const x = h.wide * (1 - i / 2);
        c.quadraticCurveTo(x - h.wide / 8, low - 0.24, x - h.wide / 4, low - 0.05);
        c.quadraticCurveTo(x - (h.wide * 3) / 8, low + 0.16, x - h.wide / 2, low);
      }
      c.closePath();
    }, fill(skin));
  else {
    const chin = h.chin || 0;
    pen.shape((c) => {
      // A ball whose lower half narrows to a chin.
      const w = h.wide * (1 + f.puff * 0.08),
        t = h.high,
        b = h.high * (h.jawed ? 0.72 : 1) + drop,
        sx = sy * 0.06;
      c.moveTo(-w, 0);
      c.bezierCurveTo(-w, -t * 1.33, w, -t * 1.33, w, 0);
      c.bezierCurveTo(w, b * (1 - chin * 0.4) * 0.75, w * (0.62 - chin) + sx, b, sx, b);
      c.bezierCurveTo(-w * (0.62 - chin) + sx, b, -w, b * (1 - chin * 0.4) * 0.75, -w, 0);
      c.closePath();
    }, fill(skin));
  }
  if (h.ribs)
    for (const a of [-1.1, -0.55, 0, 0.55, 1.1]) {
      const [x, , z] = spot(a, 0);
      if (z > 0.05) pen.line((c) => (c.moveTo(x * 0.25, -h.high * 0.97), c.quadraticCurveTo(x * 1.22, 0, x * 0.25, (h.high + drop) * 0.97)), solid ? shade(skin, -0.35) : skin, 0.8);
    }
  if (h.spots) for (const [a, u, r] of [[0.9, 0.55, 0.12], [1.15, 0.2, 0.08], [-0.95, 0.6, 0.09], [-1.2, 0.1, 0.12], [0.2, 1.05, 0.1]]) on(a, u, () => pen.shape(ellipse(0, 0, r), second, { stroke: !solid, wide: 0.6 }));
  if (h.bolts) for (const side of [-1, 1]) pen.shape((c) => c.roundRect(side * (h.wide + 0.09) - 0.09, -0.2, 0.18, 0.4, 0.06), fill(second));

  // Eyes and brows. The puppet's left eye is on the right of the picture.
  const [apart, up, size] = h.eyes;
  for (const side of [-1, 1]) {
    const open = side > 0 ? f.eyeL : f.eyeR,
      brow = side > 0 ? f.browL : f.browR;
    on(side * apart, up, () => {
      drawEye(pen, h.eye, size, side, open, f, look);
      if (['hollow', 'socket', 'almond', 'triangle'].includes(h.eye)) return;
      const lift = -size * (1.3 + brow * 0.42),
        slope = side * (-0.04 + Math.max(0, -brow) * 0.22);
      pen.line((c) => (c.moveTo(-size * 0.8, lift + slope * 1.2), c.quadraticCurveTo(0, lift - 0.1, size * 0.8, lift - slope * 1.2)), solid ? shade(h.box ? second : skin, -0.6) : second, 2.6);
    });
  }
  if (h.nose)
    on(0, -0.12, () => {
      if (h.nose === 'button') pen.shape((c) => (c.moveTo(-0.11, -0.05), c.quadraticCurveTo(0, -0.12, 0.11, -0.05), c.quadraticCurveTo(0.07, 0.07, 0, 0.09), c.quadraticCurveTo(-0.07, 0.07, -0.11, -0.05), c.closePath()), accent, { wide: 0.7 });
      else if (h.nose === 'hole') pen.shape((c) => (c.moveTo(0, -0.14), c.lineTo(0.11, 0.08), c.lineTo(0, 0.03), c.lineTo(-0.11, 0.08), c.closePath()), DARK);
      else pen.shape((c) => (c.moveTo(0, -0.12), c.lineTo(0.12, 0.09), c.lineTo(-0.12, 0.09), c.closePath()), solid ? lit(look) : accent);
    });
  drawMouth(pen, h, f, look, on);
  if (h.whiskers)
    for (const side of [-1, 1])
      for (const k of [-1, 0, 1]) {
        const [x, y, z] = spot(side * 0.42, -0.24 + k * 0.05),
          [tx, ty] = spot(side * 1.15, -0.2 + k * 0.16, 1.32);
        if (z > 0) pen.line((c) => (c.moveTo(x, y), c.quadraticCurveTo((x + tx) / 2, (y + ty) / 2 - 0.05, tx, ty - f.smile * 0.08)), solid ? shade(skin, 0.75) : skin, 0.6);
      }
  g.restore();
}
const lit = ({ accent }) => shade(accent, 0.25);

function drawEye(pen, kind, size, side, open, f, { accent, second }) {
  const { g } = pen,
    solid = pen.style === 'solid',
    o = clamp(open, 0, 1.3),
    x = f.lookX * size * 0.4,
    y = -f.lookY * size * 0.35;
  if (kind === 'lamp') {
    const tall = Math.max(0.05, size * 0.8 * o);
    pen.shape((c) => c.roundRect(-size * 0.95, -size * 0.95, size * 1.9, size * 1.9, 0.09), DARK);
    pen.shape((c) => c.roundRect(x - size * 0.5, y * 0.6 - tall / 2 - 0.02, size, tall + 0.04, 0.05), solid ? lit({ accent }) : accent, { stroke: !solid });
    return;
  }
  if (kind === 'hollow' || kind === 'socket' || kind === 'almond') {
    const turn = kind === 'almond' ? -side * 0.5 : 0,
      [rx, ry] = kind === 'almond' ? [size * 1.15, size * 0.72] : kind === 'socket' ? [size, size * 0.95] : [size * 0.7, size];
    pen.shape(ellipse(0, 0, rx, Math.max(0.03, ry * (kind === 'socket' ? 0.75 + 0.25 * o : o)), turn), DARK);
    if (o > 0.25 && kind !== 'hollow') {
      // A socket has a small light in it, a black eye a glint.
      if (kind === 'socket') pen.shape(ellipse(x * 1.1, y * 1.1, size * 0.24 * o), solid ? lit({ accent }) : accent, { stroke: !solid });
      else pen.shape(ellipse(x * 0.8 - size * 0.25, y * 0.8 - size * 0.22, size * 0.16, size * 0.12), '#ffffff', { stroke: false });
    }
    return;
  }
  if (kind === 'triangle') {
    const tall = size * 1.1 * Math.max(0.08, o);
    pen.shape((c) => (c.moveTo(-side * size * 0.2, -tall), c.lineTo(size * 0.95, size * 0.45), c.lineTo(-size * 0.95, size * 0.45), c.closePath()), solid ? lit({ accent }) : accent);
    if (o > 0.3) pen.shape(ellipse(x, y + size * 0.05, size * 0.2), DARK, { stroke: false });
    return;
  }
  if (o < 0.16) return pen.line((c) => (c.moveTo(-size, 0), c.quadraticCurveTo(0, size * 0.42, size, 0)), solid ? DARK : accent, 2);
  pen.shape(ellipse(0, 0, size, size * 1.08 * o), solid ? '#fbfbf4' : accent);
  g.save();
  if (solid) {
    g.beginPath();
    ellipse(0, 0, size, size * 1.08 * o)(g);
    g.clip();
  }
  pen.shape(ellipse(x, y, size * 0.56), solid ? accent : second, { wide: 0.6 });
  if (solid) {
    pen.shape(kind === 'slit' ? ellipse(x, y, size * (0.12 + 0.1 * f.jaw), size * 0.5) : ellipse(x, y, size * 0.3), DARK, { stroke: false });
    pen.shape(ellipse(x - size * 0.2, y - size * 0.22, size * 0.13), '#ffffff', { stroke: false });
  }
  g.restore();
}

function drawMouth(pen, h, f, look, on) {
  const { g } = pen,
    solid = pen.style === 'solid',
    k = h.small || 1,
    wide = 0.46 * k * (1 + 0.3 * f.smile) * (1 - 0.5 * f.pucker),
    tall = 0.52 * k * f.jaw * (1 + 0.15 * f.pucker),
    corner = -0.17 * k * f.smile;
  on(0, h.mouth, () => {
    if (h.teeth === 'bars') {
      // A loudspeaker whose bars jump.
      pen.shape((c) => c.roundRect(-0.5, -0.16, 1, 0.34 + tall * 0.4, 0.07), DARK);
      for (let i = 0; i < 7; i++) {
        const bar = 0.03 + (0.1 + tall * 0.34) * (f.jaw > 0.02 ? 0.45 + 0.55 * Math.abs(Math.sin(i * 2.1 + f.jaw * 9)) : 0) + Math.max(0, f.smile) * 0.02 * Math.abs(i - 3);
        pen.shape((c) => c.rect(-0.41 + i * 0.125, 0.01 + tall * 0.2 - bar / 2, 0.07, bar), solid ? lit(look) : look.accent, { stroke: !solid, wide: 0.5 });
      }
      return;
    }
    if (h.teeth === 'row') {
      // The teeth of the upper and the lower jaw come apart.
      const half = 0.36;
      if (tall > 0.03) pen.shape((c) => c.rect(-half, -0.02, half * 2, tall * 0.85), DARK, { stroke: false });
      for (const low of [0, 1])
        for (let i = 0; i < 6; i++) pen.shape((c) => c.roundRect(-half + i * 0.12, low ? 0.02 + tall * 0.85 : -0.13, 0.12, 0.14, 0.03), solid ? '#f7f2df' : look.skin, { wide: 0.6 });
      return;
    }
    const path = (c) => {
      c.moveTo(-wide, corner);
      c.quadraticCurveTo(0, -corner * 0.9 - tall * 0.12, wide, corner);
      c.quadraticCurveTo(wide * 0.75, tall * 1.15 - corner, 0, tall * 1.15 - corner * 0.9);
      c.quadraticCurveTo(-wide * 0.75, tall * 1.15 - corner, -wide, corner);
    };
    if (tall < 0.035 && h.teeth !== 'pegs') {
      const edge = solid ? DARK : look.accent;
      if (h.whiskers) pen.line((c) => (c.moveTo(-wide * 0.8, corner), c.quadraticCurveTo(-wide * 0.4, 0.14, 0, -0.02), c.quadraticCurveTo(wide * 0.4, 0.14, wide * 0.8, corner), c.moveTo(0, -0.02), c.lineTo(0, -0.17)), edge, 1.6);
      else pen.line((c) => (c.moveTo(-wide, corner), c.quadraticCurveTo(0, -corner * 1.6, wide, corner)), edge, 1.8);
      if (h.teeth === 'fangs') for (const side of [-1, 1]) pen.shape(tooth(side * wide * 0.55, -corner * 0.3, 0.1, -0.15), '#ffffff', { wide: 0.6 });
      if (h.teeth === 'front') pen.shape((c) => (c.roundRect(-0.09, 0, 0.09, 0.15, 0.02), c.roundRect(0, 0, 0.09, 0.15, 0.02)), '#ffffff', { wide: 0.6 });
      return;
    }
    const glowing = h.teeth === 'pegs';
    if (glowing && tall < 0.12) {
      // Carved mouths never close quite.
      g.translate(0, -0.03);
    }
    const draw = glowing
      ? (c) => {
          const t = Math.max(0.16, tall),
            n = 5,
            w = wide * 1.35;
          for (let i = 0; i <= n * 2; i++) {
            const x = -w + (w * i) / n,
              bow = (1 - (x / w) ** 2) * (0.12 + 0.12 * f.smile);
            c[i ? 'lineTo' : 'moveTo'](x, corner + bow + (i % 2 ? t * 0.3 : 0));
          }
          for (let i = n * 2; i >= 0; i--) {
            const x = -w + (w * i) / n,
              bow = (1 - (x / w) ** 2) * (0.12 + 0.12 * f.smile + t);
            c.lineTo(x, corner + bow + 0.03 - (i % 4 === 2 ? t * 0.35 : 0));
          }
          c.closePath();
        }
      : path;
    pen.shape(draw, glowing ? (solid ? lit(look) : look.accent) : solid ? DARK : look.accent);
    if (!solid || glowing) return;
    g.save();
    g.beginPath();
    path(g);
    g.clip();
    if (h.eye !== 'hollow') pen.shape(ellipse(0, tall * 1.2 - corner, wide * 0.6, tall * 0.5), '#e0546b', { stroke: false });
    if (h.teeth === 'fangs') for (const [x, up] of [[-0.55, 1], [0.55, 1], [-0.25, 0], [0.25, 0]]) pen.shape(up ? tooth(x * wide, corner * 0.4 - 0.02, 0.12, 0.2) : tooth(x * wide, tall * 1.12 - corner, 0.09, -0.13), '#ffffff', { stroke: false });
    if (h.teeth === 'front') pen.shape((c) => (c.roundRect(-0.1, -0.05, 0.1, 0.2, 0.02), c.roundRect(0, -0.05, 0.1, 0.2, 0.02)), '#ffffff', { wide: 0.4 });
    g.restore();
  });
}
const tooth = (x, y, w, h) => (c) => (c.moveTo(x - w / 2, y), c.lineTo(x, y + h), c.lineTo(x + w / 2, y), c.closePath());

// ---- Body and hands ----

const NECK = 1.0;
function joints(f, body) {
  const tilt = body?.across ? Math.atan2(-body.across[1], Math.abs(body.across[0]) + 0.2) : 0,
    turn = body?.across ? clamp(Math.abs(body.across[0]), 0.45, 1) : 1;
  const at = (side) => [side * 1.02 * turn * Math.cos(tilt) - f.roll * 0.25, NECK + 0.35 + side * 1.02 * turn * Math.sin(tilt)];
  // The puppet's left is the right of the picture.
  return { left: at(1), right: at(-1) };
}
function drawBody(pen, f, body, id, look) {
  if (!body || id === 'ghost') return;
  const { left, right } = joints(f, body),
    lean = body.up ? clamp(-body.up[0] * 1.6, -1, 1) : 0,
    { g } = pen,
    hex = look.second;
  let fill = hex;
  if (pen.style === 'solid') {
    fill = g.createLinearGradient(-1, 0, 1, 1.5);
    fill.addColorStop(0, shade(hex, 0.2));
    fill.addColorStop(1, shade(hex, -0.4));
  }
  pen.shape((c) => {
    c.moveTo(right[0] - 0.12, right[1] - 0.1);
    c.quadraticCurveTo(0, NECK - 0.3, left[0] + 0.12, left[1] - 0.1);
    c.quadraticCurveTo(left[0] + 0.22, left[1] + 0.9, 0.75 + lean, 3.1);
    c.quadraticCurveTo(lean, 3.35, -0.75 + lean, 3.1);
    c.quadraticCurveTo(right[0] - 0.22, right[1] + 0.9, right[0] - 0.12, right[1] - 0.1);
  }, fill);
}
function drawLimbs(pen, f, body, hands, look, sleeves) {
  const from = joints(f, body);
  for (const side of ['left', 'right']) {
    const arm = body?.arms[side],
      hand = hands[side];
    let wrist = null;
    if (arm?.upper) {
      const a = from[side],
        b = [a[0] + arm.upper[0] * 1.35, a[1] - arm.upper[1] * 1.35],
        c = arm.lower && [b[0] + arm.lower[0] * 1.25, b[1] - arm.lower[1] * 1.25];
      if (sleeves) tube(pen, c ? [a, b, c] : [a, b], 0.32, look.second);
      wrist = c;
    }
    if (hand) {
      // Without an arm the hand floats where it is, measured from the face.
      wrist ||= hand.from;
      if (wrist) glove(pen, wrist, hand.flat, look);
    } else if (wrist && arm.lower) {
      // A hand too far away to be read is a mitten.
      pen.shape(ellipse(wrist[0] + arm.lower[0] * 0.2, wrist[1] - arm.lower[1] * 0.2, 0.27), look.skin);
    }
  }
}
function tube(pen, points, r, hex) {
  const { g } = pen,
    path = (c) => (c.moveTo(...points[0]), points.length > 2 ? c.arcTo(...points[1], ...points[2], 0.22) : null, c.lineTo(...points.at(-1)));
  if (pen.style !== 'solid') {
    // Two lines along the arm.
    for (const k of [-1, 1])
      pen.line((c) => points.forEach((p, i) => {
        const q = points[Math.min(i + 1, points.length - 1)],
          o = points[Math.max(0, i - 1)],
          a = Math.atan2(q[1] - o[1], q[0] - o[0]);
        c[i ? 'lineTo' : 'moveTo'](p[0] - Math.sin(a) * r * 0.8 * k, p[1] + Math.cos(a) * r * 0.8 * k);
      }), hex);
    return;
  }
  for (const [colour, wide] of [[DARK, r * 2 + 0.08], [hex, r * 2], [shade(hex, 0.18), r * 0.7]]) {
    g.beginPath();
    path(g);
    g.strokeStyle = colour;
    g.lineWidth = wide;
    g.stroke();
  }
}
const PALM = [0, 1, 5, 9, 13, 17];
function glove(pen, at, flat, look) {
  const { g } = pen,
    size = 0.62,
    p = flat.map(([x, y]) => [at[0] + x * size, at[1] + y * size]),
    fingers = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
  if (pen.style !== 'solid') {
    pen.line((c) => {
      PALM.forEach((i, k) => c[k ? 'lineTo' : 'moveTo'](...p[i]));
      c.closePath();
      for (const f of fingers) f.forEach((i, k) => c[k ? 'lineTo' : 'moveTo'](...p[i]));
    }, look.skin);
    return;
  }
  for (const [colour, extra] of [[DARK, 0.07], [look.skin, 0]]) {
    g.strokeStyle = g.fillStyle = colour;
    g.lineWidth = 0.2 + extra;
    g.beginPath();
    PALM.forEach((i, k) => g[k ? 'lineTo' : 'moveTo'](...p[i]));
    g.closePath();
    g.fill();
    g.stroke();
    for (const f of fingers) {
      g.beginPath();
      f.forEach((i, k) => g[k ? 'lineTo' : 'moveTo'](...p[i]));
      g.stroke();
    }
  }
  // A line between the fingers keeps them apart where they lie together.
  g.strokeStyle = shade(look.skin, -0.35);
  g.lineWidth = 0.025;
  for (let i = 1; i < 4; i++) {
    const [a, b] = [fingers[i], fingers[i + 1]].map((f) => p[f[0]]),
      [c, d] = [fingers[i], fingers[i + 1]].map((f) => p[f[2]]);
    g.beginPath();
    g.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    g.lineTo((c[0] + d[0]) / 2, (c[1] + d[1]) / 2);
    g.stroke();
  }
}

// ---- The person's own face ----

// Ways round the face among the 478 points: lips, lids, brows, nose and outline.
const WAYS = [
  [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 10],
  [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185, 61],
  [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191, 78],
  [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246, 33],
  [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466, 263],
  [46, 53, 52, 65, 55, 107, 66, 105, 63, 70],
  [276, 283, 282, 295, 285, 336, 296, 334, 293, 300],
  [168, 6, 197, 195, 5, 4, 1, 2],
  [98, 97, 2, 326, 327],
  [469, 470, 471, 472, 469],
  [474, 475, 476, 477, 474],
];
/** `points` are x, y, z in turn, 0 to 1; `to(x, y)` puts them in the picture. */
export function drawOwnFace(g, points, to, look, wires) {
  const n = points.length / 3,
    r = look.width * (wires ? 0.35 : 0.6);
  g.lineJoin = g.lineCap = 'round';
  if (wires) {
    // Threads from each point to its nearest neighbours, found once and kept.
    g.strokeStyle = look.second;
    g.lineWidth = r * 0.7;
    g.globalAlpha *= 0.6;
    g.beginPath();
    for (const [a, b] of threads(points)) {
      g.moveTo(...to(points[a * 3], points[a * 3 + 1]));
      g.lineTo(...to(points[b * 3], points[b * 3 + 1]));
    }
    g.stroke();
    g.globalAlpha /= 0.6;
  } else {
    let [near, far] = [Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      near = Math.min(near, points[i * 3 + 2]);
      far = Math.max(far, points[i * 3 + 2]);
    }
    for (let i = 0; i < n; i++) {
      const k = 1 - (points[i * 3 + 2] - near) / (far - near || 1);
      g.fillStyle = i % 3 ? look.skin : look.second;
      g.beginPath();
      g.arc(...to(points[i * 3], points[i * 3 + 1]), r * (0.5 + k * 1.2), 0, TAU);
      g.fill();
    }
  }
  g.strokeStyle = look.accent;
  g.lineWidth = r * 1.5;
  WAYS.forEach((way, i) => {
    if (way.some((p) => p >= n)) return;
    g.beginPath();
    way.forEach((p, k) => g[k ? 'lineTo' : 'moveTo'](...to(points[p * 3], points[p * 3 + 1])));
    if (i === 2) {
      g.fillStyle = 'rgba(0,0,0,.55)';
      g.fill();
    }
    g.stroke();
  });
}
let known = null;
function threads(points) {
  if (known) return known;
  const n = Math.min(468, points.length / 3),
    seen = new Set(),
    out = [];
  for (let a = 0; a < n; a++) {
    const near = [];
    for (let b = 0; b < n; b++) if (a !== b) near.push([Math.hypot(points[a * 3] - points[b * 3], points[a * 3 + 1] - points[b * 3 + 1], points[a * 3 + 2] - points[b * 3 + 2]), b]);
    near.sort((p, q) => p[0] - q[0]);
    for (const [, b] of near.slice(0, 4)) {
      const key = a < b ? a * 1000 + b : b * 1000 + a;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([a, b]);
    }
  }
  return (known = out);
}
