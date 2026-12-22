// Live data and scripts: a JSON address feeding overlays,
// links and scripts, what a script can do, and what it cannot.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const http = require('node:http');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio, savedShow } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const web = http.createServer((q, r) => r.writeHead(200, { 'Access-Control-Allow-Origin': '*' }).end('{"room":{"people":42}}'));
  await new Promise((ok) => web.listen(0, '127.0.0.1', ok));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1100 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);

    // A web address, with its value inside the JSON.
    await p.locator('#data-kind').selectOption('json');
    await p.locator('#data-add').click();

    const fill = async (label, value) => {
      const i = p.locator('#data-panel').getByLabel(label, { exact: true });
      await i.fill(value);
      await i.press('Tab');
    };
    await fill('Web address', 'http://127.0.0.1:' + web.address().port + '/x');
    await fill('Value inside JSON', 'room.people');
    await fill('Control at its highest at', '84');
    await p.waitForFunction(() => document.querySelector('.data-row[data-name=web] .data-value').textContent === '42');
    await p.waitForFunction(() => document.querySelector('.data-row[data-name=web] meter').value === 0.5);
    assert.equal(await p.locator('#mod-source option[value="data:web"]').count(), 1);
    // One a script sets.
    await p.locator('#data-kind').selectOption('script');
    await p.locator('#data-add').click();
    await fill('Name', 'mood');

    // An overlay for the script to use.
    await p.locator('#overlay-add').click();
    await p.locator('#overlay-list').getByLabel('Name', { exact: true }).fill('Title');

    const write = async (code) => {
      await p.locator('#script-add').click();
      const box = p.locator('.script-code');
      await box.fill(code);
      await box.press('Control+Enter');
    };
    const log = (text) => p.locator('.script-log').getByText(text).first().waitFor();
    await write(`
      log('people', data.web);
      put('mood', 0.75);
      macro(1, 0.3);
      overlay('Title', { on: true, text: '{web} here' });
      on('data', 'mood', (v) => log('mood is ' + v));
      on('scene', (name) => log('scene ' + name));
      after(0.2, () => { put('mood', 0.5); scene(show.scenes[2]); });
      cue('Nowhere');
    `);
    await log('people 42');
    await log('mood is 0.5');
    await log(/^scene ./);
    await log('There is no cue Nowhere.');
    await p.waitForFunction(() => document.querySelector('.data-row[data-name=mood] meter').value === 0.5);
    await p.locator('#script-list').getByRole('button', { name: 'Close Script 1' }).click();
    const show1 = await savedShow(p);
    assert.equal(show1.overlays[0].text, '{web} here');
    assert.equal(show1.overlays[0].on, true);
    assert.equal(show1.dataSources.length, 2);

    // No way out: not the network, not the page, not storage.
    await write(`
      const tries = {
        fetch: () => fetch('${url}api/info'),
        socket: () => new Promise((ok, no) => { const s = new WebSocket('ws://127.0.0.1:1'); s.onopen = ok; s.onerror = () => no(new Error('x')); }),
        import: () => importScripts('https://example.com/x.js'),
        page: () => { if (typeof document === 'undefined') throw new Error('x'); },
        storage: () => new Promise((ok, no) => { const r = indexedDB.open('x'); r.onsuccess = ok; r.onerror = () => no(new Error('x')); }),
      };
      const got = [];
      for (const [k, t] of Object.entries(tries)) try { await t(); got.push(k); } catch {}
      log('got out: ' + (got.join() || 'nothing'));
    `);
    await log('got out: nothing');
    await p.locator('#script-list').getByRole('button', { name: 'Close Script 2' }).click();

    // A script that never ends is stopped, and the studio goes on.
    await write('log("spin"); while (true) {}');
    await log(/busy for too long/);
    await p.locator('#script-list').getByRole('button', { name: 'Run Script 3' }).waitFor();
    await p.locator('.script-code').fill('oops(');
    await p.locator('.script-code').press('Control+Enter');
    await p.locator('.script-log .bad').first().waitFor();

    // Starts with the show here, but not on a computer where nobody ran it.
    await p.locator('.script-code').fill('log("started itself"); every(1, () => {});');
    await p.locator('.script-code').press('Control+Enter');
    await log('started itself');
    await p.locator('#script-list').getByLabel('Start with the show').check();
    await savedShow(p);
    await p.reload();
    await waitForStudio(p);
    await p.locator('.data-row.running').getByText('started itself').waitFor();
    await p.evaluate(() => localStorage.removeItem('eidolarium.trusted-scripts.v1'));
    await p.reload();
    await waitForStudio(p);
    await p.getByText(/This show has a script that would start with it/).first().waitFor();
    assert.equal(await p.locator('.data-row.running').count(), 0);
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('#scripts-panel').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/scripts.png' });
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('#data-panel').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/data.png' });
    assert.deepEqual(errors, []);
    console.log('Scripts smoke passed');
  } finally {
    await browser.close();
    web.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
