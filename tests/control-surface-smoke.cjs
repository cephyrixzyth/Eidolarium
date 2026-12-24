// Control surface: a page is made and edited in the studio, its widgets move
// the studio, a TouchOSC layout imports, and the phone remote plays the same
// page. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { deflateSync } = require('node:zlib');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const remotePort = 20000 + Math.floor(Math.random() * 11000); // Below the ports Linux hands out by itself.

(async () => {
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'],
  });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).surfaces.pages);
    const slider = (page, name) => page.locator('.cs-slider[aria-label="' + name + '"]');
    const drag = async (page, target, fx, fy) => {
      await target.scrollIntoViewIfNeeded();
      const b = await target.boundingBox();
      await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy);
      await page.mouse.down();
      await page.mouse.up();
    };

    // Play: a fader moves the dimmer, and the dimmer moves the fader.
    await p.click('#surface-start');
    await drag(p, slider(p, 'Dimmer'), 0.5, 0.75);
    await p.waitForFunction(() => Math.abs(Number(document.querySelector('.cs-slider[aria-label="Dimmer"]').getAttribute('aria-valuenow')) - 25) < 4);
    const state = () => p.evaluate(() => fetch('/api/state').then((r) => r.json()));
    await p.waitForFunction(() => fetch('/api/state').then((r) => r.json()).then((s) => Math.abs(s.dimmer - 0.25) < 0.04));
    await slider(p, 'Macros 1').focus();
    await p.keyboard.press('End');
    await p.waitForFunction(() => fetch('/api/state').then((r) => r.json()).then((s) => s.macros[0].value === 1));
    await p.locator('.cs-button', { hasText: 'Blackout' }).click();
    await p.waitForFunction(() => document.querySelector('.cs-button.on')?.textContent === 'Blackout');
    assert.equal((await state()).blackout, true);
    await p.locator('.cs-button', { hasText: 'Blackout' }).click();
    await p.waitForFunction(() => !document.querySelector('.cs-button.on'));

    // Edit: clear a spot, add a wheel, connect it and size it by keyboard.
    await p.click('#surface-edit');
    await p.locator('.cs-w-multi').click();
    await p.click('#surface-remove');
    await p.selectOption('#surface-type', 'wheel');
    await p.click('#surface-add');
    await p.selectOption('#surface-to-0', 'color:text');
    await p.locator('.cs-w-wheel').last().focus();
    await p.keyboard.press('Shift+ArrowRight');
    // Dragged two columns right by its middle.
    const grid = await p.locator('#surface-panel .cs-grid').boundingBox();
    const b = await p.locator('.cs-widget.cs-chosen').boundingBox();
    await p.mouse.move(b.x + 40, b.y + 40);
    await p.mouse.down();
    await p.mouse.move(b.x + 40 + (grid.width / 24) * 2, b.y + 40, { steps: 4 });
    await p.mouse.up();
    // The show saves itself a moment after each change, later on a busy computer.
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).surfaces.pages[0].widgets.at(-1).x === 2).catch(() => {});
    let pages = await saved();
    const wheel = pages[0].widgets.at(-1);
    assert.deepEqual([wheel.type, wheel.x, wheel.y, wheel.w, wheel.to[0]], ['wheel', 2, 1, 7, 'color:text']);
    if (process.env.SHOT) await p.locator('#surface-panel').screenshot({ path: process.env.SHOT + '-edit.png' });
    await p.click('#surface-edit');
    await drag(p, p.locator('.cs-wheel').first(), 0.5, 0.02);
    await p.waitForFunction(() => fetch('/api/state').then((r) => r.json()).then((s) => /^#ff[01]/.test(s.colors.text)), null, { timeout: 5000 });
    if (process.env.SHOT) await p.locator('#surface-panel').screenshot({ path: process.env.SHOT + '-play.png' });

    // A TouchOSC layout with one known and one unknown address.
    const prop = (type, key, value) => `<property type='${type}'><key>${key}</key><value>${value}</value></property>`;
    const node = (type, name, x, path) =>
      `<node ID='${name}' type='${type}'><properties>${prop('s', 'name', name)}${prop('r', 'frame', `<x>${x}</x><y>0</y><w>100</w><h>200</h>`)}</properties>` +
      `<messages><osc><enabled>1</enabled><send>1</send><path><partial><type>CONSTANT</type><value>${path}</value></partial></path></osc></messages></node>`;
    const layout = `<?xml version='1.0'?><lexml version='3'><node type='GROUP'><properties>${prop('r', 'frame', '<x>0</x><y>0</y><w>400</w><h>200</h>')}</properties><children>${node('FADER', 'speed', 0, '/eidolarium/set/playback.speed')}${node('BUTTON', 'lamp', 200, '/desk/lamp')}</children></node></lexml>`;
    await p.setInputFiles('#surface-file', { name: 'desk.tosc', mimeType: 'application/octet-stream', buffer: deflateSync(layout) });
    await p.waitForFunction(() => document.querySelectorAll('#surface-panel .cs-tabs button').length === 2);
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).surfaces.pages.length === 2);
    pages = await saved();
    assert.deepEqual(pages[1].widgets.map((w) => w.to[0]), ['set:playback.speed', '']);

    // The phone plays the same pages.
    await p.goto(url + '#settings');
    await p.locator('#settings-bridge-status .cx-status[data-tone="ok"]').waitFor();
    await p.fill('#setting-bridge-remotePort', String(remotePort));
    await p.press('#setting-bridge-remotePort', 'Tab');
    await p.fill('#setting-bridge-pin', '24680');
    await p.press('#setting-bridge-pin', 'Tab');
    await p.check('#setting-bridge-remoteEnabled');
    await p.locator('.cx-pin strong', { hasText: '24680' }).waitFor();
    const r = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    r.on('pageerror', (e) => errors.push('remote: ' + e.message));
    await r.goto('http://127.0.0.1:' + remotePort + '/');
    assert.equal(await r.evaluate(() => fetch('/api/surfaces').then((x) => x.status)), 401, 'pages need the PIN');
    await r.fill('#pin', '24680');
    await r.click('#login button');
    await r.locator('#surface-pages button').nth(1).waitFor();
    await drag(r, slider(r, 'Dimmer'), 0.5, 0.25);
    await r.waitForFunction(() => {
      const out = Number(document.getElementById('dimmer').value);
      return Math.abs(out - 0.75) < 0.05;
    });
    await r.click('#surface-full');
    if (process.env.SHOT) await r.screenshot({ path: process.env.SHOT + '-phone.png' });
    await r.locator('#surface-pages button').nth(1).click();
    await slider(r, 'speed').waitFor();
    await r.click('#surface-full');

    // Saved with the show.
    await p.goto(url + '#stage');
    await p.reload();
    await waitForStudio(p);
    assert.equal(await p.locator('#surface-panel .cs-tabs button').count(), 2);
    assert.deepEqual(errors, []);
    console.log('control surface smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
