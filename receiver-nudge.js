// On-site corrections on a projector computer: move the picture or one corner
// with the keyboard. They stay on this computer, on top of what the stage
// sends, so the show itself is not changed.
const KEY = 'eidolarium.receiver-nudge.v1';
export const FORMAT = 'eidolarium-nudge';
const LIMIT = 0.5;
const none = () => [0, 1, 2, 3].map(() => [0, 0]);

export function cleanNudges(raw) {
  const out = {};
  for (const [index, offsets] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    if (!/^(\d|1[0-5])$/.test(index)) continue;
    if (!Array.isArray(offsets) || offsets.length !== 4 || !offsets.every((o) => Array.isArray(o) && o.length === 2 && o.every((v) => Number.isFinite(v) && Math.abs(v) <= LIMIT))) throw new Error('This is not a nudge file.');
    if (offsets.flat().some(Boolean)) out[index] = offsets.map((o) => [...o]);
  }
  return out;
}
export function readNudgeFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  if (data?.format !== FORMAT) throw new Error('This is not a nudge file.');
  return cleanNudges(data.outputs);
}
// The output with its corners moved. `corner` order is the output's own.
export function nudged(output, offsets) {
  if (!offsets) return output;
  return { ...output, corners: output.corners.map(([x, y], i) => [x + offsets[i][0], y + offsets[i][1]]) };
}
export function move(offsets, corner, dx, dy) {
  const keep = (v) => Math.min(LIMIT, Math.max(-LIMIT, v));
  return (offsets || none()).map((o, i) => (corner === null || corner === i ? [keep(o[0] + dx), keep(o[1] + dy)] : [...o]));
}

export function createNudge({ index, size, storage = globalThis.localStorage }) {
  let all = {},
    on = false,
    corner = null;
  try {
    all = cleanNudges(JSON.parse(storage.getItem(KEY)));
  } catch {
    /* nothing saved, or storage is blocked */
  }
  const save = () => {
    try {
      storage.setItem(KEY, JSON.stringify(all));
    } catch {
      /* The corrections last until the page closes. */
    }
  };
  return {
    apply: (output, i) => nudged(output, all[i]),
    get on() {
      return on;
    },
    stop() {
      on = false;
    },
    // True when the key was used.
    key(event) {
      if (event.ctrlKey || event.metaKey) return false;
      const k = event.key.toLowerCase();
      if (k === 'n') {
        on = !on && index() !== null;
        corner = null;
        return true;
      }
      if (!on || index() === null) return false;
      const step = event.altKey ? 0.1 : event.shiftKey ? 10 : 1;
      const [w, h] = size();
      const by = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
      if (by) all[index()] = move(all[index()], corner, (by[0] * step) / w, (by[1] * step) / h);
      else if (k === '0') corner = null;
      else if (/^[1-4]$/.test(k)) corner = Number(k) - 1;
      else if (k === 'r') delete all[index()];
      else if (k === 'escape') on = false;
      else return false;
      save();
      return true;
    },
    // Drawn over the picture while nudging.
    draw(ctx, output) {
      if (!on) return;
      const { width: w, height: h } = ctx.canvas,
        unit = Math.max(12, h / 45);
      ctx.save();
      ctx.lineWidth = Math.max(2, unit / 8);
      output.corners.forEach(([x, y], i) => {
        ctx.strokeStyle = corner === null || corner === i ? '#ffcf8f' : 'rgba(255,255,255,.5)';
        ctx.beginPath();
        ctx.arc(x * w, y * h, unit, 0, 2 * Math.PI);
        ctx.stroke();
      });
      const lines = [corner === null ? 'Moving the whole picture' : 'Moving corner ' + (corner + 1), 'Arrows move · Shift 10 px · Alt 0.1 px', '1 to 4 corner · 0 whole · R reset · N done'];
      ctx.font = '600 ' + unit + 'px system-ui,sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,.75)';
      const wide = Math.max(...lines.map((t) => ctx.measureText(t).width)) + unit * 2;
      ctx.fillRect((w - wide) / 2, h / 2 - unit * 3, wide, unit * 6);
      ctx.fillStyle = '#fff';
      lines.forEach((t, i) => ctx.fillText(t, w / 2, h / 2 + (i - 0.8) * unit * 1.6));
      ctx.restore();
    },
    toFile: () => JSON.stringify({ format: FORMAT, version: 1, outputs: all }, null, 2),
    fromFile(text) {
      all = readNudgeFile(text);
      save();
      return Object.keys(all).length;
    },
  };
}
