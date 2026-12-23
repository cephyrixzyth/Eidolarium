// Cues for single outputs: one projector window shows another scene or black,
// with its own fade, while the other follows the program.
// That window's output is also cast to a stand-in TV.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1340, height: 1000 } });
    await context.addInitScript(() => {
      const link = () => {
        const channel = new BroadcastChannel('fake-tv');
        return Object.assign(channel, { send: (text) => channel.postMessage(text) });
      };
      // Asked for late: a new window runs this before it has its address.
      let list;
      const receiver = () => location.pathname.endsWith('receiver.html') && { connectionList: (list ||= Promise.resolve(Object.assign(new EventTarget(), { connections: [link()] }))) };
      Object.defineProperty(navigator, 'presentation', { configurable: true, get: () => ({ receiver: receiver() || null }) });
      window.PresentationRequest = class {
        constructor([url]) {
          this.url = url;
        }
        async start() {
          const tv = window.open(this.url, '_blank', 'popup'),
            connection = link();
          connection.terminate = () => tv.close();
          return connection;
        }
      };
    });
    const p = await context.newPage();
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#cues'));
    for (let i = 0; i < 3; i++) await p.locator('#add-cue').click();
    const row = (n) => p.locator('#cue-list .cue-row').nth(n);
    // Cue 2: output 1 fades to black in 2 seconds.
    await row(1).locator('.cue-opts-toggle').click();
    await row(1).getByRole('button', { name: 'Add an output' }).click();
    await row(1).getByLabel('Cue 2 output fade time in seconds').fill('2');
    await row(1).getByLabel('Cue 2 output fade time in seconds').press('Tab');
    // Cue 3: output 1 shows another scene, at once.
    await row(2).locator('.cue-opts-toggle').click();
    await row(2).getByRole('button', { name: 'Add an output' }).click();
    const shows = row(2).getByLabel('Cue 3 output shows');
    const scene = await shows.evaluate((s) => [...s.options].filter((o) => o.value.startsWith('scene:')).at(-1).value);
    await shows.selectOption(scene);
    await row(2).getByLabel('Cue 3 output fade time in seconds').fill('0');
    await row(2).getByLabel('Cue 3 output fade time in seconds').press('Tab');
    if (process.env.EIDOLARIUM_SHOTS) await row(2).screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/output-cues.png' });

    await p.evaluate(() => (location.hash = '#mapping'));
    const popup = context.waitForEvent('page');
    await p.locator('#mapping-page').getByRole('button', { name: /^Open/ }).first().click();
    const out = await popup;
    await out.waitForSelector('#mapped-frame');
    const level = () =>
      out.evaluate(() => {
        const c = document.querySelector('#mapped-frame'),
          t = Object.assign(document.createElement('canvas'), { width: 32, height: 18 }).getContext('2d', { willReadFrequently: true });
        t.drawImage(c, 0, 0, 32, 18);
        return [...t.getImageData(0, 0, 32, 18).data].filter((_, i) => i % 4 !== 3).reduce((a, b) => a + b, 0);
      });
    const command = (c) => p.evaluate((body) => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify(body) }), c);
    const until = async (check, what) => {
      let v;
      for (let i = 0; i < 80; i++) {
        if (check((v = await level()))) return v;
        await p.waitForTimeout(100);
      }
      throw Error(what + ': ' + v);
    };
    await command({ type: 'cue', index: 0 });
    const bright = await until((v) => v > 20000, 'output 1 shows the program');
    await command({ type: 'cue', index: 1 });
    await until((v) => v > 0 && v < bright * 0.6, 'half way to black');
    await until((v) => v === 0, 'output 1 goes black');
    const program = await p.evaluate(() => {
      const t = Object.assign(document.createElement('canvas'), { width: 32, height: 18 }).getContext('2d');
      t.drawImage(document.querySelector('#program'), 0, 0, 32, 18);
      return [...t.getImageData(0, 0, 32, 18).data].filter((_, i) => i % 4 !== 3).reduce((a, b) => a + b, 0);
    });
    assert.ok(program > 20000, 'the program goes on');

    // The same output cast to a TV: a window stands in for the display, and a
    // broadcast channel for the connection that the browser makes.
    await p.locator('.lan-panel > summary').click();
    const tv = context.waitForEvent('page');
    await p.locator('[data-lan=cast]').click();
    const r = await tv;
    await r.waitForFunction(() => document.querySelector('#screen')?.dataset.signal === 'live', null, { timeout: 30000 });
    assert.ok(await r.locator('#pair-console').isHidden(), 'only the picture is on the TV');
    const remote = () =>
      r.evaluate(() => {
        const t = Object.assign(document.createElement('canvas'), { width: 32, height: 18 }).getContext('2d');
        t.drawImage(document.querySelector('canvas'), 0, 0, 32, 18);
        return [...t.getImageData(0, 0, 32, 18).data].filter((_, i) => i % 4 !== 3).reduce((a, b) => a + b, 0);
      });
    const dark = await remote();
    assert.ok(dark < 5000, 'the TV is black like the output: ' + dark);
    await command({ type: 'cue', index: 2 });
    await until((v) => v > 5000, 'output 1 shows its own scene');
    for (let i = 0; i < 80 && (await remote()) < 5000; i++) await p.waitForTimeout(100);
    assert.ok((await remote()) > 5000, 'the TV shows the scene of its output');
    const closed = r.waitForEvent('close', { timeout: 10000 });
    await p.locator('.lan-session [data-lan=end]').click();
    await closed;
    await command({ type: 'cue', index: 0 });
    await until((v) => v > 20000, 'output 1 follows the program again');
    assert.deepEqual(errors, []);
    console.log('output cues smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
