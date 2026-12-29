// Splitting the playing track in the browser, and with a stand-in for Demucs.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4864/';
// Eight seconds: a low note all along, a high one in the first half only.
function song(low = 0.3, high = 0.3, seconds = 8, rate = 44100) {
  const n = seconds * rate,
    data = Buffer.alloc(44 + n * 4);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + n * 4, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(2, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 4, 28);
  data.writeUInt16LE(4, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate,
      v = Math.round(32767 * (low * Math.sin(2 * Math.PI * 70 * t) + (t < seconds / 2 ? high * Math.sin(2 * Math.PI * 660 * t) : 0)));
    data.writeInt16LE(v, 44 + i * 4);
    data.writeInt16LE(v, 46 + i * 4);
  }
  return data;
}
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    p.setDefaultTimeout(30000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    let demucs = false,
      asked = 0;
    const posts = [];
    await p.route('**/api/song-split**', (route) => {
      const at = new URL(route.request().url());
      if (route.request().method() === 'POST') {
        posts.push(at.pathname + at.search);
        return route.fulfill({ json: { ok: true, job: 7 } });
      }
      if (at.pathname.endsWith('/part')) return route.fulfill({ body: song(at.searchParams.get('part') === 'bass' ? 0.3 : 0, at.searchParams.get('part') === 'guitar' ? 0.3 : 0), contentType: 'audio/wav' });
      return route.fulfill({ json: { available: demucs, job: 7, state: ++asked > 2 ? 'done' : 'running', done: 0.4, parts: ['bass', 'guitar'], error: '' } });
    });
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    const play = (name, buffer) => p.setInputFiles('#audio-file', { name, mimeType: 'audio/wav', buffer });
    const status = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('#stems-status').textContent), re);
    await play('one.wav', song());
    await p.click('#song-split summary');
    await p.locator('#split-track').waitFor();
    assert.ok(await p.locator('#split-how option[value="4"]').evaluate((o) => o.disabled));
    await p.click('#split-track');
    await status('^Following stems: drums, bass, vocals, everything else');
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('#track-tools').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/split.png' });

    // The same song again is known, and every track is split by itself.
    await p.check('#split-every');
    await play('two.wav', song(0.2));
    await status('^$');
    await status('vocals');
    const kept = await p.evaluate(
      () =>
        new Promise((resolve) => {
          const r = indexedDB.open('eidolarium-song-split');
          r.onsuccess = () => (r.result.transaction('songs').objectStore('songs').getAll().onsuccess = (e) => resolve(e.target.result));
        }),
    );
    assert.equal(kept.length, 2);
    const voice = Object.values(kept[0].levels.voice);
    assert.ok(voice[100] > 200 && voice[300] < 20, 'the voice stops half way');

    // Demucs, with files.
    demucs = true;
    asked = 0;
    await p.uncheck('#split-every');
    await play('three.wav', song());
    await p.waitForFunction(() => !document.querySelector('#split-how option[value="6"]').disabled);
    await p.selectOption('#split-how', '6');
    await p.check('#split-keep');
    const files = [];
    p.on('download', (d) => files.push(d.suggestedFilename()));
    await p.click('#split-track');
    await status('^Following stems: bass, guitar');
    for (let i = 0; i < 30 && files.length < 2; i++) await p.waitForTimeout(100);
    assert.deepEqual(files.sort(), ['three - bass.wav', 'three - guitar.wav']);
    assert.deepEqual(posts, ['/api/song-split?model=6&name=three.wav', '/api/song-split/stop']);
    await p.click('#clear-stems');
    await status('^$');
    assert.deepEqual(errors, []);
    console.log('song split smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
