// Music structure: the estimates are offered where the drums are, and stem
// files added to a playing track drive their levels. Start
// `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

// A mono 16-bit WAV of `seconds`, a tone where loud(t) is true.
function wav(name, seconds, loud) {
  const rate = 8000,
    n = rate * seconds,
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
  for (let i = 0; i < n; i++) data.writeInt16LE(loud(i / rate) ? Math.round(6000 * Math.sin(i * 0.35)) : 0, 44 + i * 2);
  return { name, mimeType: 'audio/wav', buffer: data };
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);

    await p.locator('#triggers-panel').scrollIntoViewIfNeeded();
    await p.click('#triggers-add');
    const source = p.locator('#triggers-panel .trigger-row select').first();
    const offered = await source.locator('option').evaluateAll((o) => o.map((x) => x.value));
    for (const s of ['drop', 'section', 'build', 'drums', 'bassline', 'voice']) assert.ok(offered.includes(s), s);
    await source.selectOption('voice');

    // A silent track with a vocals stem that sings for its second half.
    await p.setInputFiles('#audio-file', wav('song.wav', 6, () => false));
    await p.locator('#track-tools').waitFor();
    await p.setInputFiles('#stem-files', [wav('song (vocals).wav', 6, (t) => t >= 3), wav('song other.wav', 1, () => true), wav('song take 2.wav', 1, () => true)]);
    // The last file names no part, so it is left out.
    await p.waitForFunction(() => document.getElementById('stems-status').textContent === 'Following stems: vocals, everything else.');
    const meter = () => p.locator('#triggers-panel meter').first().evaluate((m) => m.value);
    const seek = (t) => p.evaluate((t) => (document.getElementById('audio-player').currentTime = t), t);
    await seek(0.5);
    await p.waitForFunction(() => document.querySelector('#triggers-panel meter').value === 0);
    await seek(3.5);
    await p.waitForFunction(() => document.querySelector('#triggers-panel meter').value > 0.9);

    // Without the stem the estimate is back: a silent track has no voice.
    await p.click('#clear-stems');
    await p.waitForTimeout(400);
    assert.ok((await meter()) < 0.05);
    assert.equal(await p.textContent('#stems-status'), '');
    assert.deepEqual(errors, []);
    console.log('music structure smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
