import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutConfig, validateProjection } from '../projection.js';
import { bendMesh, regularMesh } from '../projection-advanced.js';
import { readBourke, readLayoutCsv, readMpcdi, remapGrid, warpGrid, writeBourke, writeLayoutCsv, writeMpcdi } from '../warp-files.js';

function bentOutput() {
  const o = layoutConfig('pair').outputs[1];
  o.mesh = bendMesh(regularMesh(5, 5), 5, 5, 'bulge', -0.12);
  o.meshSize = [5, 5];
  o.corners = [[0.08, 0.05], [0.95, 0.1], [0.9, 0.92], [0.05, 0.97]];
  return o;
}
// The largest distance between two warps, over a grid of picture points.
function difference(a, b) {
  const A = warpGrid(a), B = warpGrid(b);
  const at = regularMesh(9, 9);
  const pa = remapGrid({ ...A, from: regularMesh(A.columns, A.rows), to: A.points }, at);
  const pb = remapGrid({ ...B, from: regularMesh(B.columns, B.rows), to: B.points }, at);
  return Math.max(...pa.map((p, i) => Math.hypot(p[0] - pb[i][0], p[1] - pb[i][1])));
}
const asOutput = (r) => ({ ...layoutConfig().outputs[0], mesh: r.mesh, meshSize: r.meshSize });

test('a Bourke mesh opens to the warp it was written from', () => {
  const o = bentOutput();
  const back = asOutput(readBourke(writeBourke(o)));
  assert.ok(difference(o, back) < 0.004, 'off by ' + difference(o, back));
  assert.equal(readBourke(writeBourke(layoutConfig().outputs[0])).missing, 0);
  assert.throws(() => readBourke('1\n3 3\n'), /polar/);
  assert.throws(() => readBourke('2\n3 3\n0 0 0 0 1'), /cut short/);
});

test('a picture turned on its output stays turned', () => {
  for (const rotate of [90, 180, 270]) {
    const o = { ...bentOutput(), rotate };
    assert.ok(difference(o, asOutput(readBourke(writeBourke(o)))) < 0.004);
  }
});

test('a Bourke mesh with v pointing down is turned the right way up', () => {
  const lines = writeBourke(bentOutput()).trim().split('\n');
  const flipped = [...lines.slice(0, 2), ...lines.slice(2).map((l) => l.split(' ').map((v, i) => (i === 3 ? 1 - v : v)).join(' '))].join('\n');
  assert.ok(difference(bentOutput(), asOutput(readBourke(flipped))) < 0.004);
});

test('an MPCDI package keeps the crop and the warp of every output', async () => {
  const show = layoutConfig('pair');
  show.outputs[1] = bentOutput();
  const zip = await writeMpcdi(show.outputs.map((config) => ({ config, width: 1920, height: 1080 })));
  const back = await readMpcdi(zip);
  assert.equal(back.length, 2);
  back[1].crop.forEach((v, i) => assert.ok(Math.abs(v - show.outputs[1].crop[i]) < 1e-6));
  assert.ok(difference(show.outputs[1], asOutput(back[1])) < 0.01, 'off by ' + difference(show.outputs[1], asOutput(back[1])));
});

test('the layout CSV reads back, in any column order, and explains bad cells', () => {
  const show = layoutConfig('wall');
  show.outputs[2].rotate = 90;
  const rows = readLayoutCsv(writeLayoutCsv(show));
  assert.equal(rows.length, 4);
  rows.forEach((r, i) => {
    r.crop.forEach((v, k) => assert.ok(Math.abs(v - show.outputs[i].crop[k]) < 1e-5));
    assert.deepEqual(r.corners, show.outputs[i].corners);
  });
  assert.equal(rows[2].rotate, 90);
  assert.deepEqual(readLayoutCsv('rotate,output\n180,2')[0], { output: 2, crop: undefined, corners: undefined, feather: undefined, rotate: 180 });
  assert.throws(() => readLayoutCsv('a,b\n1,2'), /output/);
  assert.throws(() => readLayoutCsv('output,crop_x\n1,zz'), /Line 2/);
  validateProjection(show);
});
