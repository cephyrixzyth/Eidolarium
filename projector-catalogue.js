// Projectors and LED tiles to start from on the Plan page. The built-in rows
// are typical of a class; projector-models.js adds real projectors, and rows the
// user keeps carry the figures of their own equipment and stay in this browser.
import { MODELS } from './projector-models.js';
import { THINGS } from './venue-model.js';

const row = (kind, name, light, figures) => ({ kind, name, brand: 'Typical', light, figures });
export const CATALOGUE = [
  row('projector', 'Classroom, ultra short throw', 'Laser', { lens: 'ust', lumens: 4000, pxW: 1920, pxH: 1080, weight: 6, power: 330, bodyW: 0.4, bodyH: 0.15, bodyD: 0.4 }),
  row('projector', 'Meeting room', 'Lamp', { lens: 'standard', lumens: 4000, pxW: 1920, pxH: 1080, weight: 4, power: 350, bodyW: 0.33, bodyH: 0.12, bodyD: 0.28 }),
  row('projector', 'Home theatre, 4K', 'Laser', { lens: 'standard', lumens: 2500, pxW: 3840, pxH: 2160, weight: 14, power: 400, bodyW: 0.5, bodyH: 0.21, bodyD: 0.45 }),
  row('projector', 'Fixed installation, 7 000 lm', 'Laser', { lens: 'standard', lumens: 7000, pxW: 1920, pxH: 1200, weight: 17, power: 600, bodyW: 0.5, bodyH: 0.2, bodyD: 0.45 }),
  row('projector', 'Fixed installation, short throw', 'Laser', { lens: 'short', lumens: 7000, pxW: 1920, pxH: 1200, weight: 17, power: 600, bodyW: 0.5, bodyH: 0.2, bodyD: 0.45 }),
  row('projector', 'Event, 12 000 lm', 'Laser', { lens: 'standard', lumens: 12000, pxW: 1920, pxH: 1200, weight: 25, power: 1100, bodyW: 0.6, bodyH: 0.22, bodyD: 0.6 }),
  row('projector', 'Event, 12 000 lm, long lens', 'Laser', { lens: 'long', lumens: 12000, pxW: 1920, pxH: 1200, weight: 25, power: 1100, bodyW: 0.6, bodyH: 0.22, bodyD: 0.6 }),
  row('projector', 'Large event, 20 000 lm', 'Laser', { lens: 'standard', lumens: 20000, pxW: 1920, pxH: 1200, weight: 50, power: 2200, chip: 0.0196, bodyW: 0.6, bodyH: 0.3, bodyD: 0.8 }),
  row('projector', 'Large event, 30 000 lm, 4K', 'Laser', { lens: 'long', lumens: 30000, pxW: 3840, pxH: 2400, weight: 95, power: 3500, chip: 0.0196, bodyW: 0.75, bodyH: 0.45, bodyD: 1.1 }),
  row('projector', 'Building show, 40 000 lm', 'Laser', { lens: 'very-long', lumens: 40000, pxW: 4096, pxH: 2160, weight: 130, power: 5000, chip: 0.0305, bodyW: 0.8, bodyH: 0.6, bodyD: 1.3 }),
  row('led', 'Indoor tile, 1.9 mm', 'LED', { tileW: 0.5, tileH: 0.5, pxW: 256, pxH: 256, nits: 800, weight: 7.5, power: 170 }),
  row('led', 'Indoor tile, 2.6 mm', 'LED', { tileW: 0.5, tileH: 0.5, pxW: 192, pxH: 192, nits: 1000, weight: 7.5, power: 160 }),
  row('led', 'Touring tile, 3.9 mm', 'LED', { tileW: 0.5, tileH: 0.5, pxW: 128, pxH: 128, nits: 1500, weight: 8, power: 180 }),
  row('led', 'Outdoor tile, 3.9 mm', 'LED', { tileW: 0.5, tileH: 1, pxW: 128, pxH: 256, nits: 4500, weight: 14, power: 400 }),
  row('led', 'Outdoor tile, 5.9 mm', 'LED', { tileW: 0.5, tileH: 1, pxW: 84, pxH: 168, nits: 5000, weight: 13, power: 380 }),
  ...MODELS,
];
const KEEP = { projector: ['throw', 'throwMin', 'throwMax', 'shiftUp', 'shiftDown', 'shiftLeft', 'shiftRight', 'offset', 'pxW', 'pxH', 'lumens', 'chip', 'fstop', 'bodyW', 'bodyH', 'bodyD', 'weight', 'power'], led: ['tileW', 'tileH', 'pxW', 'pxH', 'nits', 'weight', 'power'] };
export const figuresOf = (o) => Object.fromEntries(KEEP[o.kind].map((k) => [k, o[k]]));

// The user's own rows, as saved text: bad rows are dropped.
export function readOwn(text) {
  let rows;
  try {
    rows = JSON.parse(text);
  } catch {}
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 200).filter((r) => {
    const spec = KEEP[r?.kind] && THINGS[r.kind].numbers;
    return spec && [r.name, r.brand, r.light].every((v) => typeof v === 'string' && v.length <= 60) && r.name && KEEP[r.kind].every((k) => {
      const [, , , lo, hi, , , scale = 1] = spec.find(([n]) => n === k), v = r.figures?.[k];
      return typeof v === 'number' && v >= lo / scale - 1e-9 && v <= hi / scale + 1e-9;
    });
  });
}
// filter: { kind, words, lumens (at least), pixels (across, at least), light }
export function searchCatalogue(rows, { kind = '', words = '', lumens = 0, pixels = 0, light = '' } = {}) {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => (!kind || r.kind === kind) && (!light || r.light === light) && (r.kind !== 'projector' || (r.figures.lumens >= lumens && r.figures.pxW >= pixels)) && wanted.every((w) => (r.brand + ' ' + r.name + ' ' + r.light).toLowerCase().includes(w)));
}
