// Show flow: a finished list fades to black, songs start by name and hold their
// end, an interlude returns to its cue, the attract cue comes and goes, a cue
// sheet goes out and back in, the run-through check reports, and the stage
// display follows on the remote port.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const remotePort = 20000 + Math.floor(Math.random() * 20000);

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1340, height: 1000 }, acceptDownloads: true });
    const p = await context.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    p.setDefaultTimeout(20000);
    await p.evaluate(() => (location.hash = '#cues'));
    const rows = p.locator('.cue-row');
    const saved = async () => {
      await p.waitForTimeout(700); // Edits are saved a moment after the last one.
      return p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')));
    };
    const active = () => p.evaluate(() => [...document.querySelectorAll('.cue-row')].findIndex((r) => r.classList.contains('active')));
    const status = (re) => p.waitForFunction((t) => new RegExp(t).test(document.querySelector('#cue-status').textContent), re, { timeout: 30000 });
    // Five cues from a cue sheet: two songs, one grouped cue and one called-only cue.
    const sheet = 'cue,song,name,scene,seconds,fade\n1,Opening,House open,Orbital Loom,2,0\n2,,Second look,Solar Fern,2,0\n3,Encore,Third look,Orbital Loom,2,0\n,,Lights,Orbital Loom,5,0\n,,Interlude,Solar Fern,1,0\n';
    await p.setInputFiles('#import-markers-file', { name: 'cues.csv', mimeType: 'text/csv', buffer: Buffer.from(sheet) });
    await p.waitForFunction(() => document.querySelectorAll('.cue-row').length === 5);
    const option = async (row, name, value) => {
      const r = rows.nth(row);
      if (!(await r.locator('.cue-opts').isVisible())) await r.locator('.cue-opts-toggle').click();
      const control = r.locator('.cue-opt').filter({ has: p.getByText(name, { exact: true }) }).locator('input, select');
      if ((await control.evaluate((n) => n.tagName)) === 'SELECT') await control.selectOption(value);
      else {
        await control.fill(value);
        await control.press('Tab');
      }
    };
    await option(3, 'Plays', 'group');
    await option(4, 'Plays', 'skip');
    await option(1, 'Then', '0');
    await option(1, 'Jump this often', '1');
    assert.deepEqual((await saved()).cues.map((c) => [c.group, c.skip, c.jump, c.jumpTimes, c.song]), [
      [undefined, undefined, undefined, undefined, 'Opening'],
      [undefined, undefined, 0, 1, undefined],
      [undefined, undefined, undefined, undefined, 'Encore'],
      [true, undefined, undefined, undefined, undefined],
      [undefined, true, undefined, undefined, undefined],
    ]);
    // Moving a cue keeps the jump on its target.
    await rows.nth(0).locator('button[aria-label$="later"]').click();
    assert.equal((await saved()).cues[0].jump, 1);
    await p.click('#cue-undo');
    assert.equal((await saved()).cues[1].jump, 0);

    // The list plays through: 1, 2, jump to 1 once, 2, 3, and fades to black.
    await p.locator('#flow-order summary').click();
    await p.selectOption('#flow-end', 'black');
    await p.locator('#cue-rehearsal summary').click();
    await p.check('#rehearse');
    await p.click('#sequence');
    await status('list is over');
    const log = await p.$$eval('#rehearsal-table tbody tr', (trs) => trs.map((tr) => tr.cells[0].textContent));
    assert.deepEqual(log, ['1', '2', '1', '2', '3']);
    await p.waitForFunction(() => {
      const c = document.createElement('canvas');
      c.width = c.height = 16;
      const g = c.getContext('2d');
      g.drawImage(document.querySelector('#program'), 0, 0, 16, 16);
      return g.getImageData(0, 0, 16, 16).data.every((v, i) => i % 4 === 3 || v < 4);
    });
    // Go starts again, with the picture back up.
    await p.click('#cue-next');
    assert.equal(await active(), 0);
    await p.waitForFunction(() => !/list is over/.test(document.querySelector('#cue-status').textContent));

    // Songs: a click starts one, and Hold its last cue waits there.
    await option(2, 'When the song ends', 'wait');
    await p.locator('#setlist button', { hasText: 'Encore' }).click();
    assert.equal(await active(), 2);
    assert.equal(await p.locator('#setlist button[aria-current]').textContent(), '2. Encore');
    await status('end of the song');
    await p.click('#sequence');

    // An interlude comes round, plays its second, and goes back to its cue.
    for (const [i, s] of [[0, '60'], [1, '60']]) {
      await rows.nth(i).locator('input[type=number]').first().fill(s);
      await rows.nth(i).locator('input[type=number]').first().press('Tab');
    }
    await p.fill('#flow-interlude-minutes', '0.05');
    await p.press('#flow-interlude-minutes', 'Tab');
    await p.selectOption('#flow-interlude-cue', { index: 4 });
    await p.click('#sequence');
    await status('interlude, then back to cue 1');
    assert.equal(await active(), 4);
    await p.waitForFunction(() => document.querySelectorAll('.cue-row')[0].classList.contains('active'));
    // It picked up where it left: well under the full minute.
    assert.ok(Number(/(\d+) s remaining/.exec(await p.textContent('#cue-status'))[1]) < 59);
    await p.fill('#flow-interlude-minutes', '0');
    await p.press('#flow-interlude-minutes', 'Tab');
    await p.click('#sequence');

    // Nobody around: the attract cue comes up, and a key brings the old look back.
    const before = await p.textContent('#scene-name');
    await p.fill('#flow-idle-minutes', '0.05');
    await p.press('#flow-idle-minutes', 'Tab');
    await p.selectOption('#flow-idle-cue', { index: 4 });
    await status('attract');
    assert.equal(await active(), 4);
    await p.waitForTimeout(1500);
    assert.equal(await active(), 4, 'the attract cue plays on');
    await p.keyboard.press('Shift');
    await p.waitForFunction(() => !document.querySelector('.cue-row.active'));
    assert.equal(await p.textContent('#scene-name'), before);
    await p.fill('#flow-idle-minutes', '0');
    await p.press('#flow-idle-minutes', 'Tab');

    // The cue sheet out again.
    const [file] = await Promise.all([p.waitForEvent('download'), p.click('#save-cue-sheet')]);
    const text = fs.readFileSync(await file.path(), 'utf8');
    assert.match(text, /^\uFEFFcue,song,name,scene/);
    assert.match(text, /1,Opening,House open,Orbital Loom/);

    // The run-through check.
    await p.locator('#run-through summary').click();
    await p.click('#run-check');
    await p.waitForFunction(() => document.querySelector('#run-report').dataset.done === 'true', null, { timeout: 90000 });
    const report = JSON.parse(await p.getAttribute('#run-report', 'data-report'));
    assert.equal(report.checked, 5);
    assert.ok(report.rows.every((r) => r.readyMs > 0 && r.frames === 30));

    // Stage display on the remote port.
    await p.goto(url + '#settings');
    await p.fill('#setting-bridge-remotePort', String(remotePort));
    await p.press('#setting-bridge-remotePort', 'Tab');
    await p.fill('#setting-bridge-pin', '24680');
    await p.press('#setting-bridge-pin', 'Tab');
    await p.check('#setting-bridge-remoteEnabled');
    await p.locator('.cx-pin strong', { hasText: '24680' }).waitFor();
    await p.goto(url + '#cues');
    await p.locator('#stage-display summary').click();
    await p.locator('#stage-address a').waitFor();
    await p.fill('#stage-message', 'Two minutes');
    await p.click('#stage-send');
    await p.click('#sequence');
    const s = await context.newPage();
    s.on('pageerror', (e) => errors.push('stage: ' + e.message));
    await s.goto('http://127.0.0.1:' + remotePort + '/stage.html');
    await s.fill('#pin', '24680');
    await s.click('#login button');
    await s.locator('#now', { hasText: 'House open' }).waitFor();
    assert.equal(await s.textContent('#message'), 'Two minutes');
    assert.equal(await s.textContent('#next'), 'Second look');
    assert.match(await s.textContent('#left'), /^\d:\d\d$/);
    await s.click('#view');
    assert.equal(await s.locator('#rows tr[data-cue]').count(), 5);
    assert.equal(await s.textContent('#delay'), 'On time');
    if (process.env.EIDOLARIUM_SHOTS) await s.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/rundown.png' });
    await s.click('#view');
    if (process.env.EIDOLARIUM_SHOTS) await s.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/stage.png' });
    if (process.env.EIDOLARIUM_SHOTS) await p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/cues.png', fullPage: true });
    assert.deepEqual(errors, []);
    console.log('show flow smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
