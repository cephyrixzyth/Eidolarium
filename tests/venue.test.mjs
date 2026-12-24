import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultPlan, projectorImage } from '../plan-model.js';
import * as M from '../venue-model.js';
import { asModel, MODELS } from '../projector-models.js';
import { bakeCopies } from '../venue-array.js';
import { buildList, legendOf, cellColour, standardView } from '../venue-scene.js';
import { viewPoint, viewRay, orbitCamera, viewMatrix, packList, unpackList } from '../venue-view.js';
import fs from 'node:fs';
import { breakText, packRuns, runsOf, textWidth, winText } from '../pdf-text.js';
import { automaticPages, cleanStudyPages, layPage, newItem, snapBox, splitText, STUDY_LIMITS } from '../venue-study.js';
import { readDxf, readPdfPage, venueCsv, thingsFromCsv, writePdf, studyLines } from '../venue-files.js';
import { CATALOGUE, readOwn, searchCatalogue, figuresOf } from '../projector-catalogue.js';
import { sealRoom, snapshotPage } from '../venue-snapshot.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, a + ' is not ' + b);
const roomWith = (...objects) => {
  const v = M.defaultVenue();
  v.floor.light = false;
  for (const [kind, extra] of objects) v.objects.push(M.newThing(kind, v.objects, extra));
  return v;
};
const lit = (v) => {
  const room = M.resolveVenue(M.validateVenue(v));
  return [room, M.lightRoom(room)];
};
// A projector square on to a screen 4 m wide and 2.5 m high, 6 m away.
const plain = (more = {}, screen = {}) => roomWith(['screen', { w: 4, h: 2.5, pos: [0, 1, 0], ...screen }], ['projector', { pos: [0, 2.25, 6], throw: 1.5, pxW: 1920, pxH: 1200, lumens: 10000, ...more }]);

test('light, pixels and coverage agree with the flat sum', () => {
  const plan = defaultPlan(), [, l] = lit(M.venueFromPlan(plan)), flat = projectorImage(plan.projectors[0], plan);
  near(l.total.maxLux, flat.lux, 1e-6);
  near(l.total.minDensity, flat.pixelsPerMetre, 1e-3);
  const [, even] = lit(plain());
  near(even.total.coverage, 1);
  near(even.total.minLux, 1000, 1e-6);
  near(even.total.maxStretch, 1, 1e-4);
});

test('a slanted screen stretches pixels and gets less light, but the lumens add up', () => {
  const [, l] = lit(plain({}, { w: 12, h: 8, pos: [0, 0, 0], turn: [50, 0, 0] })), cells = l.surfaces[0].cells;
  const lumens = cells.reduce((n, c) => n + c.lux * c.area, 0);
  assert.ok(Math.abs(lumens - 10000) < 500, 'about all the light lands: ' + lumens);
  assert.ok(l.total.maxStretch > 1.4);
});

test('shadows, the back of a screen and a switched off projector', () => {
  const v = plain();
  v.objects.push(M.newThing('box', v.objects, { w: 1, h: 5, d: 0.2, pos: [0, 0, 3] }));
  assert.ok(lit(v)[1].total.coverage < 0.6);
  v.view.shadows = false;
  near(lit(v)[1].total.coverage, 1);
  const behind = plain({ pos: [0, 2.25, -6], turn: [180, 0, 0] });
  near(lit(behind)[1].total.coverage, 0);
  behind.objects[0].rear = true;
  near(lit(behind)[1].total.coverage, 1);
  near(lit(plain({ off: true }))[1].total.coverage, 0);
});

test('overlaps count once with blending and add up without', () => {
  const v = plain();
  v.objects.push({ ...M.copyThing(v.objects[1], v.objects, [0, 0, 0]) });
  near(lit(v)[1].total.maxLux, 1000, 1e-6);
  near(lit(v)[1].total.overlap, 1);
  v.view.blend = false;
  near(lit(v)[1].total.maxLux, 2000, 1e-6);
});

test('lens shift, a hung projector and the limits either way', () => {
  // Shifted up by half its height, the picture stands on the lens's level.
  const lens = M.lensOfThing(M.newThing('projector', [], { pos: [0, 0, 0], shiftV: 0.5, shiftH: 0.25, throw: 1, pxW: 1000, pxH: 1000 }), { objects: [] });
  near(M.seeFrom(lens, [0.25, 0.5, -1])[0], 0.5);
  near(M.seeFrom(lens, [0.25, 0.5, -1])[1], 0.5);
  near(M.seeFrom(lens, [0.25, 0, -1])[1], 1);
  const ray = M.rayOf(lens, 0.2, 0.9), back = M.seeFrom(lens, ray.map((n) => n * 7));
  near(back[0], 0.2);
  near(back[1], 0.9);
  assert.equal(M.lensOfThing(M.newThing('projector', [], { offset: 0.55, hung: true }), { objects: [] }).sy, -0.55);
  const figures = (more) => M.projectorFigures(M.newThing('projector', [], { shiftUp: 0.6, shiftDown: 0.1, ...more }), { objects: [] }).status.shiftV;
  assert.deepEqual([figures({ shiftV: 0.3 }), figures({ shiftV: 0.58 }), figures({ shiftV: -0.3 })], ['ok', 'near', 'out']);
  assert.equal(M.projectorFigures(M.newThing('projector', [], { throw: 3 }), { objects: [] }).status.throw, 'out');
});

test('a stack needs more shift for its outer units', () => {
  const f = M.projectorFigures(M.newThing('projector', [], { stack: 4, stackY: 0.3, focus: 3, throw: 1.5, shiftDown: 0.3 }), { objects: [] });
  assert.equal(f.lumens, 40000);
  assert.deepEqual(f.units.map((u) => u.ok), [true, true, false, false]);
});

test('focus: sharp where it is set, soft away from it', () => {
  assert.equal(lit(plain())[1].total.soft, 0);
  const l = lit(plain({ focus: 2, fstop: 1.6 }))[1];
  near(l.total.soft, 1);
  assert.equal(M.focusState(l.surfaces[0].cells[0].blur), 'soft');
});

test('a fold mirror bends the beam, and fits it', () => {
  // The projector looks down the room; the mirror sends the light straight up.
  const v = roomWith(['projector', { pos: [0, 1, 4], throw: 1.5, mirror: 'm' }], ['mirror', { id: 'm', pos: [0, 1, 2], turn: [0, -45, 0], w: 3, h: 3 }], ['screen', { w: 8, h: 8, pos: [0, 6, -2], turn: [0, 90, 0] }]);
  let [room, l] = lit(v);
  const up = room.objects[1].turn[1] < 0;
  assert.ok(up);
  assert.ok(l.total.coverage > 0.05, 'light arrives by the mirror');
  const straight = lit({ ...v, objects: v.objects.map((o) => (o.kind === 'projector' ? { ...o, mirror: '' } : o)) })[1];
  near(straight.total.coverage, 0);
  assert.equal(M.mirrorFootprint(room.objects[0], room).over, false);
  v.objects[1].w = 0.4;
  [room, l] = lit(v);
  assert.equal(M.mirrorFootprint(room.objects[0], room).over, true);
  assert.ok(M.venueNotes(room, l).some((n) => /larger than its fold mirror/.test(n.text)));
  const fitted = M.fitMirror(room.objects[0], room, 0);
  Object.assign(v.objects[1], { pos: fitted.pos, w: fitted.w + 1e-6, h: fitted.h + 1e-6 });
  assert.equal(M.mirrorFootprint(v.objects[0], M.resolveVenue(v)).over, false);
});

test('aiming puts the middle of the picture on the spot', () => {
  const o = M.aimProjector(M.newThing('projector', [], { pos: [3, 4, 8] }), [-1, 1.5, 0], 4), lens = M.lensOfThing(o, { objects: [] }), at = M.seeFrom(lens, [-1, 1.5, 0]);
  near(at[0], 0.5, 1e-6);
  near(at[1], 0.5, 1e-6);
});

test('LED walls: curve, pitch, weight', () => {
  const f = M.ledSize(M.newThing('led', [], { cols: 12, rows: 4, tileW: 0.5, pxW: 200, angle: 7.5, brightness: 0.5 }));
  near(f.pitch, 0.0025);
  near(f.nits, 600);
  assert.equal(f.weight, 384);
  near(f.chord, 2 * (0.25 / Math.sin((3.75 * Math.PI) / 180)) * Math.sin(Math.PI / 4), 1e-9);
  assert.equal(M.ledSize(M.newThing('led', [])).depth, 0);
});

test('things hang on a truss, and stay when it goes', () => {
  const v = roomWith(['truss', { id: 't', w: 10, h: 5, pos: [1, 0, 2] }], ['projector', { mount: { to: 't', along: 0.25, drop: 0.4 } }], ['screen', { h: 2, mount: { to: 't', along: 0.5, drop: 0 } }]);
  const [room, l] = lit(v);
  assert.deepEqual(room.objects[1].pos.map((n) => +n.toFixed(6)), [-1.5, 4.6, 2]);
  near(room.objects[2].pos[1], 3);
  assert.equal(M.loadFigures(room).trusses.get('t'), 18);
  v.objects.shift();
  assert.ok(M.venueNotes(M.resolveVenue(v), l).some((n) => /truss is hidden or gone/.test(n.text)));
  for (const [shape] of M.TRUSSES) assert.ok(M.trussPieces(M.newThing('truss', [], { shape })).flat(2).every(Number.isFinite), shape);
});

test('layers hide what is on them', () => {
  const v = plain();
  v.layers.push({ id: 'b', name: 'B', hidden: true });
  v.objects[1].layer = 'b';
  assert.equal(M.resolveVenue(v).objects.length, 1);
  assert.equal(M.resolveVenue(v, { all: true }).objects.length, 2);
});

test('a person near a coarse picture sees pixels; a camera is judged by its own', () => {
  const v = plain();
  v.objects.push(M.newThing('person', v.objects, { pos: [0, 0, 1] }), M.newThing('camera', v.objects, { id: 'c', pos: [0, 2, 1], focal: 200, pxW: 3840 }));
  const arc = (who) => {
    v.view.who = who;
    return lit(v)[1].total.maxArc;
  };
  assert.equal(M.acuityState(arc('')), 'coarse');
  assert.ok(arc('c') > arc(''));
  v.view.who = '';
  v.objects.find((o) => o.kind === 'person').pos[2] = 40;
  assert.equal(M.acuityState(lit(v)[1].total.maxArc), 'fine');
});

test('measurements stick to corners and move with them', () => {
  const v = plain(), corner = M.snapCorner(v, [2.05, 1.02, 0.01]);
  assert.equal(corner.on, v.objects[0].id);
  const m = M.newThing('measure', [], { points: [{ on: corner.on, at: corner.at }, { at: [2, 1, 3] }] });
  near(M.measureOf(v, m).distance, 3);
  v.objects[0].pos[2] = -1;
  near(M.measureOf(v, m).distance, 4);
  near(M.measureOf(v, M.newThing('measure', [], { points: [{ at: [1, 0, 0] }, { at: [0, 0, 0] }, { at: [0, 2, 0] }] })).angle, 90, 1e-9);
});

test('a moving light is told what to keep off', () => {
  const v = roomWith(['screen', { w: 4, h: 2, pos: [0, 1, 0] }], ['light', { pos: [0, 5, 6], pan: 0, tilt: 60 }]);
  const [z] = M.deadZones(M.resolveVenue(v));
  assert.ok(z.zones[0].inside);
  v.objects[1].tilt = 0;
  assert.equal(M.deadZones(M.resolveVenue(v))[0].zones[0].inside, false);
  const d = M.lightAxis({ ...v.objects[1], tilt: 90 });
  near(d[2], -1, 1e-9);
});

test('clicks find objects, thin screens from above too', () => {
  const v = plain(), hit = M.pickThing(v, [0, 2, 10], [0, 0, -1]);
  assert.equal(hit.id, v.objects[1].id, 'the projector is in front');
  assert.equal(M.pickThing(v, [1.5, 2, 10], [0, 0, -1]).id, v.objects[0].id);
  assert.equal(M.pickThing(v, [1.5, 50, 0.1], [0, -1, 0]).id, v.objects[0].id);
  assert.equal(M.pickThing(v, [9, 50, 9], [0, -1, 0]), null);
});

test('the outputs for a screen: crops, corners and blends', () => {
  const plan = defaultPlan(), v = M.venueFromPlan(plan), s = v.objects[0], p = v.objects[1];
  Object.assign(p, { pos: [-1.5, s.pos[1] + s.h / 2, 5.4], throw: 1.5 });
  v.objects.push({ ...M.copyThing(p, v.objects, [3, 0, 0]) });
  const [a, b] = M.outputsFor(v, s);
  assert.ok(a.crop[0] < 0.01 && b.crop[0] > 0.3);
  near(a.feather.right, b.feather.left, 0.01);
  assert.equal(a.feather.left, 0);
  // One that looks from the side has a slanted quad inside its picture.
  const side = plain({ pos: [4, 2.25, 6], turn: [-33.7, 0, 0], throw: 1.2 }), [o] = M.outputsFor(side, side.objects[0]);
  assert.ok(o.corners.flat().every((n) => n >= 0 && n <= 1));
  assert.ok(Math.abs(o.corners[0][1] - o.corners[1][1]) > 0.02);
});

test('a rider becomes a room', () => {
  const { venue, read, missed } = M.venueFromText('Room 20 x 30 m\n- 2x 12k WUXGA projectors at 9 m\nScreen: 8 x 4,5 m\nStage 10m x 6m x 0.8m\nLED wall 12x6 tiles P2.6\n12 m truss at 6 m\n8 moving heads\n1 x 20.000 lumen 4K projector\ncatering for 9');
  const of = (k) => venue.objects.filter((o) => o.kind === k);
  assert.deepEqual(missed, ['catering for 9']);
  assert.equal(read.length, 8);
  assert.deepEqual([of('projector').length, of('screen').length, of('truss').length, of('light').length], [3, 1, 1, 8]);
  assert.equal(of('screen')[0].h, 4.5);
  assert.equal(of('truss')[0].w, 12);
  assert.equal(of('truss')[0].h, 6);
  assert.deepEqual([of('led')[0].cols, of('led')[0].rows, of('led')[0].pxW], [12, 6, 192]);
  assert.deepEqual([of('projector')[0].lumens, of('projector')[2].lumens, of('projector')[2].pxW], [12000, 20000, 3840]);
  assert.equal(venue.floor.w, 20);
  assert.ok(of('light').every((o) => o.mount));
});

test('a saved room comes back the same, and a bad one is refused', () => {
  const v = plain();
  v.objects.push(M.newThing('ink', v.objects, { lines: [[0, 0, 1, 1]] }), M.newThing('note', v.objects), M.newThing('measure', v.objects));
  v.flight.marks.push({ name: 'A', pos: [0, 1, 2], turn: [0, 0, 0], focal: 28, seconds: 2 });
  const once = M.validateVenue(v);
  assert.deepEqual(M.validateVenue(JSON.parse(JSON.stringify(once))), once);
  assert.equal(M.usesVenue(M.validateVenue(undefined)), false);
  const broken = (f) => {
    const c = structuredClone(once);
    f(c);
    assert.throws(() => M.validateVenue(c), /Invalid plan/);
  };
  broken((c) => (c.objects[0].w = -1));
  broken((c) => (c.objects[0].pos = [0, NaN, 0]));
  broken((c) => (c.objects[1].id = c.objects[0].id));
  broken((c) => (c.objects[0].kind = 'cannon'));
  broken((c) => (c.plate = { name: 'x', src: 'https://example.com/a.png', w: 1, aspect: 1, x: 0, z: 0, turn: 0, opacity: 1 }));
  broken((c) => (c.objects = Array.from({ length: 17 }, (_, i) => M.newThing('projector', [], { id: 'p' + i }))));
});

test('a mirrored copy lights the other side', () => {
  const o = M.newThing('projector', [], { pos: [3, 2, 6], turn: [-20, 5, 3], shiftH: 0.1, shiftLeft: 0.2, shiftRight: 0.4 }), c = M.mirrorCopy(o, [o]);
  const [a, b] = [o, c].map((x) => M.rayOf(M.lensOfThing(x, { objects: [] }), 0.5, 0.5));
  near(a[0], -b[0]);
  near(a[1], b[1]);
  near(a[2], b[2]);
  assert.deepEqual([c.shiftLeft, c.shiftRight], [0.4, 0.2]);
});

test('the flythrough passes its places on time, the short way round', () => {
  const m = (x, pan, seconds) => ({ name: '', pos: [x, 1, 0], turn: [pan, 0, 0], focal: 28, seconds });
  const f = { loop: false, marks: [m(0, 170, 9), m(4, -170, 2), m(8, -150, 3)] };
  assert.equal(M.flightSeconds(f), 5);
  assert.equal(M.flightSeconds({ ...f, loop: true }), 14);
  near(M.flightAt(f, 2).pos[0], 4);
  near(M.flightAt(f, 99).pos[0], 8);
  const pan = M.flightAt(f, 1).turn[0];
  assert.ok(pan > 170 && pan < 190, 'through 180: ' + pan);
  assert.equal(M.flightAt({ loop: false, marks: [] }, 1), null);
});

test('the view: points, rays and lens shift belong together', () => {
  const c = orbitCamera({ target: [0, 1, 0], turn: [-30, -20, 0], far: 10, focal: 28 }), q = viewPoint(c, [1, 2, 1], 800, 500), r = viewRay(c, q[0], q[1], 800, 500);
  const t = (1 - r.from[0]) / r.dir[0];
  near(r.from[1] + r.dir[1] * t, 2, 1e-9);
  near(r.from[2] + r.dir[2] * t, 1, 1e-9);
  assert.equal(viewMatrix(c, 1.6).length, 16);
  // Seen through a projector's own lens, a spot is where its picture has it.
  const lens = M.lensOfThing(M.newThing('projector', [], { pos: [1, 2, 6], turn: [10, -5, 0], shiftV: 0.4, shiftH: -0.2 }), { objects: [] }), p = [0.3, 2.4, 0], seen = M.seeFrom(lens, p);
  const view = viewPoint({ pos: lens.pos, frame: [lens.right, lens.up, lens.axis.map((n) => -n)], zoom: lens.ratio * lens.aspect, shift: [lens.sx, lens.sy] }, p, 1600, 1000);
  near(view[0] / 1600, seen[0], 1e-9);
  near(view[1] / 1000, seen[1], 1e-9);
});

test('every way of looking has colours and a legend, and lists survive packing', () => {
  const v = M.validateVenue(M.venueFromText('screen 4 x 2.5 m\nprojector 5000 lm\ntruss 6 m\n2 moving heads').venue);
  for (const [mode] of M.MODES) {
    v.view.mode = mode;
    const [room, l] = lit(v), legend = legendOf(room, l), list = buildList(room, l);
    assert.ok(legend.ramp || legend.rows, mode);
    assert.equal(list.solid.length % 48, 0);
    assert.ok(list.solid.every(Number.isFinite) && list.glass.every(Number.isFinite), mode);
    if (mode === 'lux') {
      assert.deepEqual(unpackList(packList(list)).solid, list.solid);
      assert.equal(cellColour({ count: 0 }, room, null).length, 3);
    }
  }
  for (const name of ['room', 'top', 'front', 'side']) assert.ok(standardView(v, name).far > 0);
});

test('DXF: units, blocks, arcs and hidden layers', () => {
  const dxf = (...rows) => rows.join('\n');
  const d = readDxf(dxf(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 5, 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'LAYER', 2, 'off', 62, -7, 0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 2, 'door', 10, 0, 20, 0, 0, 'LINE', 10, 0, 20, 0, 11, 100, 21, 0, 0, 'ENDBLK', 0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES', 0, 'LINE', 8, 'off', 10, -9000, 20, 0, 11, 0, 21, 0, 0, 'INSERT', 2, 'door', 10, 500, 20, 0, 50, 90, 41, 2, 42, 1, 0, 'ARC', 10, 0, 20, 0, 40, 50, 50, 0, 51, 90, 0, 'ENDSEC', 0, 'EOF'));
  assert.equal(d.unit, 0.01);
  assert.deepEqual(d.box.map((n) => Math.round(n)), [0, 0, 500, 200]);
  assert.throws(() => readDxf('hello'), /not a DXF/);
});

test('PDF: the study can be read back, and packed objects too', async () => {
  const bytes = writePdf([{ title: 'Größe (1) \\', pictures: [], text: [{ x: 15, y: 40, text: '5 € – 漢' }] }, { title: 'Two', pictures: [{ jpeg: new Uint8Array([255, 216, 255, 217]), w: 1, h: 1, x: 10, y: 10, width: 20 }] }]);
  const text = Buffer.from(bytes).toString('latin1'), at = +/startxref\n(\d+)/.exec(text)[1];
  assert.equal(text.slice(at, at + 4), 'xref');
  for (const [, place] of text.slice(at).matchAll(/^(\d{10}) 00000 n/gm)) assert.match(text.slice(+place, +place + 12), /^\d+ 0 obj/);
  const page = await readPdfPage(bytes, 2);
  assert.equal(page.pages, 2);
  assert.equal(page.pictures.length, 1);
  near(page.pictures[0].at[0], 56.69, 0.01);
  // The same page with its content squeezed and its page objects in a stream.
  const squeeze = async (s) => Buffer.from(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const objects = '<</Type/Catalog/Pages 2 0 R>> <</Type/Pages/Count 1/Kids[3 0 R]>> <</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Rotate 90/Contents 5 0 R>>', places = [0, objects.indexOf('<</Type/Pages'), objects.indexOf('<</Type/Page/')];
  const head = `1 ${places[0]} 2 ${places[1]} 3 ${places[2]} `, packed = await squeeze(head + objects), content = await squeeze('q 2 0 0 2 0 0 cm 10 10 m 50 10 l S Q 0 0 5 5 re f');
  const file = Buffer.concat([Buffer.from(`%PDF-1.5\n4 0 obj <</Type/ObjStm/N 3/First ${head.length}/Filter/FlateDecode/Length ${packed.length}>> stream\n`), packed, Buffer.from(`\nendstream endobj\n5 0 obj <</Filter/FlateDecode/Length ${content.length}>> stream\n`), content, Buffer.from('\nendstream endobj\n')]);
  const p = await readPdfPage(new Uint8Array(file));
  assert.deepEqual([p.width, p.height, p.shapes.length], [100, 200, 2]);
  assert.deepEqual(p.shapes[0].path, [['M', 20, 20], ['L', 20, 100]]);
  await assert.rejects(readPdfPage(new TextEncoder().encode('no')), /not a PDF/);
});

test('equipment lists go out and come back', () => {
  const [room, l] = lit(roomWith(['screen', {}], ['projector', { name: '=Left, "A"', shiftV: 0.35, hung: true, pos: [1, 2, 3] }], ['led', { angle: -5 }]));
  const [p] = thingsFromCsv(venueCsv(room, l, 'projector'));
  assert.equal(p.name, '=Left, "A"');
  near(p.shiftV, 0.35);
  assert.deepEqual([p.hung, p.pos, p.lens], [true, [1, 2, 3], 'custom']);
  assert.equal(thingsFromCsv(venueCsv(room, l, 'led'))[0].angle, -5);
  M.validateVenue(roomWith(['projector', p]));
  assert.throws(() => thingsFromCsv('name,lumens\nA,bright'), /Row 2/);
  assert.throws(() => thingsFromCsv('name,lumens\nA,-5'), /must be/);
  assert.throws(() => thingsFromCsv('a,b\n1,2'), /no “throw ratio”/);
  for (const o of room.objects) assert.ok(studyLines(o, room, l).every((r) => r.length === 2));
});

test('the catalogue: every row is usable, filters work, bad own rows are dropped', () => {
  for (const r of CATALOGUE) {
    const o = { ...M.newThing(r.kind), ...r.figures };
    M.validateVenue(roomWith([r.kind, r.figures.lens ? M.useLens(o, r.figures.lens) : o]));
  }
  assert.ok(searchCatalogue(CATALOGUE, { kind: 'projector', lumens: 20000, pixels: 3840 }).every((r) => r.figures.lumens >= 20000 && r.figures.pxW >= 3840));
  assert.equal(searchCatalogue(CATALOGUE, { words: 'touring 3.9' }).length, 1);
  const own = { kind: 'led', name: 'X', brand: 'Y', light: 'LED', figures: figuresOf(M.newThing('led')) };
  assert.equal(readOwn(JSON.stringify([own, { ...own, figures: { ...own.figures, nits: 'much' } }, null])).length, 1);
  assert.deepEqual(readOwn('{'), []);
});

test('real projectors: complete, sourced and fitted with a lens that suits', () => {
  for (const r of MODELS) {
    assert.match(r.source, /^https:\/\//, r.name);
    for (const [low, high] of r.lenses) assert.ok(low <= high && low >= 0.1);
    for (const key of ['lumens', 'pxW', 'pxH', 'bodyW', 'bodyH', 'bodyD', 'weight', 'power', 'shiftUp']) assert.ok(Number.isFinite(r.figures[key]), r.name + ' ' + key);
    r.lenses.forEach((_, i) => M.validateVenue({ ...M.defaultVenue(), objects: [asModel(M.newThing('projector'), r, i)] }));
  }
  assert.equal(new Set(MODELS.map((r) => r.brand + r.name)).size, MODELS.length);
  const epson = MODELS.find((r) => r.name === 'EB-PU2220B'), o = asModel({ ...M.newThing('projector'), throw: 3, shiftV: 0.9 }, epson);
  assert.deepEqual([o.throwMin, o.throwMax, o.throw, o.shiftV], [2.42, 3.71, 3, 0.6]);
  assert.equal(asModel({ ...M.newThing('projector'), throw: 12 }, epson).throw, 7.41);
  assert.equal(searchCatalogue(CATALOGUE, { words: 'epson pu2220' }).length, 1);
});

test('the client page holds the room, and a password hides it', async () => {
  const room = { title: { project: 'Gala' }, modes: [] };
  const open = snapshotPage(await sealRoom(room), 'export const a = "</script>";', '<Gala>');
  assert.match(open, /<title>&#60;Gala&#62;<\/title>/);
  assert.equal(open.match(/<\/script>/g).length, 1);
  assert.doesNotMatch(open, /^export /m);
  const sealed = await sealRoom(room, 'pw'), from = (t) => Buffer.from(t, 'base64');
  assert.ok(sealed.salt && sealed.rounds >= 300000);
  const base = await crypto.subtle.importKey('raw', Buffer.from('pw'), 'PBKDF2', false, ['deriveKey']), key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: from(sealed.salt), iterations: sealed.rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: from(sealed.iv) }, key, from(sealed.data));
  assert.deepEqual(JSON.parse(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).text()), room);
});

test('PDF: words are read with their place, also with the fonts a browser packs', async () => {
  const own = await readPdfPage(writePdf([{ title: 'Größe (1) \\', pictures: [], text: [{ x: 15, y: 40, text: '5 € – x' }] }]));
  const words = own.shapes.filter((s) => s.text).map((s) => s.text);
  assert.deepEqual(words.slice(0, 2), ['Größe (1) \\', '5 € – x']);
  const page = await readPdfPage(new Uint8Array(fs.readFileSync(new URL('./fixtures/plan-text.pdf', import.meta.url))));
  const said = page.shapes.filter((s) => s.text);
  assert.equal(said[0].text, 'Hall plan 12.5 m');
  assert.equal(said.slice(1, 18).map((s) => s.text).join(''), 'Größe:Bühne→10×6m');
  near(said[0].width, 7.06, 0.01);
  const door = said.find((s) => s.text === 'Door left');
  assert.ok(Math.abs(door.at[0]) < 1e-6 && door.at[1] < 0, 'turned to read upwards');
});

const roomOf = (...objects) => M.resolveVenue(M.validateVenue({ ...M.defaultVenue(), objects }));
const spots = (room, kind) => room.objects.filter((o) => o.kind === kind).map((o) => o.pos.map((n) => Math.round(n * 100) / 100 + 0));

test('live copies: line, circle, fan and mirror', () => {
  const o = M.newThing('projector', [], { name: 'Dome 1', pos: [0, 2, 5], turn: [0, -10, 0] }), several = (...array) => roomOf({ ...o, array });
  assert.deepEqual(spots(several({ way: 'row', count: 3, x: 1.5 }), 'projector'), [[0, 2, 5], [1.5, 2, 5], [3, 2, 5]]);
  const ring = several({ way: 'ring', count: 4 });
  assert.deepEqual(ring.objects.map((x) => x.name), ['Dome 1', 'Dome 2', 'Dome 3', 'Dome 4']);
  assert.equal(new Set(ring.objects.map((x) => x.id)).size, 4);
  // Each looks at the middle as the first one does.
  for (const x of ring.objects) {
    const m = M.toLocal(M.frameOf(x), [0, x.pos[1], 0]);
    near(m[0], 0, 1e-9);
    assert.ok(m[2] < 0);
    near(Math.hypot(x.pos[0], x.pos[2]), 5, 1e-9);
  }
  assert.deepEqual(spots(several({ way: 'ring', count: 3, sweep: 180 }), 'projector'), [[0, 2, 5], [-5, 2, 0], [0, 2, -5]]);
  assert.deepEqual(several({ way: 'fan', count: 3, angle: 20 }).objects.map((x) => x.turn[0]), [0, 20, 40]);
  // Effectors after each other: a line, and the line seen in a mirror.
  assert.deepEqual(spots(several({ way: 'row', count: 2, x: 1 }, { way: 'mirror-x', at: -1 }), 'projector'), [[0, 2, 5], [-2, 2, 5], [1, 2, 5], [-3, 2, 5]]);
  const share = M.sharedSettings({ ...o, lumens: 9000, array: [{ way: 'fan' }] });
  assert.ok(share.lumens === 9000 && !('pos' in share) && !('name' in share) && !('array' in share));
});

test('a mirrored projector lights the mirrored spot, lens shift included', () => {
  const o = M.newThing('projector', [], { pos: [3, 2, 6], turn: [-20, 5, 3], shiftH: 0.1, shiftV: 0.2 });
  for (const [way, axis] of [['mirror-x', 0], ['mirror-z', 2]]) {
    const room = roomOf({ ...o, array: [{ way, at: 1 }] }), [a, b] = room.objects.map((x) => M.lensOfThing(x, room));
    const d = M.rayOf(a, 0.2, 0.7), p = a.pos.map((v, k) => v + d[k] * 4), q = p.map((v, k) => (k === axis ? 2 - v : v));
    const seen = M.seeFrom(b, q);
    near(seen[0], 0.8, 1e-9);
    near(seen[1], 0.7, 1e-9);
  }
});

test('copies follow, bring their fold mirror and their load, and can be made separate', () => {
  const truss = M.newThing('truss', [], { pos: [0, 0, 2], w: 8, h: 5 }), light = M.newThing('light', [truss], { mount: { to: truss.id, along: 0.1, drop: 0.3 }, array: [{ way: 'truss', count: 3, to: 0.9 }] });
  const room = roomOf({ ...truss, array: [{ way: 'row', count: 2, x: 0, z: 3 }] }, light);
  assert.deepEqual(spots(room, 'light').map((p) => [p[0], p[2]]), [[-3.2, 2], [0, 2], [3.2, 2], [-3.2, 5], [0, 5], [3.2, 5]]);
  assert.equal(M.loadFigures(room).trusses.size, 2, 'each truss carries its own three lights');
  // Made separate, everything stands where it stood.
  const venue = M.validateVenue({ ...M.defaultVenue(), objects: [{ ...truss, array: [{ way: 'row', count: 2, x: 0, z: 3 }] }, light] });
  const first = M.validateVenue({ ...venue, objects: bakeCopies(venue.objects, M.resolveVenue(venue), light.id) });
  assert.equal(first.objects.length, 4);
  assert.deepEqual(spots(M.resolveVenue(first), 'light').sort(), spots(room, 'light').sort());
  const both = M.validateVenue({ ...first, objects: bakeCopies(first.objects, M.resolveVenue(first), truss.id) });
  assert.equal(both.objects.length, 8);
  assert.ok(both.objects.every((o) => !o.array && !o.of && !o.by));
  assert.deepEqual(spots(M.resolveVenue(both), 'light').sort(), spots(room, 'light').sort());

  const fold = M.newThing('mirror', []), p = M.newThing('projector', [fold], { mirror: fold.id, array: [{ way: 'ring', count: 2 }] }), folded = roomOf(fold, p);
  assert.equal(folded.objects.filter((o) => o.kind === 'mirror').length, 2);
  const [a, b] = folded.objects.filter((o) => o.kind === 'projector').map((o) => M.lensOfThing(o, folded));
  a.pos.forEach((v, k) => near(b.pos[k], k === 1 ? v : -v, 1e-9));
});

test('too many copies are refused', () => {
  const o = M.newThing('projector', []);
  assert.throws(() => roomOf({ ...o, array: [{ way: 'ring', count: 17 }] }), /16 projectors/);
  assert.throws(() => roomOf({ ...M.newThing('box', []), array: [{ way: 'row', count: 30 }, { way: 'row', count: 3 }] }), /60 copies/);
  assert.throws(() => roomOf({ ...o, array: [{ way: 'constructor' }] }), /copies/);
});

test('the study keeps the order of its pages and your own text', () => {
  const v = M.defaultVenue();
  v.study = { ...v.study, pages: ['light', 'notes', 'cover', 'light', 'x'], notes: 'Load in at 8' };
  const s = M.validateVenue(v).study;
  assert.deepEqual([s.pages, s.heading, s.notes], [['light', 'notes', 'cover'], 'Notes', 'Load in at 8']);
  assert.deepEqual(breakText('one two three\n\nabcdefghij', 15, 11), [{ text: 'one two', join: '\n' }, { text: 'three', join: ' ' }, { text: '', join: '\n' }, { text: 'abcdefg', join: '\n' }, { text: 'hij', join: '' }]);
  assert.deepEqual(breakText('', 13, 11), []);
});

test('PDF text: Helvetica widths, other letters as drawn pieces that keep their meaning', () => {
  near(textWidth('Hello', 72 / 25.4, false), 2.278, 1e-6);
  assert.equal(winText('5 € (x) Ž'), '5 \x80 \\(x\\) \x8e');
  assert.deepEqual(runsOf('Hall Зал'), [{ plain: true, text: 'Hall ' }, { plain: false, text: 'З' }, { plain: false, text: 'а' }, { plain: false, text: 'л' }]);
  assert.equal(runsOf('قاعة 12').length, 1, 'right to left is drawn as one line');
  assert.deepEqual([...packRuns(Uint8Array.of(0, 0, 0, 5, 6, 6))], [254, 0, 1, 5, 6, 0, 6, 128]);
  const letters = (text) => ({ wide: 0.5 * [...text].length, left: 0, down: 0.25, w: 8, h: 10, px: 8, bits: new Uint8Array(10).fill(170) });
  const file = Buffer.from(writePdf([{ title: 'Зал', pictures: [{ jpeg: new Uint8Array([255, 216, 255, 217]), w: 2, h: 1, x: 10, y: 10, width: 100, labels: [{ x: 0.5, y: 0.5, text: 'Screen (1)', colour: '#ff8000' }] }], text: [] }], { title: 'Зал', letters })).toString('latin1');
  assert.match(file, /\/Subtype \/Type3/);
  assert.match(file, /<01> <0417>/);
  assert.match(file, /\/Title <FEFF04170430043B>/);
  assert.ok(file.includes('(Screen \\(1\\)) Tj') && file.includes('1 0.5 0 rg'), 'names in pictures are text');
  const at = +/startxref\n(\d+)/.exec(file)[1];
  for (const [, place] of file.slice(at).matchAll(/^(\d{10}) 00000 n/gm)) assert.match(file.slice(+place, +place + 12), /^\d+ 0 obj/);
});

test('study pages: automatic pages, laying out, editing and checking', () => {
  const v = M.validateVenue({ ...M.defaultVenue(), objects: [{ ...M.newThing('screen', []), id: 's' }, { ...M.newThing('projector', []), id: 'p', name: 'Left' }], title: { project: 'Hall', client: '', author: '', revision: '', date: '' } });
  const seen = { objects: v.objects, lit: true, modeName: (m) => m };
  const pages = automaticPages({ ...v.study, pages: ['cover', 'projectors', 'led', 'notes'], notes: 'word '.repeat(1200) }, seen);
  assert.deepEqual(pages.slice(0, 2).map((p) => p.title), ['{project}', '{name}']);
  assert.ok(pages.length > 3, 'long text runs over pages');
  assert.equal(splitText('a\nb', { x: 15, y: 28, w: 267, size: 11 })[0].text, 'a\nb');
  // The automatic pages are allowed as the user's own.
  const own = M.validateVenue({ ...v, study: { ...v.study, custom: pages } });
  assert.deepEqual(own.study.custom, JSON.parse(JSON.stringify(pages)));
  assert.equal(v.study.custom, null);
  const facts = { title: v.title, objects: v.objects, rowsOf: () => [['Key', 'value '.repeat(30)], ['', 'plain']], aspectOf: () => 2 };
  const laid = layPage(pages[1], facts, 2, 4);
  assert.equal(laid.title, 'Left');
  near(laid.boxes[0].h, 55, 1e-9);
  assert.ok(laid.boxes[2].h > 12, 'a long figure takes more lines');
  assert.equal(layPage({ title: '{page} of {pages} {x}', items: [] }, facts, 2, 4).title, '2 of 4 {x}');
  // What is gone from the plan is said, and not printed.
  const gone = layPage(pages[1], { ...facts, objects: [] });
  assert.deepEqual(gone.boxes.map((b) => b.lost), [true, false, true]);
  assert.equal(gone.pictures.length, 1);
  const snapped = snapBox({ x: 15.9, y: 60, w: 50, h: 20 }, [{ x: 100, y: 61, w: 30, h: 10 }]);
  assert.deepEqual([snapped.x, snapped.y], [15, 61]);
  const item = newItem('text', { items: [] }, [{ x: 0, y: 40, w: 10, h: 20 }]);
  assert.equal(item.y, 66);
  for (const wrong of [{ ...item, x: -1 }, { ...item, size: 500 }, { ...item, kind: 'script' }, { kind: 'image', x: 1, y: 1, w: 9, aspect: 1, src: 'data:image/svg+xml;base64,AAAA' }, { kind: 'picture', x: 1, y: 1, w: 9, view: '$room', mode: 'no', caption: '' }]) assert.throws(() => cleanStudyPages([{ title: '', items: [wrong] }], ['picture']), /study page/);
  assert.throws(() => cleanStudyPages(Array(STUDY_LIMITS.pages + 1).fill({ title: '', items: [] }), []), /too many/);
});
