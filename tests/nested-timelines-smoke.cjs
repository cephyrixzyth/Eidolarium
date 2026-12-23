// Nested timelines: cues go into one, it plays inside its cue, opens for editing,
// survives a reload, undoes, and unpacks again.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { savedShow, waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const shot = (page, name) => process.env.EIDOLARIUM_SHOTS && page.screenshot({ path: path.join(process.env.EIDOLARIUM_SHOTS, name + '.png') });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.EIDOLARIUM_CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'] });
  try {
    const p = await (await browser.newContext({ viewport: { width: 1340, height: 1000 } })).newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#cues'));
    p.setDefaultTimeout(20000);
    const rows = p.locator('.cue-row');
    const labels = () => p.$$eval('.cue-label', (all) => all.map((n) => n.value || n.placeholder));
    const status = (re) => p.waitForFunction((t) => new RegExp(t).test(document.querySelector('#cue-status').textContent), re, { timeout: 30000 });
    const scene = (name) => p.waitForFunction((t) => document.querySelector('#scene-name').textContent === t, name, { timeout: 30000 });
    const sheet = 'cue,name,scene,seconds,fade\n1,Open,Tidal Knot,3,0\n2,Verse A,Orbital Loom,3,0\n3,Verse B,Solar Fern,4,0\n4,End,Tidal Knot,5,0\n';
    await p.setInputFiles('#import-markers-file', { name: 'cues.csv', mimeType: 'text/csv', buffer: Buffer.from(sheet) });
    await p.waitForFunction(() => document.querySelectorAll('.cue-row').length === 4);
    const names = await p.$$eval('.cue-name small', (all) => all.map((n) => n.textContent.split(' · ')[0]));

    // Cues 2 and 3 become one cue.
    await p.click('#nested-timelines > summary');
    await p.fill('#nest-from', '2');
    await p.fill('#nest-to', '3');
    await p.fill('#nest-name', 'Verse');
    await p.click('#nest-make');
    assert.deepEqual(await labels(), ['Open', 'Verse', 'End']);
    assert.equal(await rows.nth(1).locator('input[type=number]').first().inputValue(), '7');
    assert.match(await rows.nth(1).textContent(), /Plays Verse · 2 cues · 0:07/);
    await shot(p, 'nested-list');

    // It plays inside its cue, and the running place stays the cue's.
    await rows.nth(1).locator('button[aria-label^="Run from"]').click();
    await status('Cue 2 of 3 · Verse 1 of 2');
    await scene(names[1]);
    await status('Cue 2 of 3 · Verse 2 of 2');
    await scene(names[2]);
    await status('Cue 3 of 3');
    await scene(names[3]);
    // A jump into the middle of it shows the look of that moment.
    const box = await p.locator('.ct-canvas').boundingBox();
    await p.mouse.click(box.x + 8 * 8, box.y + 30);
    await status('Verse 2 of 2');
    await scene(names[2]);
    await p.click('#sequence');

    // Open it: the page is its cue list now, and the show around it is safe.
    await rows.nth(1).getByRole('button', { name: 'Open the timeline of cue 2' }).click();
    await p.waitForSelector('#timeline-bar:not([hidden])');
    assert.deepEqual(await labels(), ['Verse A', 'Verse B']);
    await p.click('#add-cue');
    await p.locator('.cue-label').nth(2).fill('Verse C');
    await p.locator('.cue-label').nth(2).press('Enter');
    await shot(p, 'nested-open');
    let show = await savedShow(p);
    assert.equal(show.cues.length, 3, 'the show is saved whole while a timeline is open');
    assert.equal(show.timelines[0].cues.length, 3);
    const added = show.timelines[0].cues[2].seconds;
    // It runs on its own here.
    await p.click('#sequence');
    await status('Cue 1 of 3');
    await p.click('#timeline-bar button');
    assert.deepEqual(await labels(), ['Open', 'Verse', 'End']);
    assert.equal(await rows.nth(1).locator('input[type=number]').first().inputValue(), String(7 + added), 'the cue still plays it once through');

    // Played twice, and refused inside itself.
    const list = p.locator('#nested-list li');
    await list.getByRole('button', { name: 'Add to the list' }).click();
    assert.equal(await rows.count(), 4);
    assert.match(await list.textContent(), /played by 2 cues/);
    assert.equal(await list.getByRole('button', { name: 'Delete' }).isDisabled(), true);
    await rows.nth(3).getByRole('button', { name: /^Open the timeline/ }).click();
    assert.equal(await list.getByRole('button', { name: 'Add to the list' }).isDisabled(), true);
    await p.click('#timeline-bar button');

    // It is there after a reload.
    await savedShow(p);
    await p.evaluate(() => (location.hash = '#stage'));
    await p.reload();
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#cues'));
    await p.waitForFunction(() => document.querySelectorAll('.cue-row').length === 4);
    assert.match(await rows.nth(1).textContent(), /Plays Verse · 3 cues/);

    // Unpack, and undo it.
    await rows.nth(1).locator('.cue-opts-toggle').click();
    await rows.nth(1).getByRole('button', { name: 'Cue 2: unpack into the list' }).click();
    assert.deepEqual(await labels(), ['Open', 'Verse A', 'Verse B', 'Verse C', 'End', 'Verse']);
    await p.click('#cue-undo');
    assert.deepEqual(await labels(), ['Open', 'Verse', 'End', 'Verse']);
    // A cue can go back to a look of its own.
    await rows.nth(3).locator('.cue-opts-toggle').click();
    await rows.nth(3).getByLabel('Cue 4: what it plays').selectOption('');
    show = await savedShow(p);
    assert.equal(show.cues[3].nested, undefined);
    assert.equal(show.timelines.length, 1);

    // A montage of two videos: cut a piece, and each piece starts where it should.
    const video = (name) => ({ name, mimeType: 'video/webm', buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'media-rgb.webm')) });
    await p.locator('#nested-timelines').evaluate((n) => (n.open = true));
    await p.fill('#nest-name', 'Tour');
    await p.setInputFiles('#montage-files', [video('red green blue.webm'), video('again.webm')]);
    await p.waitForFunction(() => document.querySelectorAll('.cue-row').length === 5, null, { timeout: 60000 });
    await rows.nth(4).getByRole('button', { name: /^Open the timeline/ }).click();
    const seconds = Number(await rows.nth(0).locator('input[type=number]').first().inputValue());
    assert.ok(seconds > 1, 'the piece is as long as the video: ' + seconds);
    await p.fill('.ct-zoom input', '60');
    await p.locator('.ct-canvas').click({ position: { x: 60, y: 30 } });
    await p.click('#cue-hold'); // Holds the timer; the playhead stays put.
    await p.click('#timeline-cut');
    assert.equal(await rows.count(), 3);
    show = await savedShow(p);
    const tour = show.timelines.find((t) => t.name === 'Tour');
    // How far the playhead went on before the timer was held depends on the machine.
    assert.ok(tour.cues[1].from >= 1 && Math.abs(tour.cues[1].from - tour.cues[0].seconds) < 0.011, 'the second half starts at the cut: ' + tour.cues[1].from);
    assert.ok(Math.abs(tour.cues[0].seconds + tour.cues[1].seconds - seconds) < 0.011);
    assert.equal(tour.cues[2].from, undefined);
    await shot(p, 'montage');
    assert.deepEqual(errors, []);
    console.log('ok: nested timelines are made, played, opened, saved, undone and unpacked, and videos cut into a montage');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
