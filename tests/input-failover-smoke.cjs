// Audio failover: a silent microphone hands over to the internal pulse.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

// A silent WAV for the fake microphone (44-byte header + zeros).
function silentWav(seconds = 3, rate = 48000) {
  const data = rate * seconds * 2;
  const b = Buffer.alloc(44 + data);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + data, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(data, 40);
  return b;
}

(async () => {
  const wav = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-')), 'silence.wav');
  fs.writeFileSync(wav, silentWav());
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + wav],
  });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, permissions: ['microphone'] });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify({ 'failover.audio': 'pulse', 'failover.audioSeconds': 2 }));
    });
    await p.reload();
    await waitForStudio(p);
    await p.selectOption('#audio-source', 'mic');
    await p.waitForSelector('#audio-failover:not([hidden])', { timeout: 15000 });
    assert.equal(await p.inputValue('#audio-source'), 'pulse');
    assert.match(await p.textContent('#audio-failover'), /Microphone \/ line in went silent at .* Now on Internal pulse/);
    await p.click('#audio-failover-back');
    assert.equal(await p.inputValue('#audio-source'), 'mic');
    assert.equal(await p.isVisible('#audio-failover'), false);
    assert.deepEqual(errors, []);
    console.log('input failover ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
