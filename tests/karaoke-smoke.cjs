// Karaoke: songs from files, the queue, the words and pictures on the overlay, key and
// speed, points for a tone on a pretend microphone, and a wish from a phone. Start
// `EIDOLARIUM_DATA=<an empty folder> python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const PORT = 4878;

const tone = (seconds, hz, rate = 48000) => {
  const n = seconds * rate,
    b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * hz * i) / rate)), 44 + i * 2);
  return b;
};
const packet = (instruction, data) => {
  const p = Buffer.alloc(24);
  p[0] = 9;
  p[1] = instruction;
  Buffer.from(data).copy(p, 4);
  return p;
};
// A red picture with a green block in the middle.
const cdg = Buffer.concat([packet(30, [0x3c, 0, 0x03, 0x30]), packet(1, [0, 0]), ...Array.from({ length: 60 }, (_, i) => packet(6, [1, 1, 6 + Math.floor(i / 10), 20 + (i % 10)]))]);
const notes = '#TITLE:One Note\n#ARTIST:The Tones\n#MP3:note.wav\n#BPM:60\n#GAP:0\n: 0 40 9 Laaa\nE\n';

(async () => {
  const ear = join(mkdtempSync(join(tmpdir(), 'karaoke-')), 'voice.wav');
  writeFileSync(ear, tone(4, 220));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + ear] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate((port) => {
      localStorage.clear();
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify({ 'guests.enabled': true, 'guests.port': port, 'guests.songs': true }));
    }, PORT);
    await p.reload();
    await waitForStudio(p);
    const panel = p.locator('#karaoke-panel'),
      shot = async (name) => process.env.SHOT && p.locator('#program').screenshot({ path: process.env.SHOT + '-' + name + '.png' });
    const middle = () =>
      p.evaluate(() => {
        const c = document.createElement('canvas');
        [c.width, c.height] = [160, 90];
        const g = c.getContext('2d');
        g.drawImage(document.getElementById('program'), 0, 0, 160, 90);
        return [[...g.getImageData(80, 45, 1, 1).data].slice(0, 3), [...g.getImageData(50, 45, 1, 1).data].slice(0, 3)];
      });

    // Songs from files.
    await panel.locator('#karaoke-files').setInputFiles([
      { name: 'Band - Block.cdg', mimeType: '', buffer: cdg },
      { name: 'Band - Block.wav', mimeType: 'audio/wav', buffer: tone(20, 330) },
      { name: 'one.txt', mimeType: 'text/plain', buffer: Buffer.from(notes) },
      { name: 'note.wav', mimeType: 'audio/wav', buffer: tone(6, 440) },
    ]);
    await panel.locator('#karaoke-status', { hasText: '2 songs in the songbook' }).waitFor();
    assert.equal(await panel.locator('#karaoke-start').isDisabled(), true);
    await panel.locator('#karaoke-overlay').click();
    const add = async (who, what) => {
      await panel.locator('#karaoke-singer').fill(who);
      await panel.locator('#karaoke-search').fill(what);
      await panel.locator('#karaoke-results button', { hasText: 'Add' }).click();
    };
    await add('Ann', 'block');
    await add('Ann', 'one note');
    await add('Ben', 'the tones');
    const order = () => panel.locator('#karaoke-queue strong').allTextContents();
    assert.deepEqual(await order(), ['Ann', 'Ben', 'Ann'], 'everyone once before anyone again');

    // A CD+G on the picture.
    await panel.locator('#karaoke-announce').click();
    await p.waitForTimeout(500);
    await shot('next');
    await panel.locator('#karaoke-start').click();
    await panel.locator('#karaoke-now', { hasText: 'Ann: Band – Block' }).waitFor();
    await p.waitForFunction(() => document.getElementById('audio-player').currentTime > 1);
    await p.waitForTimeout(600);
    await shot('cdg');
    const [block, round] = await middle();
    assert.ok(block[1] > 200 && block[0] < 60, 'the block is green: ' + block);
    assert.ok(round[0] > 200 && round[1] < 60, 'around it is red: ' + round);

    // Key and speed.
    await panel.locator('#karaoke-higher').click();
    await panel.locator('#karaoke-higher').click();
    assert.equal(await panel.locator('#karaoke-key').textContent(), '+2');
    await panel.locator('#karaoke-speed').fill('1.2');
    assert.equal(await p.evaluate(() => document.getElementById('audio-player').playbackRate), 1.2);
    await panel.locator('#karaoke-pause').click();
    await panel.locator('#karaoke-pause', { hasText: 'Go on' }).waitFor();

    // Points for singing, an octave lower than written, then the next singer is announced.
    await panel.locator('details summary').click();
    await panel.locator('#karaoke-points').check();
    await panel.locator('#karaoke-end').click();
    assert.equal(await panel.locator('#karaoke-live').isVisible(), false);
    await panel.locator('#karaoke-start').click();
    await panel.locator('#karaoke-now', { hasText: 'Ben: The Tones – One Note' }).waitFor();
    await p.waitForFunction(() => document.getElementById('audio-player').currentTime > 3);
    await shot('sing');
    await p.waitForFunction(() => document.querySelector('#karaoke-live').hidden, null, { timeout: 20000 });
    await p.waitForTimeout(500);
    await shot('done');
    const points = Number((await panel.locator('#karaoke-result').textContent()).replace(/\D/g, ''));
    // The note lasts ten seconds and the sound only six.
    assert.ok(points > 4500, 'the tone is the right note: ' + points);

    // A phone looks a song up and asks for it; it goes into the queue by itself.
    const phone = await (await browser.newContext({ viewport: { width: 400, height: 800 } })).newPage();
    phone.on('pageerror', (e) => errors.push('phone: ' + e.message));
    await phone.goto('http://127.0.0.1:' + PORT + '/');
    await phone.locator('#kinds').getByText('song', { exact: false }).click();
    await phone.waitForTimeout(6000);
    await phone.locator('#text').pressSequentially('blo');
    await phone.waitForFunction(() => document.querySelector('#songbook option')?.value === 'Band – Block');
    await phone.locator('#text').fill('Band – Block');
    await phone.locator('#name').fill('Cy');
    await phone.locator('#send button[type=submit]').click();
    await p.waitForFunction(() => [...document.querySelectorAll('#karaoke-queue strong')].some((n) => n.textContent === 'Cy'));
    assert.deepEqual(await order(), ['Cy', 'Ann'], 'a newcomer comes before a second song');
    await p.locator('#guests-panel .guest-item').first().waitFor({ state: 'detached' });

    // The queue and the songs are there after a reload.
    await p.reload();
    await waitForStudio(p);
    await panel.locator('#karaoke-status', { hasText: '2 songs' }).waitFor();
    assert.deepEqual(await order(), ['Cy', 'Ann']);
    assert.deepEqual(errors, []);
    console.log('karaoke smoke passed', points + ' points');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
