// LED wall plan: which panel hangs on which port of the processor and in what
// order, how much power it takes, and how the wall is cut into strips that fit
// the processor's picture. Pure logic; the card is in led-wall-ui.js.
export const STARTS = [
  ['tl', 'Top left'],
  ['tr', 'Top right'],
  ['bl', 'Bottom left'],
  ['br', 'Bottom right'],
];
export const DIRECTIONS = [
  ['rows', 'Along the rows'],
  ['columns', 'Along the columns'],
];
export const CUTS = [
  ['fold', 'As few strips as possible'],
  ['ports', 'One strip for each line of panels on a port'],
];
// What one Gigabit port carries at 8 bits and 60 frames a second.
export const PORT_PIXELS = 650000;
const LIMITS = {
  columns: [1, 200, 8, true],
  rows: [1, 100, 4, true],
  panelWidth: [8, 1024, 128, true],
  panelHeight: [8, 1024, 128, true],
  portPixels: [1000, 20000000, PORT_PIXELS, true],
  portPanels: [0, 1000, 0, true], // 0: only the pixels count
  watts: [0, 5000, 150],
  typical: [0, 5000, 50],
  volts: [90, 480, 230],
  amps: [1, 400, 16],
  load: [10, 100, 80],
  weight: [0, 200, 8],
};
const pick = (list, v) => (list.some(([k]) => k === v) ? v : list[0][0]);

export function cleanWall(raw) {
  const out = {};
  for (const [key, [low, high, def, whole]] of Object.entries(LIMITS)) {
    const v = Number(raw?.[key] ?? def);
    if (!Number.isFinite(v) || v < low || v > high) throw new Error('Enter a number from ' + low + ' to ' + high + ' for each part of the LED wall.');
    out[key] = whole ? Math.round(v) : v;
  }
  if (out.columns * out.rows > 5000) throw new Error('An LED wall plan holds up to 5,000 panels.');
  return { ...out, start: pick(STARTS, raw?.start), along: pick(DIRECTIONS, raw?.along), snake: raw?.snake !== false, whole: raw?.whole !== false, cut: pick(CUTS, raw?.cut) };
}
export const wallLimits = (key) => LIMITS[key];

/** The panels in the order of the cable: { column, row, line, port, place, circuit }, numbers from 1. */
export function planWall(wall) {
  const { columns, rows, start, along, snake } = wall,
    byRow = along === 'rows',
    lines = byRow ? rows : columns,
    each = byRow ? columns : rows,
    fromRight = start[1] === 'r',
    fromBottom = start[0] === 'b';
  const perPort = Math.max(1, Math.min(Math.floor(wall.portPixels / (wall.panelWidth * wall.panelHeight)), wall.portPanels || Infinity)),
    perCircuit = wall.watts ? Math.max(1, Math.floor((wall.volts * wall.amps * wall.load) / 100 / wall.watts)) : Infinity;
  // Whole lines only: the cable of a port ends where a line ends, when at least one line fits.
  const chunk = (most) => (wall.whole && most >= each ? Math.floor(most / each) * each : most);
  const portSize = chunk(perPort),
    circuitSize = chunk(perCircuit);
  const panels = [];
  for (let l = 0; l < lines; l++) {
    // With whole lines that are too long for a port, each line starts a port of its own.
    for (let i = 0; i < each; i++) {
      const back = snake && l % 2 === 1,
        along1 = back ? each - 1 - i : i;
      let column = byRow ? along1 : l,
        row = byRow ? l : along1;
      if (fromRight) column = columns - 1 - column;
      if (fromBottom) row = rows - 1 - row;
      const last = panels.at(-1),
        fresh = (size, key) => !last || last[key + 'Size'] >= size || (wall.whole && size < each && i === 0);
      const newPort = fresh(portSize, 'port'),
        newCircuit = perCircuit !== Infinity && fresh(circuitSize, 'circuit');
      panels.push({
        column,
        row,
        line: l + 1,
        port: last ? last.port + (newPort ? 1 : 0) : 1,
        place: newPort ? 1 : last.place + 1,
        portSize: newPort ? 1 : last.portSize + 1,
        circuit: perCircuit === Infinity ? 0 : last ? last.circuit + (newCircuit ? 1 : 0) : 1,
        circuitSize: newCircuit || !last ? 1 : last.circuitSize + 1,
      });
    }
  }
  return panels.map(({ portSize: _p, circuitSize: _c, ...panel }) => panel);
}

export function wallTotals(wall, panels = planWall(wall)) {
  const count = panels.length,
    watts = count * wall.watts;
  return {
    panels: count,
    width: wall.columns * wall.panelWidth,
    height: wall.rows * wall.panelHeight,
    pixels: count * wall.panelWidth * wall.panelHeight,
    ports: panels.at(-1).port,
    circuits: panels.at(-1).circuit,
    watts,
    typical: count * wall.typical,
    amps: watts / wall.volts,
    weight: count * wall.weight,
    // One panel that needs more than a port or a circuit gives.
    tooBig: wall.panelWidth * wall.panelHeight > wall.portPixels,
    tooHungry: wall.watts > (wall.volts * wall.amps * wall.load) / 100,
  };
}

/** One row for each port or circuit: { number, panels, pixels, watts, first, last }. */
export function wallGroups(wall, panels, key) {
  const out = [];
  for (const p of panels) {
    if (!p[key]) continue;
    const g = (out[p[key] - 1] ||= { number: p[key], panels: 0, first: p, last: p });
    g.panels++;
    g.last = p;
  }
  return out.map((g) => ({ ...g, pixels: g.panels * wall.panelWidth * wall.panelHeight, watts: g.panels * wall.watts }));
}

/**
 * The wall cut into pieces that fit pictures of outW x outH:
 * [{ picture, from: [x, y, w, h] on the wall, to: [x, y] in that picture, port }].
 */
export function cutWall(wall, outW, outH, panels = planWall(wall)) {
  const { panelWidth: pw, panelHeight: ph, columns, rows } = wall,
    W = columns * pw,
    H = rows * ph;
  if (pw > outW || ph > outH) throw new Error('One panel is larger than the picture of ' + outW + ' × ' + outH + '.');
  let boxes = [];
  if (wall.cut === 'ports') {
    // Neighbours on the cable that lie in one line make one box.
    for (const p of panels) {
      const b = boxes.at(-1),
        x = p.column * pw,
        y = p.row * ph;
      const joins = b && b.port === p.port && b.line === p.line,
        long = joins && (wall.along === 'rows' ? b.from[2] + pw > outW : b.from[3] + ph > outH);
      if (joins && !long) {
        const f = b.from,
          right = Math.max(f[0] + f[2], x + pw),
          bottom = Math.max(f[1] + f[3], y + ph);
        f[0] = Math.min(f[0], x);
        f[1] = Math.min(f[1], y);
        f[2] = right - f[0];
        f[3] = bottom - f[1];
      } else boxes.push({ from: [x, y, pw, ph], port: p.port, line: p.line });
    }
  } else {
    const stepX = Math.floor(outW / pw) * pw,
      stepY = Math.floor(outH / ph) * ph;
    for (let y = 0; y < H; y += stepY) for (let x = 0; x < W; x += stepX) boxes.push({ from: [x, y, Math.min(stepX, W - x), Math.min(stepY, H - y)], port: 0 });
  }
  // Shelves: side by side while they fit, then the next shelf below, then the next picture.
  const pieces = [];
  let picture = 0,
    x = 0,
    y = 0,
    shelf = 0;
  for (const { from, port } of boxes) {
    const [, , w, h] = from;
    if (x + w > outW) {
      x = 0;
      y += shelf;
      shelf = 0;
    }
    if (y + h > outH) {
      picture++;
      x = y = shelf = 0;
    }
    pieces.push({ picture, from, to: [x, y], port });
    x += w;
    shelf = Math.max(shelf, h);
  }
  return pieces;
}

/** The pieces of one picture as surfaces of an output. */
export function wallSurfaces(wall, pieces, outW, outH) {
  const W = wall.columns * wall.panelWidth,
    H = wall.rows * wall.panelHeight;
  return pieces.map(({ from: [x, y, w, h], to: [tx, ty], port }, i) => {
    const l = tx / outW,
      t = ty / outH,
      r = (tx + w) / outW,
      b = (ty + h) / outH;
    return {
      name: 'LED strip ' + (i + 1) + (port ? ', port ' + port : ''),
      shape: 'quad',
      corners: [[l, t], [r, t], [r, b], [l, b]],
      crop: [x / W, y / H, w / W, h / H],
      fit: 'stretch',
      opacity: 1,
      source: { type: 'program' },
    };
  });
}

export function wallCsv(wall, panels = planWall(wall)) {
  const row = (cells) => cells.join(',');
  return (
    [
      row(['Panel', 'Port', 'Place on port', 'Power circuit', 'Column', 'Row', 'Left px', 'Top px', 'Width px', 'Height px']),
      ...panels.map((p, i) => row([i + 1, p.port, p.place, p.circuit || '', p.column + 1, p.row + 1, p.column * wall.panelWidth, p.row * wall.panelHeight, wall.panelWidth, wall.panelHeight])),
    ].join('\r\n') + '\r\n'
  );
}

const hue = (n) => (n * 137.508) % 360;
/** Draws the wiring at the wall's own size: ports in colours, numbers, and the path of the cable. */
export function drawWall(ctx, wall, panels = planWall(wall)) {
  const { panelWidth: pw, panelHeight: ph } = wall,
    W = wall.columns * pw,
    H = wall.rows * ph,
    unit = Math.min(pw, ph);
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const p of panels) {
    const x = p.column * pw,
      y = p.row * ph;
    ctx.fillStyle = 'hsl(' + hue(p.port - 1) + ' 70% ' + ((p.column + p.row) % 2 ? 26 : 34) + '%)';
    ctx.fillRect(x, y, pw, ph);
    // One light pixel round each panel shows a missing edge or a panel in the wrong place.
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, pw - 1, ph - 1);
  }
  const middle = (p) => [(p.column + 0.5) * pw, (p.row + 0.5) * ph];
  ctx.lineWidth = Math.max(1, unit / 32);
  ctx.lineJoin = 'round';
  for (let i = 0; i < panels.length; ) {
    const from = i;
    ctx.beginPath();
    ctx.moveTo(...middle(panels[i++]));
    while (i < panels.length && panels[i].port === panels[from].port) ctx.lineTo(...middle(panels[i++]));
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.stroke();
  }
  for (const [i, p] of panels.entries()) {
    const [x, y] = middle(p),
      next = panels[i + 1];
    if (next?.port === p.port) {
      // An arrow head halfway to the next panel.
      const [nx, ny] = middle(next),
        a = Math.atan2(ny - y, nx - x),
        r = unit / 9,
        mx = (x + nx) / 2,
        my = (y + ny) / 2;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      for (const turn of [0, 2.5, -2.5]) ctx.lineTo(mx + r * Math.cos(a + turn), my + r * Math.sin(a + turn));
      ctx.fill();
    }
    const text = p.port + '.' + p.place,
      size = Math.max(6, Math.floor(Math.min(unit * 0.3, (pw * 1.3) / text.length)));
    ctx.font = '700 ' + size + 'px sans-serif';
    const wide = ctx.measureText(text).width + size * 0.5;
    ctx.fillStyle = p.place === 1 ? '#fff' : 'rgba(0,0,0,.75)';
    ctx.fillRect(x - wide / 2, y - size * 0.65, wide, size * 1.3);
    ctx.fillStyle = p.place === 1 ? '#000' : '#fff';
    ctx.fillText(text, x, y + size * 0.05);
    if (p.circuit && unit >= 48) {
      ctx.font = '600 ' + Math.max(6, Math.floor(unit * 0.13)) + 'px sans-serif';
      ctx.fillStyle = '#fff';
      ctx.fillText('Power ' + p.circuit, x, (p.row + 0.87) * ph);
    }
  }
  ctx.restore();
}
