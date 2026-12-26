// A playlist for one output: its projector window steps through scenes by
// itself while the program stays, a cue takes the output and gives it back,
// and the show brings the playlist along to a browser that never had it.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1340, height: 1000 } });
    const p = await context.newPage();
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const [first, second, factory] = await p.evaluate(async () => {
      const cards = [...document.querySelectorAll('.scene-card')].map((c) => c.dataset.scene || c.dataset.id).filter(Boolean);
      const { PRESETS } = await import('/preset-catalog.js');
      return [cards[1], cards[2], PRESETS[0].id];
    });
    assert.ok(first && second && factory, 'scenes to play');
    await p.evaluate((scenes) => localStorage.setItem('eidolarium.scene-marks.v1', JSON.stringify({ scenes: {}, playlists: { Walls: scenes }, active: '' })), [first, second, factory]);
    await p.reload();
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#mapping'));
    const card = p.locator('#output-lists');
    await card.locator('summary').click();
    await card.getByRole('button', { name: 'Give an output a playlist' }).click();
    const row = card.locator('.output-list').first(),
      now = row.locator('.output-list-now');
    assert.equal(await row.getByLabel('Output 1 playlist').inputValue(), 'playlist:Walls');
    await row.getByLabel('Output 1 change every').fill('3600');
    await row.getByLabel('Output 1 change every').press('Tab');
    await row.getByLabel('Output 1 fade in seconds').fill('0');
    await row.getByLabel('Output 1 fade in seconds').press('Tab');
    const says = async (check, what) => {
      let t;
      for (let i = 0; i < 100; i++) {
        if (check((t = await now.textContent()))) return t;
        await p.waitForTimeout(100);
      }
      throw Error(what + ': ' + t);
    };
    const program = await p.locator('#scene-name').textContent();
    const a = await says((t) => t.startsWith('Now: '), 'the first scene');
    const popup = context.waitForEvent('page');
    await p.locator('#mapping-page').getByRole('button', { name: /^Open/ }).first().click();
    const out = await popup;
    await out.waitForSelector('#mapped-frame');
    // The colour averages of the window and of the program.
    const picture = (page, id) =>
      page.evaluate((sel) => {
        const t = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d', { willReadFrequently: true });
        t.drawImage(document.querySelector(sel), 0, 0, 8, 8);
        return [...t.getImageData(0, 0, 8, 8).data];
      }, id);
    const apart = (x, y) => x.reduce((sum, v, i) => sum + Math.abs(v - y[i]), 0) / x.length;
    let gap = 0;
    for (let i = 0; i < 50 && gap < 4; i++) {
      await p.waitForTimeout(100);
      gap = apart(await picture(out, '#mapped-frame'), await picture(p, '#program'));
    }
    assert.ok(gap >= 4, 'the window shows another picture than the program: ' + gap);
    await row.getByRole('button', { name: 'Output 1 next scene' }).click();
    const b = await says((t) => t.startsWith('Now: ') && t !== a, 'the second scene');
    await row.getByRole('button', { name: 'Output 1 next scene' }).click();
    await says((t) => t.startsWith('Now: ') && t !== a && t !== b, 'the scene from the preset library');
    assert.equal(await p.locator('#scene-name').textContent(), program, 'the program stays');
    if (process.env.EIDOLARIUM_SHOTS) await card.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/output-lists.png' });
    // On its own, by the clock.
    await row.getByLabel('Output 1 change every').fill('1');
    await row.getByLabel('Output 1 change every').press('Tab');
    await row.getByRole('button', { name: 'Output 1 next scene' }).click();
    const c = await says((t) => t.startsWith('Now: '), 'a scene');
    await says((t) => t.startsWith('Now: ') && t !== c, 'the next scene after a second');

    // A cue with black on output 1 has it until the next cue.
    await p.evaluate(() => (location.hash = '#cues'));
    for (let i = 0; i < 2; i++) await p.locator('#add-cue').click();
    const cue = p.locator('#cue-list .cue-row').first();
    await cue.locator('.cue-opts-toggle').click();
    await cue.getByRole('button', { name: 'Add an output' }).click();
    const command = (body) => p.evaluate((b) => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify(b) }), body);
    await p.evaluate(() => (location.hash = '#mapping'));
    await command({ type: 'cue', index: 0 });
    await says((t) => /A cue has/.test(t), 'the cue has the output');
    const sum = async () => (await picture(out, '#mapped-frame')).filter((_, i) => i % 4 !== 3).reduce((x, y) => x + y, 0);
    for (let i = 0; i < 100 && (await sum()) > 0; i++) await p.waitForTimeout(100);
    assert.equal(await sum(), 0, 'black by the cue');
    await command({ type: 'cue', index: 1 });
    await says((t) => t.startsWith('Now: '), 'the playlist has it back');
    for (let i = 0; i < 100 && (await sum()) === 0; i++) await p.waitForTimeout(100);
    assert.ok((await sum()) > 0);

    // Another browser without the playlist, with the saved show.
    await p.waitForTimeout(1500);
    await out.close();
    await p.evaluate(() => localStorage.removeItem('eidolarium.scene-marks.v1'));
    await p.goto(url + '#stage');
    await p.reload();
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#mapping'));
    await card.locator('summary').click();
    assert.equal(await row.getByLabel('Output 1 playlist').locator('option:checked').textContent(), 'Walls (3)');
    await says((t) => t.startsWith('Now: '), 'it plays after opening the show again');
    await row.getByRole('button', { name: 'Output 1 remove its playlist' }).click();
    assert.equal(await card.locator('.output-list').count(), 0);
    assert.deepEqual(errors, []);
    console.log('output lists smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
