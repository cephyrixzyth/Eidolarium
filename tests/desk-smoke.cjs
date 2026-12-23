// Desk control: a lighting desk over sACN and Art-Net moves controls, takes
// cues and is merged with the studio's lights; the control recorder.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const net = require('node:net');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

function sacn(universe, levels) {
  const b = Buffer.alloc(126 + levels.length);
  b.writeUInt16BE(0x10, 0);
  b.write('ASC-E1.17', 4);
  b.writeUInt16BE(0x7000 | (b.length - 16), 16);
  b.writeUInt32BE(4, 18);
  b.fill(7, 22, 38);
  b.writeUInt16BE(0x7000 | (b.length - 38), 38);
  b.writeUInt32BE(2, 40);
  b.write('Test desk', 44);
  b[108] = 100;
  b.writeUInt16BE(universe, 113);
  b.writeUInt16BE(0x7000 | (b.length - 115), 115);
  b[117] = 2;
  b[118] = 0xa1;
  b.writeUInt16BE(1, 121);
  b.writeUInt16BE(levels.length + 1, 123);
  b.set(levels, 126);
  return b;
}

/** Asks for the pictures of all cues, as a desk with MSEX 1.0 does. */
function deskThumbnails(port) {
  const message = (layer, body) => {
    const b = Buffer.concat([Buffer.from('CITP\x01\0\x01\0', 'latin1'), Buffer.alloc(4), Buffer.from([1, 0, 0, 0]), Buffer.from(layer), body]);
    b.writeUInt32LE(b.length, 8);
    return b;
  };
  return new Promise((resolve, reject) => {
    const s = net.connect(port, '127.0.0.1'),
      out = [];
    let data = Buffer.alloc(0);
    setTimeout(() => (s.destroy(), reject(Error('No pictures came for the desk.'))), 15000).unref();
    s.on('error', reject);
    s.write(message('PINF', Buffer.from('PNamTest console\0')));
    s.write(message('MSEX', Buffer.from('\x01\0GETh' + 'RGB8' + '\x40\0\x40\0\x01' + '\x01\x01\0', 'latin1')));
    s.on('data', (d) => {
      data = Buffer.concat([data, d]);
      while (data.length >= 20 && data.length >= data.readUInt32LE(8)) {
        const m = data.subarray(0, data.readUInt32LE(8));
        data = data.subarray(m.length);
        if (m.toString('latin1', 22, 26) === 'EThn') out.push({ n: m[28], w: m.readUInt16LE(33), h: m.readUInt16LE(35), data: m.subarray(39) });
        // The desk stays connected for the status line.
        if (out.length === 2) resolve(out);
      }
    });
    deskThumbnails.end = () => s.destroy();
  });
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const socket = dgram.createSocket('udp4');
  let levels = [200, 128, 0],
    sending = true;
  const timer = setInterval(() => sending && socket.send(sacn(5, levels), 5568, '127.0.0.1'), 50);
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const state = () => p.evaluate(async () => (await (await fetch('/api/state')).json()));
    const until = async (check, what) => {
      for (let i = 0; i < 60; i++) {
        const s = await state();
        if (check(s)) return s;
        await p.waitForTimeout(150);
      }
      throw Error('Never happened: ' + what + '. ' + JSON.stringify(await p.evaluate(async () => [(await (await fetch('/api/info')).json()).desk, document.querySelector('#desk-rows')?.textContent])));
    };
    await p.evaluate(() => (location.hash = '#cues'));
    for (let i = 0; i < 2; i++) await p.locator('#add-cue').click();
    await p.evaluate(() => (location.hash = '#settings'));
    await p.locator('#setting-desk-protocol').selectOption('sacn');
    const box = p.locator('#settings-desk-control');
    await box.locator('#desk-universe').fill('5');
    await box.locator('#desk-universe').press('Tab');
    await box.locator('#desk-add').click();
    const row = box.locator('#desk-rows .cx-fixture');
    await row.locator('label').filter({ hasText: 'Moves' }).locator('select').selectOption('look.dimmer');
    await until((s) => Math.abs(s.dimmer - 200 / 255) < 0.01, 'the dimmer follows channel 1');
    // Learn takes the fader that moves.
    await row.getByRole('button', { name: 'Learn' }).click();
    levels = [200, 128, 90];
    await p.waitForFunction(() => document.querySelectorAll('#desk-rows input[type=number]')[1]?.value === '3');
    levels = [200, 128, 51];
    await until((s) => Math.abs(s.dimmer - 0.2) < 0.01, 'the dimmer follows the learned channel');
    // A cue by number.
    await box.locator('#desk-add').click();
    const second = box.locator('#desk-rows .cx-fixture').nth(1);
    await second.locator('label').filter({ hasText: 'Moves' }).locator('select').selectOption('cue');
    await second.locator('label').filter({ hasText: 'Channel' }).locator('input').first().fill('4');
    await second.locator('label').filter({ hasText: 'Channel' }).locator('input').first().press('Tab');
    levels = [200, 128, 51, 0];
    await p.waitForTimeout(400);
    levels = [200, 128, 51, 2];
    await until((s) => s.cueIndex === 1, 'channel 4 takes cue 2');
    await p.waitForFunction(() => /universe 5 from Test desk at \d/.test(document.querySelector('#desk-status').textContent));
    await box.locator('#desk-monitor summary').click();
    if (process.env.EIDOLARIUM_SHOTS) await box.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/desk.png' });

    // The desk sees the cues with pictures over CITP.
    await p.locator('#setting-desk-citp').check();
    let port = 0;
    for (let i = 0; i < 50 && !port; i++) {
      port = await p.evaluate(async () => (await (await fetch('/api/info')).json()).desk.citp.port);
      await p.waitForTimeout(100);
    }
    const thumbs = await deskThumbnails(port);
    assert.equal(thumbs.length, 2);
    for (const t of thumbs) assert.ok(t.data.length > 1000 && t.data.length === t.w * t.h * 3 && new Set(t.data).size > 20, t.w + 'x' + t.h);
    await p.waitForFunction(() => /are shown on Test console/.test(document.querySelector('#desk-status').textContent));

    // The recorder: a fader move, played back after the desk has gone.
    await p.evaluate(() => (location.hash = '#stage'));
    await p.locator('#moves-record').click();
    levels = [200, 128, 255, 2];
    await until((s) => s.dimmer > 0.99, 'the fader goes up');
    await p.locator('#moves-record').click();
    sending = false;
    await p.evaluate(() => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify({ type: 'set', target: 'look.dimmer', value: 0.5 }) }));
    await until((s) => Math.abs(s.dimmer - 0.5) < 0.01, 'the dimmer is moved away');
    await p.locator('#moves-list select').selectOption('0');
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('#moves-panel').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/moves.png' });
    await p.evaluate(() => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify({ type: 'cue', index: 0 }) }));
    await until((s) => s.cueIndex === 0 && s.dimmer > 0.99, 'cue 1 plays the take');
    assert.deepEqual(errors, []);
    console.log('desk smoke passed');
  } finally {
    clearInterval(timer);
    deskThumbnails.end?.();
    socket.close();
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
