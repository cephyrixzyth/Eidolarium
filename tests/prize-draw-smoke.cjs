// A raffle: two phones join on the guest page, the wheel turns, one phone learns that
// it won; then a list of names, drawn until nobody is left.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const port = 4878;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript((port) => {
      if (!localStorage.getItem('eidolarium.settings.v1')) localStorage.setItem('eidolarium.settings.v1', JSON.stringify({ 'guests.enabled': true, 'guests.port': port }));
    }, port);
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.locator('#guests-status', { hasText: 'Guests open http' }).waitFor();
    const command = (path, body) =>
      p.evaluate(([path, body]) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify(body) }).then((r) => r.status), [path, body]);
    await command('/api/guests', { do: 'raffle-forget' });

    const panel = p.locator('#overlays-panel');
    await panel.locator('#overlay-kind').selectOption('prize');
    await panel.locator('#overlay-add').click();
    const field = (name) => panel.locator('.overlay-edit label').filter({ hasText: name }).locator('input,textarea,select').first();
    await field('Who takes part').selectOption('guests');
    await field('Turns for').fill('1');
    await field('Turns for').press('Tab');
    await field('Text on the phones').fill('Win a poster');
    await panel.getByRole('button', { name: 'Let guests join' }).click();

    const phones = [];
    for (const name of ['Ada', 'Ben']) {
      const g = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
      g.setDefaultTimeout(15000);
      g.on('pageerror', (e) => errors.push(e.message));
      await g.goto('http://127.0.0.1:' + port + '/');
      await g.locator('#raffle-text', { hasText: 'Win a poster' }).waitFor();
      await g.locator('#raffle-name').fill(name);
      await g.getByRole('button', { name: 'Take part' }).click();
      await g.locator('#raffle-note', { hasText: 'Your number is ' + (phones.length + 1) + '.' }).waitFor();
      phones.push(g);
    }
    await panel.locator('.draw-people li', { hasText: '2 · Ben' }).waitFor();
    await panel.getByRole('button', { name: 'Close the list' }).click();
    await panel.getByRole('button', { name: 'Spin Prize wheel or raffle' }).click();
    const told = panel.locator('.seq-head [role=status]');
    await told.filter({ hasText: / won\. 2 entries/ }).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Prize wheel or raffle on screen' }).getAttribute('aria-pressed'), 'true', 'a spin puts the wheel on the picture');
    const won = Number((await told.textContent())[0]);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-studio.png' });
    await phones[won - 1].locator('#raffle-note', { hasText: 'You won!' }).waitFor();
    if (process.env.SHOT) await phones[won - 1].screenshot({ path: process.env.SHOT + '-phone.png' });
    assert.match(await phones[2 - won].locator('#raffle-note').textContent(), /^You take part/);
    await command('/api/guests', { do: 'raffle-forget' });

    // A list of names, each drawn once, by commands from outside.
    await field('Who takes part').selectOption('');
    await field('Names or prizes').fill('Cleo\nDora');
    await field('Whoever wins leaves').check();
    const drawn = [];
    for (let i = 0; i < 2; i++) {
      assert.equal(await command('/api/command', { type: 'overlay', index: 0, spin: true }), 200);
      await told.filter({ hasText: new RegExp('(Cleo|Dora) won\\. ' + (1 - i) + ' entr') }).waitFor();
      drawn.push((await told.textContent()).split(' ')[0]);
    }
    assert.deepEqual(drawn.sort(), ['Cleo', 'Dora']);
    await panel.getByRole('button', { name: 'Put the winners back (2)' }).click();
    await told.filter({ hasText: '2 entries' }).waitFor();
    assert.deepEqual(errors, []);
    console.log('prize-draw-smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
