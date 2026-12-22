// Revisions: save a named version, change the show, restore it, and check the
// replaced show is under Restore previous. Start `python3 launch.py --no-browser` first.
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
    await p.fill('#show-name', 'Version one');
    await p.press('#show-name', 'Tab');
    await p.click('#revisions-open');
    assert.ok(await p.evaluate(() => document.getElementById('revisions-dialog').open));
    assert.match(await p.textContent('#revision-list'), /No revisions yet/);
    await p.fill('#revision-name', 'Before soundcheck');
    await p.click('#revision-save');
    await p.waitForSelector('#revision-list li[data-auto="false"]');
    assert.match(await p.textContent('#revision-list'), /Before soundcheck.*Version one/);
    await p.keyboard.press('Escape');
    // Change the show, then restore the revision.
    await p.fill('#show-name', 'Version two');
    await p.press('#show-name', 'Tab');
    await p.waitForTimeout(600);
    await p.click('#revisions-open');
    await p.click('#revision-list li[data-auto="false"] button:has-text("Restore")');
    await p.waitForFunction(() => document.getElementById('show-name').value === 'Version one');
    assert.equal(await p.isVisible('#recover'), true);
    // Rename and delete.
    await p.click('#revisions-open');
    await p.click('#revision-list li button:has-text("Rename")');
    await p.fill('#revision-list li input', 'Opening look');
    await p.press('#revision-list li input', 'Enter');
    assert.match(await p.textContent('#revision-list'), /Opening look/);
    p.once('dialog', (d) => d.accept());
    await p.click('#revision-list li button:has-text("Delete")');
    await p.waitForSelector('#revision-list .rev-empty');
    assert.deepEqual(errors, []);
    console.log('revisions ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
