import test from 'node:test';
import assert from 'node:assert/strict';
import { applyWeighting, weightingDb, weightingTable } from '../audio-weighting.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, a + ' vs ' + b);

test('weighting curves match the standard values', () => {
  near(weightingDb('A', 1000), 0, 1e-9);
  near(weightingDb('A', 100), -19.1, 0.2);
  near(weightingDb('A', 10000), -2.5, 0.2);
  near(weightingDb('C', 100), -0.3, 0.2);
  near(weightingDb('C', 31.5), -3.0, 0.2);
  near(weightingDb('468', 6300), 12.2, 0.3);
  near(weightingDb('D', 3150), 11.0, 0.6);
  assert.equal(weightingDb('none', 50), 0);
});

test('the byte table lowers bass under A-weighting', () => {
  const table = weightingTable('A', 512, 48000, 70);
  assert.equal(weightingTable('A', 512, 48000, 70), table, 'cached');
  const bins = new Uint8Array(512).fill(200);
  applyWeighting(bins, table);
  assert.ok(bins[1] < 120 && bins[21] > 195 && bins[21] <= 205);
  assert.equal(weightingTable('none', 512, 48000), null);
});
