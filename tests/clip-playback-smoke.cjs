// Start the local studio first. A video layer plays its clip in step with the program
// and never falls back to the poster in between, then stops on the exact picture.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict'),
  fs = require('node:fs/promises'),
  path = require('node:path');
const origin = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
async function test() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.EIDOLARIUM_CHROME || undefined });
  // 0.8 s each of red (also the poster), green and blue.
  const fixture = await fs.readFile(path.join(__dirname, 'fixtures', 'media-rgb.webm'));
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(new URL('output.html', origin).href);
    const result = await p.evaluate(async (data) => {
      const [{ mediaLab: lab }, assets] = await Promise.all([import('./media-lab.js'), import('./media-assets.js')]);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const seen = () => {
        const d = [...ctx.getImageData(32, 32, 1, 1).data];
        return d[3] < 10 ? 'none' : ['red', 'green', 'blue'][d.indexOf(Math.max(...d.slice(0, 3)))];
      };
      const clip = await assets.storeClip(new File([Uint8Array.from(data)], 'rgb.webm', { type: 'video/webm' }));
      const player = lab.createPlayer(canvas, { ...lab.defaults(), clip, source: 'video', zoom: 1, fit: 'stretch' });
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const until = performance.now() + 15000;
      while (seen() === 'none' && performance.now() < until) {
        player.render(0);
        await frame();
      }
      // Seeking to every picture shows only some of them, so a playing clip is hardly sought.
      let seeks = 0;
      const time = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
      Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { ...time, set(v) { seeks++; time.set.call(this, v); } });
      const start = performance.now(),
        blue = {};
      for (let t = 0; t < 7.2; t = (performance.now() - start) / 1000) {
        player.render(t);
        const at = t % 2.4;
        if (at > 1.9 && at < 2.3) blue[seen()] = (blue[seen()] || 0) + 1;
        await frame();
      }
      const played = seeks;
      // Paused in the green part.
      const paused = performance.now() + 5000;
      do {
        player.render(1.2);
        await frame();
      } while (performance.now() < paused && (seen() !== 'green' || performance.now() < paused - 4500));
      const stopped = seen();
      player.dispose();
      return { blue, stopped, played };
    }, [...fixture]);
    assert.deepEqual(errors, []);
    assert.ok(result.blue.blue > 0, 'the clip plays: ' + JSON.stringify(result.blue));
    assert.equal(result.blue.red, undefined, 'the poster never comes back: ' + JSON.stringify(result.blue));
    assert.ok(result.played < 40, result.played + ' seeks in three rounds');
    assert.equal(result.stopped, 'green');
    console.log('Clip playback smoke test passed: ' + JSON.stringify(result.blue) + ', ' + result.played + ' seeks');
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exit(1);
});
