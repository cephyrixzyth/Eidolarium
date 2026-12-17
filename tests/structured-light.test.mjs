import assert from 'node:assert/strict';
import test from 'node:test';
import { gray, grayDecode, patternList, drawPattern, decode, projectorQuad, solveMesh, sampleDecoded, CODE_BITS } from '../structured-light.js';

test('Gray codes round-trip and neighbours differ by one bit', () => {
  for (let i = 0; i < 1024; i++) {
    assert.equal(grayDecode(gray(i)), i);
    if (i) assert.equal(Math.log2(gray(i) ^ gray(i - 1)) % 1, 0);
  }
  assert.equal(patternList().length, 2 + 4 * CODE_BITS);
});

// A tiny raster with the parts of CanvasRenderingContext2D drawPattern uses.
function raster(w, h) {
  const px = new Uint8Array(w * h);
  return {
    px,
    fillStyle: '#000',
    fillRect(x, y, rw, rh) {
      const v = this.fillStyle === '#fff' ? 255 : 0;
      for (let j = Math.max(0, y); j < Math.min(h, y + rh); j++) px.fill(v, j * w + Math.max(0, x), j * w + Math.min(w, x + rw));
    },
  };
}

// A camera looking at the wall at an angle: camera unit point -> projector unit point.
const view = ([u, v]) => {
  const d = 1 + 0.25 * u;
  return [(1.3 * u - 0.12) / d, (1.2 * v - 0.1 + 0.1 * u) / d];
};

test('a simulated camera recovers projector positions and solves a mesh', () => {
  const PW = 320,
    PH = 200,
    CW = 160,
    CH = 120;
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 10;
  const frames = patternList().map((p) => {
    const r = raster(PW, PH);
    drawPattern(r, PW, PH, p);
    const cam = new Uint8Array(CW * CH);
    for (let y = 0; y < CH; y++)
      for (let x = 0; x < CW; x++) {
        const [pu, pv] = view([x / (CW - 1), y / (CH - 1)]);
        const inside = pu >= 0 && pu < 1 && pv >= 0 && pv < 1;
        const lit = inside ? r.px[Math.floor(pv * PH) * PW + Math.floor(pu * PW)] : 0;
        cam[y * CW + x] = Math.max(0, Math.min(255, 25 + lit * 0.7 + noise()));
      }
    return cam;
  });
  const dec = decode(frames);
  assert.ok(dec.coverage > 0.5 && dec.coverage < 0.95, 'coverage ' + dec.coverage);
  let worst = 0;
  for (let y = 5; y < CH - 5; y += 7)
    for (let x = 5; x < CW - 5; x += 7) {
      const i = y * CW + x;
      if (Number.isNaN(dec.x[i])) continue;
      const [pu, pv] = view([x / (CW - 1), y / (CH - 1)]);
      if (pu < 0.02 || pu > 0.98 || pv < 0.02 || pv > 0.98) continue;
      worst = Math.max(worst, Math.abs(dec.x[i] - pu), Math.abs(dec.y[i] - pv));
    }
  assert.ok(worst < 0.02, 'worst decode error ' + worst);
  // The default quad finds the projector's corners in the camera image.
  const quad = projectorQuad(dec, CW, CH);
  assert.ok(quad);
  quad.forEach((q, k) => {
    const want = [[0.03, 0.03], [0.97, 0.03], [0.97, 0.97], [0.03, 0.97]][k];
    const got = view(q);
    assert.ok(Math.abs(got[0] - want[0]) < 0.03 && Math.abs(got[1] - want[1]) < 0.03, k + ': ' + got);
  });
  // A smaller quad inside the camera view gives nodes where the camera sees them.
  const target = [[0.3, 0.3], [0.7, 0.32], [0.68, 0.7], [0.32, 0.68]];
  const { mesh, missing } = solveMesh(dec, CW, CH, target, 3, 3);
  assert.deepEqual(missing, []);
  const centre = view([0.5, 0.5]);
  assert.ok(Math.abs(mesh[4][0] - centre[0]) < 0.02 && Math.abs(mesh[4][1] - centre[1]) < 0.02);
  // Outside the projected area nothing is found.
  assert.equal(sampleDecoded(dec, CW, CH, 0.01, 0.99), null);
  assert.ok(solveMesh(dec, CW, CH, [[0, 0.9], [0.05, 0.9], [0.05, 1], [0, 1]], 2, 2).missing.length > 0);
});

test('a camera that sees nothing decodes nothing', () => {
  const flat = patternList().map(() => new Uint8Array(100).fill(40));
  const dec = decode(flat);
  assert.equal(dec.seen, 0);
  assert.equal(projectorQuad(dec, 10, 10), null);
});
