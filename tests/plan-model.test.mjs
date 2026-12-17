import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defaultPlan,
  defaultProjector,
  validatePlan,
  projectorImage,
  sampleScreen,
  planSummary,
  planCsv,
  arcminutes,
  acuityBand,
  distanceForWidth,
} from '../plan-model.js';
import { evaluateNumber, wheelStep } from '../number-math.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + ' ≈ ' + b);

test('image size, lux and lens limits follow the throw ratio and shift', () => {
  const plan = defaultPlan(),
    p = { ...defaultProjector(), throw: 1.5, distance: 9, resolution: '1920x1200', lumens: 10000 };
  const img = projectorImage(p, plan);
  close(img.width, 6);
  close(img.height, 3.75);
  close(img.lux, 10000 / 22.5);
  close(img.nits, img.lux / Math.PI);
  close(img.pixel, 6 / 1920);
  assert.equal(img.worst, 'ok');
  // Shift +0.5 puts the bottom edge at the lens.
  close(projectorImage({ ...p, shiftV: 0.5 }, plan).rect.bottom, p.height);
  assert.equal(projectorImage({ ...p, throw: 2.5 }, plan).status.throw, 'out');
  assert.equal(projectorImage({ ...p, throw: 1.95 }, plan).status.throw, 'near');
  assert.equal(projectorImage({ ...p, shiftV: 0.9 }, plan).status.shiftV, 'out');
  // Stacking and lamp brightness scale the light.
  close(projectorImage({ ...p, stack: 2, brightness: 0.8 }, plan).lux, img.lux * 1.6);
  // A fixed UST lens ignores zoom and shift.
  const ust = projectorImage({ ...p, lens: 'ust', throw: 3, shiftV: 1.9, distance: 0.5 }, plan);
  close(ust.width, 2);
  assert.equal(ust.worst, 'ok');
  close(distanceForWidth(p, 4), 6);
});

test('screen sampling reports coverage, blend-aware brightness and overlap', () => {
  const plan = defaultPlan();
  const base = { ...defaultProjector(), throw: 1.5, height: 2.475 };
  plan.projectors = [{ ...base, distance: 9 }];
  let s = sampleScreen(plan);
  close(s.coverage, 1);
  assert.equal(s.overlap, 0);
  // Two images side by side on a wide screen, overlapping in the middle.
  plan.screen = { width: 6.4, height: 2.25, bottom: 1.35, gain: 1 };
  plan.projectors = [
    { ...base, distance: 5.4, x: -1.4 },
    { ...base, distance: 5.4, x: 1.4, lumens: 12000 },
  ];
  s = sampleScreen(plan);
  close(s.coverage, 1);
  assert.ok(s.overlap > 0.05 && s.overlap < 0.15, String(s.overlap));
  const middle = s.cells[Math.floor(s.rows / 2) * s.columns + s.columns / 2];
  assert.equal(middle.count, 2);
  assert.equal(middle.index, 1);
  plan.projectors = [{ ...base, distance: 4.5 }];
  const summary = planSummary(plan);
  assert.ok(summary.coverage < 0.6);
  assert.ok(summary.notes.some((n) => n.includes('gets no image')));
  plan.ambient = 400;
  assert.ok(planSummary(plan).notes.some((n) => n.includes('Contrast')));
});

test('acuity bands follow arcminutes from the audience', () => {
  close(arcminutes(0.001, 3.4377), 1, 1e-3);
  assert.equal(acuityBand(0.5), 'fine');
  assert.equal(acuityBand(1), 'ideal');
  assert.equal(acuityBand(2), 'coarse');
});

test('plans round-trip through show JSON and reject bad values', () => {
  assert.deepEqual(validatePlan(undefined), defaultPlan());
  const plan = defaultPlan();
  plan.projectors.push({ ...defaultProjector(1), stack: 3 });
  assert.deepEqual(validatePlan(JSON.parse(JSON.stringify(plan))), plan);
  for (const bad of [
    { ...plan, heatmap: 'nope' },
    { ...plan, projectors: [{ ...defaultProjector(), lens: 'zoom' }] },
    { ...plan, projectors: [{ ...defaultProjector(), stack: 1.5 }] },
    { ...plan, projectors: [{ ...defaultProjector(), resolution: '10x10' }] },
    { ...plan, projectors: Array.from({ length: 17 }, (_, i) => defaultProjector(i)) },
    { ...plan, screen: { ...plan.screen, width: -1 } },
  ])
    assert.throws(() => validatePlan(bad));
  const csv = planCsv({ ...plan, projectors: [{ ...defaultProjector(), name: 'Left, "A"' }] }).trim().split('\n');
  assert.equal(csv.length, 2);
  assert.ok(csv[1].startsWith('"Left, ""A"""'));
});

test('number fields take sums and relative changes', () => {
  assert.equal(evaluateNumber('40+40'), 80);
  assert.equal(evaluateNumber('*2', 5), 10);
  assert.equal(evaluateNumber('/2', 8), 4);
  assert.equal(evaluateNumber('+-40', 100), 60);
  assert.equal(evaluateNumber('(6-1)/2'), 2.5);
  assert.equal(evaluateNumber('-3'), -3);
  assert.equal(evaluateNumber('3,5'), 3.5);
  for (const bad of ['', 'alert(1)', '1/0', '2**3', '(1', '1)']) assert.equal(evaluateNumber(bad), null, bad);
  assert.equal(wheelStep(1, -1, 0.1, false), 1.1);
  close(wheelStep(1, 1, 0.1, true), 0.99);
});
