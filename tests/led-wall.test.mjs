import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanWall, cutWall, planWall, wallCsv, wallGroups, wallSurfaces, wallTotals } from '../led-wall.js';
import { layoutConfig, validateProjection } from '../projection.js';
import { cleanSurfaces } from '../surfaces.js';

const path = (wall) => planWall(cleanWall(wall)).map((p) => p.column + ',' + p.row).join(' ');

test('the cable starts in any corner, runs either way and turns back', () => {
  assert.equal(path({ columns: 3, rows: 2 }), '0,0 1,0 2,0 2,1 1,1 0,1');
  assert.equal(path({ columns: 3, rows: 2, snake: false }), '0,0 1,0 2,0 0,1 1,1 2,1');
  assert.equal(path({ columns: 3, rows: 2, start: 'br' }), '2,1 1,1 0,1 0,0 1,0 2,0');
  assert.equal(path({ columns: 2, rows: 3, along: 'columns', start: 'bl' }), '0,2 0,1 0,0 1,0 1,1 1,2');
});

test('ports and breakers hold no more than they can, and whole lines where they fit', () => {
  // 650,000 pixels are 39 panels of 128 x 128: four lines of 8 with whole lines.
  const wall = cleanWall({ columns: 8, rows: 9 }),
    ports = wallGroups(wall, planWall(wall), 'port');
  assert.deepEqual(ports.map((p) => p.panels), [32, 32, 8]);
  const filled = cleanWall({ columns: 8, rows: 9, whole: false });
  assert.deepEqual(wallGroups(filled, planWall(filled), 'port').map((p) => p.panels), [39, 33]);
  // A line that is too long for a port starts on a port of its own.
  const long = cleanWall({ columns: 10, rows: 2, portPanels: 6 });
  assert.deepEqual(wallGroups(long, planWall(long), 'port').map((p) => p.panels), [6, 4, 6, 4]);
  // 230 V x 16 A x 80% = 2,944 W: 19 panels of 150 W, so two lines of 8.
  const breakers = wallGroups(wall, planWall(wall), 'circuit');
  assert.deepEqual(breakers.map((c) => c.panels), [16, 16, 16, 16, 8]);
  assert.ok(breakers.every((c) => c.watts <= 2944));
  const t = wallTotals(wall);
  assert.deepEqual([t.panels, t.ports, t.circuits, t.width, t.height, t.watts, t.weight], [72, 3, 5, 1024, 1152, 10800, 576]);
  assert.equal(wallTotals(cleanWall({ watts: 0 })).circuits, 0);
  assert.ok(wallTotals(cleanWall({ panelWidth: 1024, panelHeight: 1024 })).tooBig);
});

test('strips cover every panel once, fit the picture and do not overlap', () => {
  for (const raw of [
    { columns: 40, rows: 2 },
    { columns: 40, rows: 2, cut: 'ports' },
    { columns: 3, rows: 30, along: 'columns', cut: 'ports' },
    { columns: 60, rows: 12, panelWidth: 96, panelHeight: 144 },
    { columns: 10, rows: 10, cut: 'ports', portPanels: 7, whole: false, snake: true, start: 'tr' },
  ]) {
    const wall = cleanWall(raw),
      pieces = cutWall(wall, 1920, 1080),
      seen = new Map();
    for (const { picture, from: [x, y, w, h], to: [tx, ty] } of pieces) {
      assert.ok(tx >= 0 && ty >= 0 && tx + w <= 1920 && ty + h <= 1080);
      for (let i = 0; i < w; i += wall.panelWidth) for (let j = 0; j < h; j += wall.panelHeight) seen.set('wall ' + (x + i) + ',' + (y + j), (seen.get('wall ' + (x + i) + ',' + (y + j)) || 0) + 1);
      for (const o of pieces) if (o.picture === picture && o.from !== undefined && (o.to[0] !== tx || o.to[1] !== ty)) assert.ok(o.to[0] >= tx + w || o.to[0] + o.from[2] <= tx || o.to[1] >= ty + h || o.to[1] + o.from[3] <= ty, 'strips overlap');
    }
    assert.equal(seen.size, wall.columns * wall.rows);
    assert.ok([...seen.values()].every((n) => n === 1));
  }
  // 5,120 x 256 pixels in a full HD picture: 15 panels of 128 a strip.
  const wall = cleanWall({ columns: 40, rows: 2 });
  assert.deepEqual(cutWall(wall, 1920, 1080).map((p) => [p.from[0], p.from[2], ...p.to]), [[0, 1920, 0, 0], [1920, 1920, 0, 256], [3840, 1280, 0, 512]]);
  assert.throws(() => cutWall(cleanWall({ panelWidth: 512 }), 300, 300), /larger/);
});

test('strips become surfaces that an output accepts, and the plan is kept with the show', () => {
  const wall = cleanWall({ columns: 40, rows: 2 }),
    surfaces = cleanSurfaces(wallSurfaces(wall, cutWall(wall, 1920, 1080), 1920, 1080));
  assert.deepEqual(surfaces[1].crop, [0.375, 0, 0.375, 1]);
  const conf = { ...layoutConfig('solo'), wall };
  assert.deepEqual(validateProjection(conf).wall, wall);
  assert.equal(validateProjection(layoutConfig('solo')).wall, undefined);
  assert.throws(() => validateProjection({ ...conf, wall: { columns: 0 } }), /LED wall/);
  const lines = wallCsv(wall).trim().split('\r\n');
  assert.equal(lines.length, 81);
  assert.equal(lines[41], '41,3,1,4,40,2,4992,128,128,128');
});

test('screens in frames leave out the picture behind the frames', () => {
  const frames = { width: 1000, height: 500, across: 100, down: 50 },
    { outputs, overlap } = layoutConfig('six', 0.12, undefined, frames);
  assert.equal(overlap, 0);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' ' + b);
  // Three pictures of 1,000 mm and two gaps of 100 mm.
  near(outputs[0].crop[2], 1000 / 3200);
  near(outputs[1].crop[0], 1100 / 3200);
  near(outputs[2].crop[0] + outputs[2].crop[2], 1);
  near(outputs[3].crop[1], 550 / 1050);
  assert.deepEqual(outputs[1].feather, { left: 0, right: 0, top: 0, bottom: 0 });
  assert.deepEqual(validateProjection(layoutConfig('six', 0.12, undefined, frames)).frames, frames);
  // Without gaps nothing changes.
  assert.deepEqual(layoutConfig('six', 0.12, undefined, { ...frames, across: 0, down: 0 }), layoutConfig('six', 0.12));
  assert.throws(() => layoutConfig('six', 0, undefined, { ...frames, width: NaN }), /millimetres/);
});
