// Times presets and clip effects on this computer's graphics card: how long the
// first picture takes (compiling) and how long each picture takes after that.
// Start `python3 launch.py --no-browser` first, then for example
//   node tools/measure-presets.cjs hyperspace deep-zooms effects:melt,brush
// With no names it measures the seven Trips collections and the Trip effects.
// Every collection gets a browser with an empty profile, because a stored shader
// hides slow compiling. EIDOLARIUM_GPU=0 draws in software (no Chrome needed),
// EIDOLARIUM_SHEET=folder also saves one picture of every form, and
// EIDOLARIUM_SIZE=3840x2160 changes the size (default 1920x1080).
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const software = process.env.EIDOLARIUM_GPU === '0';
const sheets = process.env.EIDOLARIUM_SHEET;
const size = (process.env.EIDOLARIUM_SIZE || '1920x1080').split('x').map(Number);
const frames = Number(process.env.EIDOLARIUM_FRAMES) || (software ? 3 : 90);
const named = process.argv.slice(2);
const jobs = named.length
  ? named
  : ['endless-scrolls', 'deep-zooms', 'liquid-light', 'melting-posters', 'inner-geometry', 'hyperspace', 'living-canvas', 'effects:breathe,flow,melt,bloomfold,brush,colourcycle,journey'];

// Runs in the page. Reading one pixel back waits until the card has finished; it
// goes through a second canvas so the drawing canvas stays on the card.
async function measure({ job, size, frames, sheet }) {
  const [W, H] = size;
  const tiny = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const finish = (canvas) => {
    tiny.drawImage(canvas, 0, 0, 1, 1);
    tiny.getImageData(0, 0, 1, 1);
  };
  const rows = [];
  // Five batches; the middle one is reported, so one hiccup does not count.
  const time = (draw, canvas) => {
    const batches = [];
    let n = 0;
    for (let b = 0; b < 5; b++) {
      const start = performance.now();
      for (let i = 0; i < frames / 5; i++) draw(2 + n++ / 60);
      finish(canvas);
      batches.push((performance.now() - start) / Math.ceil(frames / 5));
    }
    return batches.sort((a, b) => a - b)[2];
  };
  // Always the moment 2 s, so pictures from two computers can be compared.
  const picture = (canvas, draw) => {
    if (!sheet) return null;
    canvas.getContext('2d').clearRect(0, 0, W, H);
    draw(2);
    const small = document.createElement('canvas');
    small.width = 960;
    small.height = 540;
    small.getContext('2d').drawImage(canvas, 0, 0, 960, 540);
    return small.toDataURL('image/jpeg', 0.9);
  };
  const { rendererName } = await import('/perf-hud.js');
  if (job.startsWith('effects:')) {
    const { createClipFx } = await import('/clip-fx.js');
    const source = new OffscreenCanvas(W, H);
    const s = source.getContext('2d');
    for (let i = 0; i < 60; i++) {
      s.fillStyle = `hsl(${i * 47} 80% 55%)`;
      s.beginPath();
      s.arc((i * 379) % W, (i * 211) % H, 60 + (i % 7) * 25, 0, 7);
      s.fill();
    }
    const stage = document.createElement('canvas');
    stage.width = W;
    stage.height = H;
    const g = stage.getContext('2d');
    const effects = createClipFx();
    for (const type of job.slice(8).split(',')) {
      const draw = (t) => {
        const made = effects.picture({ key: type, source, w: W, h: H, W, H, rect: [0, 0, W, H], fx: [{ type }], t });
        g.drawImage(effects.show(made), 0, 0);
        effects.drop(made);
      };
      const start = performance.now();
      draw(1);
      finish(stage);
      const first = performance.now() - start;
      rows.push({ name: type, first, each: time(draw, stage), picture: picture(stage, draw) });
    }
    return { rows, renderer: rendererName() };
  }
  const { BANKS } = await import('/preset-catalog.js');
  const { buildPresetModel } = await import('/preset-recipe.js');
  const { prepareArtwork, createArtworkPlayer } = await import('/artwork.js');
  const { DEFAULTS } = await import('/project.js');
  const bank = BANKS.find((b) => b.slug === job);
  if (!bank) throw new Error('No collection is called ' + job);
  const audio = { bass: 0.5, mid: 0.4, treble: 0.3, level: 0.5 };
  // Every form with the first and the third motion, whose values differ.
  for (const index of [0, 8, 16, 24, 64, 72, 80, 88]) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const model = await buildPresetModel(bank, index);
    const ready = await prepareArtwork(model, new Map());
    const start = performance.now();
    const player = createArtworkPlayer(canvas, ready);
    const draw = (t) => player.renderAt(t, DEFAULTS, audio);
    draw(1);
    finish(canvas);
    const first = performance.now() - start;
    rows.push({ name: bank.forms[(index / 8) % 4], first, each: time(draw, canvas), picture: index < 32 ? picture(canvas, draw) : null });
    player.dispose();
  }
  return { rows, renderer: rendererName() };
}

(async () => {
  if (sheets) fs.mkdirSync(sheets, { recursive: true });
  for (const job of jobs) {
    const browser = await chromium.launch(
      software
        ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }
        : {
            channel: 'chrome',
            args: ['--headless=new', '--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
          },
    );
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(0);
      page.on('pageerror', (e) => console.log('  page error: ' + e.message));
      page.on('console', (m) => m.type() === 'error' && console.log('  console: ' + m.text()));
      await page.goto(new URL('guide.html', base).href);
      const { rows, renderer } = await page.evaluate(measure, { job, size, frames, sheet: !!sheets });
      console.log(`${job} at ${size.join(' x ')} on ${renderer}`);
      for (const r of rows) {
        console.log(`  ${r.name.padEnd(20)} first picture ${r.first.toFixed(0).padStart(6)} ms, then ${r.each.toFixed(2).padStart(7)} ms each`);
        if (r.picture)
          fs.writeFileSync(
            path.join(sheets, `${job.split(':')[0]}-${r.name.toLowerCase().replace(/\W+/g, '-')}.jpg`),
            Buffer.from(r.picture.split(',')[1], 'base64'),
          );
      }
    } catch (e) {
      console.log(`${job} failed: ${e.message}`);
      process.exitCode = 1;
    } finally {
      await browser.close();
    }
  }
})();
