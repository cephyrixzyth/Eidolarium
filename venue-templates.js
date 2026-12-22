// Starting mappings for common kinds of venue. Each one fills in the outputs,
// the part of the picture each shows, and named surfaces to drag into place.
// Pure, so it is unit tested in Node.
import { layoutConfig } from './projection.js';
import { cleanGroups, cleanSurface } from './surfaces.js';

const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const face = (name, corners, extra) => cleanSurface({ name, corners, ...extra });
const wide = (count, crops) => {
  const conf = layoutConfig('custom', 0, { columns: count, rows: 1, count });
  conf.outputs.forEach((o, i) => (o.crop = crops[i]));
  return conf;
};
const put = (output, surfaces, groups) => {
  output.surfaces = surfaces;
  if (groups) output.surfaceGroups = cleanGroups(groups);
};

function festival() {
  const conf = wide(3, [[0.2, 0, 0.6, 1], [0, 0.1, 0.2, 0.8], [0.8, 0.1, 0.2, 0.8]]);
  put(conf.outputs[0], [
    face('Main wall', box(0.08, 0.16, 0.84, 0.58), { crop: [0.2, 0.12, 0.6, 0.76] }),
    face('Header strip', box(0.08, 0.04, 0.84, 0.08), { crop: [0, 0, 1, 0.12] }),
    ...[0, 1, 2].map((i) => face('Riser front ' + (i + 1), box(0.2 + i * 0.205, 0.8, 0.19, 0.14), { crop: [0.1 + i * 0.27, 0.75, 0.26, 0.25], group: 'Risers' })),
  ], { Risers: { effect: 'ripple', beats: 4, order: 'out' } });
  return conf;
}
function club() {
  const conf = wide(2, [[0, 0, 1, 1], [0, 0, 1, 1]]);
  // Five panels folded like a screen behind the booth: every other edge leans back.
  const xs = [0.06, 0.24, 0.41, 0.59, 0.76, 0.94];
  const top = (i) => (i % 2 ? 0.14 : 0.08), foot = (i) => (i % 2 ? 0.6 : 0.66);
  put(conf.outputs[0], [
    ...[0, 1, 2, 3, 4].map((i) => face('Back panel ' + (i + 1), [[xs[i], top(i)], [xs[i + 1], top(i + 1)], [xs[i + 1], foot(i + 1)], [xs[i], foot(i)]], { group: 'Back wall', span: true })),
    face('Booth left', [[0.24, 0.76], [0.36, 0.72], [0.36, 0.92], [0.24, 0.94]], { crop: [0, 0.5, 0.25, 0.5] }),
    face('Booth front', box(0.36, 0.72, 0.28, 0.2), { crop: [0.25, 0.5, 0.5, 0.5] }),
    face('Booth right', [[0.64, 0.72], [0.76, 0.76], [0.76, 0.94], [0.64, 0.92]], { crop: [0.75, 0.5, 0.25, 0.5] }),
  ]);
  put(conf.outputs[1], [0, 1, 2, 3, 4, 5].map((i) => face('Ceiling strip ' + (i + 1), box(0.06, 0.08 + i * 0.145, 0.88, 0.06), { crop: [0, i / 6, 1, 1 / 6], group: 'Ceiling' })),
    { Ceiling: { effect: 'ripple', beats: 4, order: 'forward' } });
  return conf;
}
function arena() {
  const conf = wide(5, [...[0, 1, 2, 3].map(() => [0, 0, 1, 1]), [0, 0.4, 1, 0.2]]);
  ['North', 'East', 'South', 'West'].forEach((side, i) => {
    put(conf.outputs[i], [
      face(side + ' screen', box(0.05, 0.05, 0.9, 0.68)),
      face(side + ' lower ribbon', box(0.05, 0.8, 0.9, 0.12), { crop: [i / 4, 0.4, 0.25, 0.2] }),
    ]);
  });
  put(conf.outputs[4], [face('Bowl ribbon', box(0.02, 0.4, 0.96, 0.12), { crop: [0, 0.4, 1, 0.2] })]);
  return conf;
}
function immersive() {
  return wide(5, [...[0, 1, 2, 3].map((i) => [i / 4, 0, 0.25, 0.7]), [0, 0.7, 1, 0.3]]);
}
function cubes() {
  const conf = layoutConfig('solo');
  // Cubes seen from the front and slightly above: a top and two sides each.
  const w = 0.105, slant = 0.062, h = 0.2;
  const spots = [[0.5, 0.12], [0.5 - w, 0.12 + slant + h], [0.5 + w, 0.12 + slant + h], [0.5 - 2 * w, 0.12 + 2 * (slant + h)], [0.5, 0.12 + 2 * (slant + h)], [0.5 + 2 * w, 0.12 + 2 * (slant + h)]];
  const list = [];
  spots.forEach(([x, y], i) => {
    const n = 'Cube ' + (i + 1);
    list.push(
      face(n + ' top', [[x, y], [x + w, y + slant], [x, y + 2 * slant], [x - w, y + slant]], { group: 'Tops', crop: [0.25, 0, 0.5, 0.5] }),
      face(n + ' left', [[x - w, y + slant], [x, y + 2 * slant], [x, y + 2 * slant + h], [x - w, y + slant + h]], { group: 'Left sides', crop: [0, 0.25, 0.5, 0.75] }),
      face(n + ' right', [[x, y + 2 * slant], [x + w, y + slant], [x + w, y + slant + h], [x, y + 2 * slant + h]], { group: 'Right sides', crop: [0.5, 0.25, 0.5, 0.75] }),
    );
  });
  put(conf.outputs[0], list, { Tops: { effect: 'ripple', beats: 4, order: 'forward' } });
  return conf;
}
function facade() {
  const conf = layoutConfig('solo');
  const windows = [];
  for (let row = 0; row < 2; row++)
    for (let col = 0; col < 5; col++)
      windows.push(face('Window ' + (row * 5 + col + 1), box(0.1 + col * 0.17, 0.16 + row * 0.27, 0.12, 0.18), { shape: 'rounded', radius: 0.08, group: 'Windows' }));
  put(conf.outputs[0], [
    face('Wall', box(0.04, 0.06, 0.92, 0.88), { opacity: 0.35 }),
    ...windows,
    face('Door', box(0.43, 0.7, 0.14, 0.24), { shape: 'rounded', radius: 0.2 }),
    face('Cornice', box(0.04, 0.08, 0.92, 0.02), { crop: [0, 0, 1, 0.1] }),
  ], { Windows: { effect: 'pulse', beats: 8, order: 'forward' } });
  return conf;
}

export const VENUE_TEMPLATES = [
  { id: 'festival', name: 'Festival stage', detail: '3 outputs: main wall with header and risers, two side screens', build: festival },
  { id: 'club', name: 'Club', detail: '2 outputs: folded wall and DJ booth, six ceiling strips', build: club },
  { id: 'arena', name: 'Arena', detail: '5 outputs: four-sided centre screen and the bowl ribbon', build: arena },
  { id: 'immersive', name: 'Immersive room', detail: '5 outputs: one picture around four walls, and the floor', build: immersive },
  { id: 'cubes', name: 'Stacked cubes', detail: '1 output: six cubes with a top and two sides each', build: cubes },
  { id: 'facade', name: 'Building front', detail: '1 output: wall, ten windows, door and cornice', build: facade },
];

export function venueTemplate(id) {
  const t = VENUE_TEMPLATES.find((x) => x.id === id);
  if (!t) throw new Error('That venue layout does not exist.');
  return t.build();
}

/** The outputs and surfaces of a template as shapes for a small drawing: [output, corners][]. */
export function templateSketch(id) {
  return venueTemplate(id).outputs.map((o) => (o.surfaces || [{ corners: o.corners }]).map((s) => s.corners));
}
