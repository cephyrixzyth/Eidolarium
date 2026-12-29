// Chords as colour: a made-up song in a file is played, its chords and key are
// named under the audio input and in an overlay's words, and they colour the picture.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

/** C, G, Am and F, two seconds each, as a WAV file. */
function song() {
  const rate = 22050,
    chords = [[48, 60, 64, 67], [43, 59, 62, 67], [45, 60, 64, 69], [41, 57, 60, 65]],
    n = rate * 24,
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
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v = 0;
    for (const m of chords[Math.floor(t / 2) % 4]) for (let h = 1; h < 5; h++) v += (0.09 / h ** 1.3) * Math.sin(2 * Math.PI * 440 * 2 ** ((m - 69) / 12) * h * t);
    b.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return b;
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(30000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const heard = p.locator('#tones-heard');
    assert.equal(await heard.isHidden(), true);
    await p.locator('#audio-file').setInputFiles({ name: 'Four chords.wav', mimeType: 'audio/wav', buffer: song() });
    const seen = new Set();
    let text = '';
    for (let i = 0; i < 200; i++) {
      text = await heard.textContent();
      const chord = /Chord (\S+)/.exec(text)?.[1];
      if (chord) seen.add(chord);
      if (seen.size >= 3 && text.includes('Key C major (8B)') && text.includes('Mood')) break;
      await p.waitForTimeout(100);
    }
    assert.match(text, /Key C major \(8B\).*Mood/);
    assert.ok([...seen].filter((c) => ['C', 'G', 'Am', 'F'].includes(c)).length >= 3, 'chords ' + [...seen]);
    // The colours of the chord come into the picture, and change with it.
    await p.evaluate(() => (location.hash = '#settings'));
    await p.selectOption('#setting-fx-theme', 'chord');
    await p.evaluate(() => (location.hash = '#stage'));
    const colours = new Set();
    for (let i = 0; i < 90 && colours.size < 3; i++) {
      const hue = await p.evaluate(() => {
        const k = Object.assign(document.createElement('canvas'), { width: 16, height: 9 }).getContext('2d');
        k.drawImage(document.querySelector('#program'), 0, 0, 16, 9);
        const d = k.getImageData(0, 0, 16, 9).data,
          sum = [0, 0, 0];
        for (let j = 0; j < d.length; j++) if (j % 4 < 3) sum[j % 4] += d[j];
        return sum.indexOf(Math.max(...sum)) + '' + sum.indexOf(Math.min(...sum));
      });
      colours.add(hue);
      await p.waitForTimeout(100);
    }
    assert.ok(colours.size >= 2, 'colours ' + [...colours]);
    assert.deepEqual(errors, []);
    console.log('PASS: chords as colour');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
