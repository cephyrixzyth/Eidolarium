// Shared slider behaviour: context menu, typed sums, reset, Shift+arrows, lock,
// Learn from the menu, driven badges and Learn tags. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    const slider = p.locator('#param-intensity');
    const start = Number(await slider.inputValue());
    await slider.click({ button: 'right' });
    await p.waitForSelector('.pc-menu:not([hidden])');
    assert.match(await p.textContent('.pc-menu-title'), /Intensity/);
    await p.fill('.pc-menu-value', '20+10');
    await p.press('.pc-menu-value', 'Enter');
    assert.equal(await slider.inputValue(), '30');
    assert.equal(await p.textContent('#value-intensity'), '30%');
    assert.equal(await slider.getAttribute('aria-valuetext'), '30%');
    // Shift+arrow steps ten.
    await slider.focus();
    await p.keyboard.press('Shift+ArrowRight');
    assert.equal(await slider.inputValue(), '40');
    // Reset to default from the menu.
    await slider.click({ button: 'right' });
    await p.click('.pc-menu button:has-text("Reset to default")');
    assert.equal(Number(await slider.inputValue()), start);
    // Lock blocks clicks and keys.
    await slider.click({ button: 'right' });
    await p.click('.pc-menu button:has-text("Lock")');
    assert.equal(await slider.getAttribute('data-locked'), 'true');
    await slider.focus();
    await p.keyboard.press('ArrowRight');
    assert.equal(Number(await slider.inputValue()), start);
    await slider.click({ button: 'right' });
    await p.click('.pc-menu button:has-text("Unlock")');
    // Hotkeys on the focused slider: R random, D default, L lock.
    await slider.focus();
    let moved = false;
    for (let i = 0; i < 5 && !moved; i++) {
      await p.keyboard.press('r');
      moved = Number(await slider.inputValue()) !== start;
    }
    assert.ok(moved, 'R picks a random value');
    await p.keyboard.press('d');
    assert.equal(Number(await slider.inputValue()), start);
    await p.keyboard.press('l');
    assert.equal(await slider.getAttribute('data-locked'), 'true');
    await p.keyboard.press('r');
    assert.equal(Number(await slider.inputValue()), start);
    await p.keyboard.press('l');
    assert.equal(await slider.getAttribute('data-locked'), null);
    // Learn from the menu, then press a key to bind it.
    await slider.click({ button: 'right' });
    await p.click('.pc-menu button:has-text("Learn")');
    assert.ok(await p.evaluate(() => document.documentElement.classList.contains('learning')));
    await p.keyboard.press('KeyJ');
    await p.waitForFunction(() => document.getElementById('param-intensity').dataset.driven === 'key');
    await p.waitForSelector('.pc-tag[data-kind="key"]');
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !document.querySelector('.pc-tag'));
    // The binding shows in the menu and can be removed there.
    await slider.click({ button: 'right' });
    await p.click('.pc-menu button:has-text("Remove")');
    await p.waitForFunction(() => !document.getElementById('param-intensity').dataset.driven);
    // Undo for controls: a typed value, then a settings switch, each undone with Ctrl+Z.
    const before = await slider.inputValue();
    await slider.click({ button: 'right' });
    await p.fill('.pc-menu-value', '77');
    await p.press('.pc-menu-value', 'Enter');
    assert.equal(await slider.inputValue(), '77');
    await p.keyboard.press('Control+z');
    assert.equal(await slider.inputValue(), before);
    assert.match(await p.textContent('#notice'), /Undid: Intensity 77% → /);
    await p.keyboard.press('Control+Shift+z');
    assert.equal(await slider.inputValue(), '77');
    await p.evaluate(() => (location.hash = '#settings'));
    const fps = p.locator('#setting-ui-showFps');
    const was = await fps.isChecked();
    await fps.click();
    assert.equal(await fps.isChecked(), !was);
    await p.keyboard.press('Control+z');
    assert.equal(await fps.isChecked(), was);
    assert.match(await p.textContent('#notice'), /Undid: Show frame rate/);
    assert.deepEqual(errors, []);
    console.log('param controls smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
