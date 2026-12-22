import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutConfig, validateProjection } from '../projection.js';
import {
  regularMesh,
  neutralColor,
  validMesh,
  validPolygon,
  meshDimensions,
  meshActive,
  resampleMesh,
  maskOutline,
  MAX_MASK_FEATHER,
  bendMesh,
  snapPoint,
  regularMesh as grid,
} from '../projection-advanced.js';
test('legacy v1 outputs gain neutral mapping and calibration fields', () => {
  const saved = layoutConfig('pair');
  for (const o of saved.outputs)
    for (const field of ['mesh', 'masks', 'tone', 'pattern']) delete o[field];
  const restored = validateProjection(saved);
  assert.equal(restored.outputs[0].mesh, null);
  assert.deepEqual(restored.outputs[1].tone, neutralColor());
  assert.equal(restored.outputs[0].pattern, 'grid');
  assert.deepEqual(restored.outputs[1].masks, []);
});
test('a map preserves nonplanar mesh, polygon masks, color and pattern through JSON', () => {
  const s = layoutConfig('six'),
    o = s.outputs[4];
  o.mesh = regularMesh();
  o.mesh[4] = [0.56, 0.47];
  o.masks = [
    {
      type: 'exclude',
      points: [
        [0.2, 0.1],
        [0.53, 0.23],
        [0.4, 0.4],
        [0.18, 0.42],
      ],
    },
  ];
  o.pattern = 'gray';
  o.tone.gamma = 1.25;
  o.tone.green = 0.91;
  const valid = validateProjection(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(s, valid);
  valid.outputs[4].mesh[4][0] = 0;
  assert.equal(o.mesh[4][0], 0.56);
  assert.deepEqual(meshDimensions(valid.outputs[4]), [3, 3]);
});
test('all 36 rectangular node counts survive show JSON and use independent row/column strides', () => {
  for (let columns = 2; columns <= 7; columns++) {
    for (let rows = 2; rows <= 7; rows++) {
      const show = layoutConfig(),
        output = show.outputs[0];
      output.meshSize = [columns, rows];
      output.mesh = regularMesh(columns, rows);
      assert.equal(output.mesh.length, columns * rows);
      assert.deepEqual(output.mesh[columns], [0, 1 / (rows - 1)]);
      assert.deepEqual(output.mesh[columns - 1], [1, 0]);
      assert.deepEqual(validateProjection(JSON.parse(JSON.stringify(show))), show);
      output.meshBypassed = true;
      const saved = validateProjection(show).outputs[0];
      assert.equal(meshActive(saved), false);
      assert.deepEqual(saved.mesh, output.mesh);
      assert.notEqual(saved.meshSize, output.meshSize);
    }
  }
});
test('resampling follows the original triangle diagonals and preserves coincident nodes and source data', () => {
  const old = regularMesh();
  old[4] = [0.66, 0.42];
  const newGrid = resampleMesh(old, [3, 3], [5, 5]);
  assert.deepEqual(newGrid[12], old[4]);
  assert.deepEqual(newGrid[6], [0.33, 0.21]);
  assert.ok(Math.abs(newGrid[7][0] - 0.58) < 1e-12);
  assert.equal(newGrid[7][1], 0.21);
  assert.deepEqual(resampleMesh(newGrid, [5, 5], [3, 3]), old);
  const rect = resampleMesh(old, [3, 3], [7, 3]);
  assert.deepEqual(rect[10], old[4]);
  rect[10][0] = 0;
  assert.equal(old[4][0], 0.66);
  // Sharp concave perimeter is valid with its midpoints but its four corners would fold.
  const curved = [
    [0.07, 0],
    [0.52, 0.57],
    [0.48, 0.45],
    [0.4, 1],
    [0.36, 0.87],
    [0.88, 0.15],
    [0.69, 1],
    [0.79, 0.68],
    [0.77, 0.66],
  ];
  assert.ok(validMesh(curved));
  assert.throws(() => resampleMesh(curved, [3, 3], [2, 2]), /would fold/);
});
test('rejects invalid dimensions, mismatched or folded rectangular grids and malformed bypass flags', () => {
  const show = layoutConfig(),
    out = show.outputs[0];
  for (const dims of [[1, 4], [2, 34], [4, 3.5], [3], [2, 3, 2], ['4', 3], null, '4x3']) {
    out.meshSize = dims;
    assert.throws(() => validateProjection(show));
  }
  out.meshSize = [4, 3];
  out.mesh = regularMesh(3, 4);
  assert.throws(() => validateProjection(show));
  out.mesh = regularMesh();
  assert.throws(() => validateProjection(show));
  out.mesh = regularMesh(4, 3);
  out.mesh[5] = [0.9, 0.5];
  assert.throws(() => validateProjection(show));
  out.mesh = regularMesh(4, 3);
  out.meshBypassed = 'on';
  assert.throws(() => validateProjection(show));
  delete out.meshSize;
  delete out.meshBypassed;
  assert.throws(() => validateProjection(show));
});
test('calibration rejects foldovers, intersecting/degenerate mask polygons and invalid tone', () => {
  const mesh = regularMesh();
  mesh[4] = [1, 1];
  assert.equal(validMesh(mesh), false);
  assert.equal(
    validPolygon([
      [0.02, 0.02],
      [0.8, 0.8],
      [0.02, 0.75],
      [0.8, 0.1],
    ]),
    false,
  );
  assert.equal(
    validPolygon([
      [0, 0],
      [0.2, 0.2],
      [0.4, 0.4],
    ]),
    false,
  );
  for (const [k, v] of [
    ['mesh', mesh],
    ['pattern', 'arbitrary'],
    ['tone', null],
    ['masks', [{ type: 'untrusted', points: [] }]],
    ['tone', { ...neutralColor(), gamma: 0 }],
  ]) {
    const s = layoutConfig();
    s.outputs[0][k] = v;
    assert.throws(() => validateProjection(s));
  }
});

test('mask shapes: ellipse fills its four-corner frame, curve passes through its points, feather is bounded', () => {
  const box = [
    [0.2, 0.2],
    [0.6, 0.2],
    [0.6, 0.8],
    [0.2, 0.8],
  ];
  const ring = maskOutline(box, 'ellipse', 32);
  assert.equal(ring.length, 32);
  for (const [x, y] of ring) {
    const dx = (x - 0.4) / 0.2,
      dy = (y - 0.5) / 0.3;
    assert.ok(Math.abs(dx * dx + dy * dy - 1) < 1e-9);
  }
  const curve = maskOutline(box, 'curve', 32);
  for (const corner of box) assert.ok(curve.some((p) => p[0] === corner[0] && p[1] === corner[1]));
  assert.deepEqual(maskOutline(box), box);
  const show = (mask) => {
    const s = layoutConfig();
    s.outputs[0].masks = [{ type: 'exclude', points: box, ...mask }];
    return s;
  };
  assert.doesNotThrow(() => validateProjection(show({ shape: 'ellipse', feather: 0.1 })));
  assert.equal(JSON.parse(JSON.stringify(validateProjection(show({ shape: 'curve' })))).outputs[0].masks[0].shape, 'curve');
  for (const bad of [{ shape: 'star' }, { feather: MAX_MASK_FEATHER + 0.01 }, { feather: -1 }])
    assert.throws(() => validateProjection(show(bad)));
  const five = show({ shape: 'ellipse' });
  five.outputs[0].masks[0].points = [...box, [0.4, 0.1]];
  assert.throws(() => validateProjection(five));
});

test('rounded masks, bent meshes and snapping', () => {
  const box = [
    [0.2, 0.2],
    [0.6, 0.2],
    [0.6, 0.8],
    [0.2, 0.8],
  ];
  const rounded = maskOutline(box, 'rounded', 32, 0.25);
  // Every point stays inside the frame and the corners are cut.
  assert.ok(rounded.every(([x, y]) => x >= 0.2 - 1e-9 && x <= 0.6 + 1e-9 && y >= 0.2 - 1e-9 && y <= 0.8 + 1e-9));
  assert.ok(!rounded.some(([x, y]) => Math.abs(x - 0.2) < 1e-6 && Math.abs(y - 0.2) < 1e-6));
  const show = (mask) => {
    const s = layoutConfig();
    s.outputs[0].masks = [{ type: 'exclude', points: box, ...mask }];
    return s;
  };
  assert.equal(validateProjection(show({ shape: 'rounded', radius: 0.3 })).outputs[0].masks[0].radius, 0.3);
  assert.throws(() => validateProjection(show({ shape: 'rounded', radius: 0.9 })));
  assert.throws(() => validateProjection(show({ shape: 'ellipse', radius: 0.1 })));
  const mesh = grid(5, 3);
  const arc = bendMesh(mesh, 5, 3, 'arc', 0.1);
  // The middle column rises by the amount; the edge columns stay put.
  assert.ok(Math.abs(arc[2][1] - (mesh[2][1] - 0.1)) < 1e-9 || arc[2][1] === 0);
  assert.equal(arc[0][1], mesh[0][1]);
  assert.ok(Math.abs(arc[7][1] - (mesh[7][1] - 0.1)) < 1e-9);
  const bulge = bendMesh(mesh, 5, 3, 'bulge', 0.2);
  assert.ok(bulge[6][0] < mesh[6][0]);
  assert.throws(() => bendMesh(grid(3, 3), 3, 3, 'arc', 0.5), /fold/);
  assert.deepEqual(snapPoint([0.505, 0.991], [[0.3, 0.2]]), [0.5, 1]);
  assert.deepEqual(snapPoint([0.31, 0.7], [[0.3, 0.2]]), [0.3, 0.7]);
  assert.deepEqual(snapPoint([0.4, 0.4], []), [0.4, 0.4]);
});
