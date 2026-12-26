import test from 'node:test';
import assert from 'node:assert/strict';
import { accentWarning, contrastRatio, inkOn } from '../contrast.js';

test('contrast ratio matches WCAG values', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff') * 10) / 10, 21);
  assert.equal(contrastRatio('#777', '#fff'), null);
  assert.ok(contrastRatio('#717a6f', '#222723') >= 3, 'field outlines reach 3:1 on the input background');
});

test('accent warning only for dark accents', () => {
  assert.equal(accentWarning('#e8ba7c'), '');
  assert.match(accentWarning('#2a2f2b'), /^Contrast 1\.\d:1.*lighter/);
});

test('on a light theme the warning is for pale accents', () => {
  assert.match(accentWarning('#e8ba7c', '#f1f0ea'), /darker/);
  assert.equal(accentWarning('#7d4f0e', '#f1f0ea'), '');
});

test('words on an accent button can be read on any accent', () => {
  for (const accent of ['#e8ba7c', '#7d4f0e', '#ffee00', '#1133aa', '#808080']) assert.ok(contrastRatio(accent, inkOn(accent)) >= 4.5, accent);
});

test('a theme background may be written short', () => {
  assert.match(accentWarning('#2a2f2b', '#000'), /^Contrast 1\.\d:1.*lighter/);
  assert.match(accentWarning('#e8e8e8', '#fff'), /darker/);
});
