import test from 'node:test';
import assert from 'node:assert/strict';
import { accentWarning, contrastRatio } from '../contrast.js';

test('contrast ratio matches WCAG values', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff') * 10) / 10, 21);
  assert.equal(contrastRatio('#777', '#fff'), null);
  assert.ok(contrastRatio('#717a6f', '#222723') >= 3, 'field outlines reach 3:1 on the input background');
});

test('accent warning only for dark accents', () => {
  assert.equal(accentWarning('#e8ba7c'), '');
  assert.match(accentWarning('#2a2f2b'), /^Contrast 1\.\d:1/);
});
