import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DEFAULT_THEME, THEMES, themeById, themePicture } from '../themes.js';
import { contrastRatio } from '../contrast.js';
import { coerce } from '../settings.js';
import { nextRail } from '../rail.js';

const css = readFileSync(new URL('../theme.css', import.meta.url), 'utf8');
const colours = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
const base = colours(css.match(/:root\s*{([^}]*)}/)[1]);
const themes = new Map([[DEFAULT_THEME, base]]);
for (const [, id, block] of css.matchAll(/:root\[data-theme='([\w-]+)'\]\s*{([^}]*)}/g)) themes.set(id, { ...base, ...colours(block) });

test('every theme has colours, a picture and a place in the settings', () => {
  assert.deepEqual([...themes.keys()], THEMES.map((t) => t.id));
  for (const { id } of THEMES) {
    assert(existsSync(new URL('../' + themePicture(id), import.meta.url)), id);
    assert(id === DEFAULT_THEME || css.includes('url(' + themePicture(id) + ')'), id);
    assert.equal(coerce('ui.theme', id), id);
  }
  assert.equal(themeById('gone').id, DEFAULT_THEME);
});

test('text and controls can be read in every theme', () => {
  for (const [id, c] of themes) {
    for (const text of ['ink', 'muted', 'accent', 'green', 'danger', 'warn']) for (const under of ['bg', 'panel', 'input']) {
      const ratio = contrastRatio(c[text], c[under]);
      assert(ratio >= 4.5, `${id}: ${text} on ${under} is ${ratio.toFixed(2)}`);
    }
    assert(contrastRatio(c['accent-ink'], c.accent) >= 4.5, id + ': text on an accent button');
  }
});

test('the menu buttons go to icons and back, and hiding remembers which it was', () => {
  assert.equal(nextRail('full', 'labels'), 'icons');
  assert.equal(nextRail('icons', 'labels'), 'full');
  assert.equal(nextRail('icons', 'hide'), 'hidden');
  assert.equal(nextRail('hidden', 'hide', 'icons'), 'icons');
  assert.equal(nextRail('hidden', 'labels', 'full'), 'full');
});
