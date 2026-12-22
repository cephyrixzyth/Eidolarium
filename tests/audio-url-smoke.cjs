// Internet radio / stream address as the audio input.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

// Ten seconds of a loud 110 Hz square wave, 16-bit mono WAV.
function wav(seconds = 10, rate = 22050) {
  const n = seconds * rate,
    data = Buffer.alloc(44 + n * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + n * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.floor((i * 110) / rate) % 2 ? 20000 : -20000, 44 + i * 2);
  return data;
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    p.on('pageerror', (e) => errors.push(e.message));
    const body = wav();
    await p.route('https://radio.example/stream.wav', (route) =>
      route.fulfill({ status: 200, body, headers: { 'Content-Type': 'audio/wav', 'Access-Control-Allow-Origin': '*' } }),
    );
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.selectOption('#audio-source', 'url');
    await p.locator('#audio-url-input').waitFor();
    await p.fill('#audio-url', 'ftp://nope');
    await p.fill('#audio-url', 'https://radio.example/stream.wav');
    await p.click('#audio-url-listen');
    await p.waitForFunction(() => document.getElementById('audio-player').src.includes('radio.example') && !document.getElementById('audio-player').paused);
    assert.equal(await p.inputValue('#audio-source'), 'url');
    // The input meter moves with the stream.
    await p.waitForFunction(() => {
      const c = document.getElementById('meter');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let lit = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 200) lit++;
      return lit > 20;
    }, null, { timeout: 10000 });
    assert.equal(await p.evaluate(() => localStorage.getItem('eidolarium.audio-url.v1')), 'https://radio.example/stream.wav');
    await p.selectOption('#audio-source', 'pulse');
    assert.equal(await p.locator('#audio-url-input').isHidden(), true);
    assert.deepEqual(errors, []);
    console.log('Audio URL smoke test passed: a stream address drives the audio input.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
