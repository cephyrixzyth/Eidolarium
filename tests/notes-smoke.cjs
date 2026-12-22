// Operator notes: a workspace note, a note on the live scene shown under the
// program monitor, a note on a projector output shown on the Projection page,
// and a lock. Start `python3 launch.py --no-browser` first.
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
    const show = () => p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')));
    const cards = p.locator('#notes-list .note-card');

    await p.click('#notes-add-scene');
    await cards.nth(0).locator('textarea').fill('Strobe on the drop');
    await cards.nth(0).locator('textarea').press('Tab');
    await p.locator('#scene-note:not([hidden])').waitFor();
    assert.equal(await p.textContent('#scene-note'), 'Strobe on the drop');

    await p.click('#notes-add');
    await cards.nth(1).locator('textarea').fill('Left blend is soft');
    await cards.nth(1).locator('textarea').press('Tab');
    await cards.nth(1).locator('select').first().selectOption('output:0');
    await cards.nth(1).locator('.note-lock').click();
    await cards.nth(1).locator('textarea[readonly]').waitFor();
    assert.equal(await cards.nth(1).locator('.note-remove').isDisabled(), true);

    await p.waitForTimeout(500);
    const notes = (await show()).notes;
    assert.equal(notes.length, 2);
    assert.match(notes[0].on, /^scene:/);
    assert.deepEqual([notes[1].on, notes[1].locked, notes[1].text], ['output:0', true, 'Left blend is soft']);

    await p.evaluate(() => (location.hash = '#mapping'));
    await p.locator('#mapping-notes:not([hidden])').waitFor();
    assert.match(await p.textContent('#mapping-notes'), /Output 01: Left blend is soft/);

    // A different scene hides the scene note.
    await p.evaluate(() => (location.hash = '#stage'));
    await p.locator('.scene-card:not(.selected)').first().click();
    await p.locator('#scene-note[hidden]').waitFor({ state: 'attached' });

    assert.deepEqual(errors, []);
    console.log('notes smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
