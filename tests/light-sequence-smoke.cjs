// Light sequences: a file is loaded, played by its button and by a cue's message, goes out
// as Art-Net where it was asked to, follows the blackout, and is still there after a reload.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true }),
    got = [];
  socket.on('message', (m) => m.toString('latin1', 0, 7) === 'Art-Net' && m.readUInt16LE(8) === 0x5000 && got.push([m.readUInt16LE(14), ...m.subarray(18)]));
  await new Promise((done) => socket.bind(6454, '127.0.0.1', done));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const until = async (what, test) => {
    for (const end = Date.now() + 15000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (test()) return;
    assert.fail(what + ': ' + JSON.stringify(got.slice(-3).map((g) => g.slice(0, 12))));
  };
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => {
      const KEY = 'eidolarium.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) || '{}'), 'dmx.enabled': true, 'dmx.protocol': 'artnet', 'dmx.host': '127.0.0.1' }));
    });
    await p.reload();
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#settings'));
    const box = p.locator('#light-sequences');
    await box.locator('summary').click();
    await p.setInputFiles('#light-sequence-file', { name: 'wrong.fseq', mimeType: '', buffer: Buffer.alloc(80) });
    await p.waitForFunction(() => /wrong\.fseq: .*not a light sequence/.test(document.querySelector('#notice').textContent));
    await p.setInputFiles('#light-sequence-file', path.join(__dirname, 'fixtures/light-sequence.fseq'));
    const set = async (key, v) => {
      await box.locator('#light-sequence-' + key).fill(String(v));
      await box.locator('#light-sequence-' + key).press('Tab');
    };
    await set('universe', 7);
    await set('size', 510);
    await box.locator('#light-sequence-repeat').check();
    await box.getByRole('button', { name: 'Play light-sequence' }).click();
    // The two places in the file: channels 1 to 6, and 601 to 606 in the next universe.
    await until('first run', () => got.some((g) => g[0] === 7 && g[1] > 0 && g[1] % 5 === 0 && g[6] === g[1] && g[7] === 0));
    await until('second run', () => got.some((g) => g[0] === 8 && g[91] >= 216 && g[96] === g[91] && g[90] === 0));
    assert.match(await box.locator('#light-sequence-where').textContent(), /12 channels, 40 pictures a second, on universe 7 to 8\. Made for Bells\.mp3\./);
    await p.waitForFunction(() => /0:0\d of 0:01/.test(document.querySelector('.light-sequence-time').textContent));
    assert.ok(await box.locator('#light-sequence-view').isVisible());
    if (process.env.SHOT) await box.screenshot({ path: process.env.SHOT + '-light-sequence.png' });
    // Blackout takes it down; without blackout it comes back.
    await p.evaluate(() => (location.hash = '#stage'));
    await p.click('#blackout');
    got.length = 0;
    await until('blackout', () => got.length > 6 && got.slice(-4).every((g) => g.slice(1).every((v) => !v)));
    await p.click('#blackout');
    got.length = 0;
    await until('back', () => got.some((g) => g[0] === 8 && g[91] > 200));
    await p.evaluate(() => (location.hash = '#settings'));
    await box.getByRole('button', { name: 'Stop light-sequence' }).click();
    got.length = 0;
    await p.waitForTimeout(600);
    assert.ok(got.length <= 4 && got.slice(-1).every((g) => g.slice(1).every((v) => !v)), 'stopped and dark');

    // Kept over a reload, and started by a cue's message.
    await p.evaluate(() => (location.hash = '#stage'));
    await p.reload();
    await waitForStudio(p);
    got.length = 0;
    await p.evaluate(() => (location.hash = '#cues'));
    const row = p.locator('.cue-row').first();
    await row.locator('.cue-opts-toggle').click();
    const send = row.locator('.cue-send input').first();
    await send.fill('sequence light-sequence');
    await send.press('Tab');
    await row.locator('.cue-send button').first().click();
    await until('started by a cue', () => got.some((g) => g[0] === 7 && g[1] > 0));
    await send.fill('sequence nothing');
    await send.press('Tab');
    await row.locator('.cue-send button').first().click();
    await p.waitForFunction(() => /no light sequence called nothing/.test(document.querySelector('#notice').textContent));
    assert.deepEqual(errors, []);
    console.log('light-sequence smoke passed');
  } finally {
    await browser.close();
    socket.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
