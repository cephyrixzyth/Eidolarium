// One preset of every collection draws a picture, and gives its graphics back.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
// EIDOLARIUM_PER_BANK draws more of each; EIDOLARIUM_GPU=1 uses the real graphics card.
const per = Number(process.env.EIDOLARIUM_PER_BANK) || 1;
const real = process.env.EIDOLARIUM_GPU === '1';

(async () => {
  const browser = await chromium.launch(real ? { headless: false, channel: 'chrome' } : { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    await page.goto(url + 'manual.html');
    const { results, left, renderer } = await page.evaluate(async (per) => {
      const made = [];
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        const ctx = original.call(this, type, ...rest);
        if (ctx && /webgl/.test(type) && !made.includes(ctx)) made.push(ctx);
        return ctx;
      };
      const { BANKS, PRESETS, loadPresetScene } = await import('/preset-catalog.js');
      const { makeDeck } = await import('/deck.js');
      const { rendererName } = await import('/perf-hud.js');
      const audio = {
        bass: 0.6, mid: 0.5, treble: 0.4, level: 0.6, hit: 0.5, beat: 0.5,
        waveform: Float32Array.from({ length: 512 }, (_, i) => Math.sin(i / 9) * 0.5),
        spectrum: new Float32Array(512).fill(0.4),
      };
      const results = [];
      for (const bank of BANKS) {
        const all = PRESETS.filter((p) => p.bank === bank.slug);
        for (let i = 0; i < Math.min(per, all.length); i++) {
          const preset = all[Math.floor((i * all.length) / per)];
          const result = { name: bank.slug + ' / ' + preset.name, spread: 0, error: '' };
          results.push(result);
          let deck;
          try {
            deck = makeDeck(await loadPresetScene(preset.id), [320, 180], { intensity: 0.65, scale: 0.5, motion: 0.4, hue: 0 });
            for (let f = 0; f < 8; f++) {
              deck.render(f * 0.4, audio);
              await new Promise((done) => setTimeout(done, 20));
            }
            const small = document.createElement('canvas');
            small.width = 64;
            small.height = 36;
            const x = small.getContext('2d');
            x.drawImage(deck.canvas, 0, 0, 64, 36);
            const d = x.getImageData(0, 0, 64, 36).data;
            let sum = 0,
              squares = 0;
            for (let p = 0; p < d.length; p += 4) {
              const v = (d[p] + d[p + 1] + d[p + 2]) / 3;
              sum += v;
              squares += v * v;
            }
            const n = d.length / 4;
            result.spread = Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2));
          } catch (e) {
            result.error = e.message;
          }
          deck?.dispose();
        }
      }
      return { results, left: made.filter((c) => !c.isContextLost()).length, renderer: rendererName() };
    }, per);
    const bad = results.filter((r) => r.error || r.spread < 2);
    assert.deepEqual(bad, [], 'collections that draw nothing');
    assert.equal(left, 0, 'graphics contexts left behind');
    console.log('collections smoke passed: ' + results.length + ' presets on ' + renderer);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
