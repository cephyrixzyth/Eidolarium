// Settings depth: changed markers, Changed only, profiles, Defaults section,
// contrast/scale/motion, and the save status in the tab title.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('dialog', (d) => d.accept());
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    const root = (fn) => p.evaluate(fn);
    // Skip link: first Tab stop, jumps to the main area without changing page.
    await p.evaluate(() => document.activeElement?.blur());
    await p.keyboard.press('Tab');
    assert.equal(await p.evaluate(() => document.activeElement.className), 'skip-link');
    await p.keyboard.press('Enter');
    assert.equal(await p.evaluate(() => document.activeElement.id), 'main');
    assert.equal(await p.evaluate(() => location.hash), '#stage');
    // Shortcut help is a modal dialog that hands focus back when closed.
    await p.focus('#play');
    await p.keyboard.press('Shift+Slash');
    assert.ok(await p.evaluate(() => document.querySelector('dialog.ls-help').open));
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(() => document.querySelector('dialog.ls-help').open), false);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'play');
    // Reduce motion follows the computer by default.
    assert.ok(await root(() => document.documentElement.classList.contains('reduce-motion')));
    // Save status in the tab title.
    await p.fill('#show-name', 'Title check');
    await p.waitForFunction(() => document.title.startsWith('\u2022 Title check'));
    await p.waitForFunction(() => document.title === 'Title check \u00b7 Eidolarium', null, { timeout: 5000 });
    // New cue length comes from Settings › Defaults.
    await p.evaluate(() => (location.hash = '#settings'));
    await p.waitForSelector('#settings-defaults');
    assert.equal(await p.textContent('#settings-changed-count'), 'All defaults');
    await p.fill('#setting-defaults-cueSeconds', '42');
    await p.press('#setting-defaults-cueSeconds', 'Enter');
    await p.selectOption('#setting-ui-contrast', 'high');
    await p.waitForFunction(() => document.documentElement.classList.contains('high-contrast'));
    await p.selectOption('#setting-ui-reduceMotion', 'off');
    assert.equal(await root(() => document.documentElement.classList.contains('reduce-motion')), false);
    // Markers and the Changed only filter.
    assert.equal(await p.textContent('#settings-changed-count'), '3 changed');
    assert.ok(await p.locator('.st-row[data-key="ui.contrast"] .st-mark').isVisible());
    assert.equal(await p.getAttribute('#settings-page a[data-section="interface"]', 'data-changed'), '2');
    await p.check('#settings-changed-only');
    assert.equal(await p.locator('#settings-page .st-row:visible').count(), 3);
    assert.equal(await p.locator('#settings-strobe').isVisible(), false);
    // Save a profile, reset one setting from its marker, then switch back.
    await p.fill('#profile-name', 'High contrast rig');
    await p.click('#profile-save');
    await p.click('.st-row[data-key="ui.contrast"] .st-mark');
    await p.waitForFunction(() => !document.documentElement.classList.contains('high-contrast'));
    assert.equal(await p.textContent('#settings-changed-count'), '2 changed');
    await p.uncheck('#settings-changed-only');
    await p.selectOption('#settings-profile', 'High contrast rig');
    await p.waitForFunction(() => document.documentElement.classList.contains('high-contrast'));
    assert.ok(await p.isVisible('#profile-undo'));
    await p.click('#profile-undo');
    await p.waitForFunction(() => !document.documentElement.classList.contains('high-contrast'));
    // Interface size scales the whole page.
    await p.locator('#setting-ui-scale').evaluate((e) => {
      e.value = '1.25';
      e.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal(await root(() => document.documentElement.style.zoom), '1.25');
    await p.locator('#setting-ui-scale').dblclick();
    assert.equal(await root(() => document.documentElement.style.zoom), '');
    // Delete the profile.
    await p.selectOption('#settings-profile', 'High contrast rig');
    await p.click('#profile-delete');
    assert.equal(await p.locator('#settings-profile option').count(), 1);
    // A dark accent colour warns about contrast; the default does not.
    assert.equal(await p.isHidden('#setting-ui-accent-warn'), true);
    const accent = (v) => p.$eval('#setting-ui-accent', (i, v) => ((i.value = v), i.dispatchEvent(new Event('input'))), v);
    await accent('#2a2f2b');
    assert.match(await p.textContent('#setting-ui-accent-warn'), /Contrast 1\.\d:1/);
    await accent('#e8ba7c');
    assert.equal(await p.isHidden('#setting-ui-accent-warn'), true);
    // Add a cue: 42 s long.
    await p.evaluate(() => (location.hash = '#cues'));
    await p.click('#add-cue');
    await p.waitForTimeout(500);
    const seconds = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).cues.at(-1).seconds);
    assert.equal(seconds, 42);
    assert.deepEqual(errors, []);
    console.log('settings depth ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
