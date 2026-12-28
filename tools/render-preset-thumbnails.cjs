// Renders the preset library's pictures: sheets of 4 x 4 looks, each 480 x 270.
// Needs Playwright and Chrome or Chromium, but no running studio:
//   node tools/render-preset-thumbnails.cjs [collection ...]
// Uses the graphics card when there is one (EIDOLARIUM_GPU=off for software
// rendering) and EIDOLARIUM_WORKERS browsers side by side (default 3,
// about 1 GB of memory each at most). Each look is drawn at 960 x 540 and scaled down, so edges are smooth. The sheets are
// written as AVIF by Python's Pillow (11.3 or later).
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { execFile } = require('node:child_process');
const { existsSync } = require('node:fs');
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path');
// The page's files come straight from this folder, never over the network.
const root = path.resolve(process.env.EIDOLARIUM_ROOT || path.join(__dirname, '..'));
const origin = 'http://localhost/';
const kinds = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.wasm': 'application/wasm' };
async function serve(route) {
  const file = path.resolve(root, '.' + decodeURIComponent(new URL(route.request().url()).pathname));
  const body = file.startsWith(root + path.sep) && (await fs.readFile(file).catch(() => null));
  if (!body) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ body, contentType: kinds[path.extname(file)] || 'application/octet-stream' });
}
const dir = process.env.EIDOLARIUM_THUMBS || path.join(__dirname, '../preset-thumbs');
const python = process.env.EIDOLARIUM_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const quality = process.env.EIDOLARIUM_THUMB_QUALITY || '40';
const workers = Number(process.env.EIDOLARIUM_WORKERS || 3);
const software = process.env.EIDOLARIUM_GPU === 'off';

const encoder = `
import os,sys
from PIL import Image
src,dst,q=sys.argv[1:4]
Image.open(src).convert('RGB').save(dst+'.partial',format='AVIF',quality=int(q),speed=4,max_threads=2)
os.replace(dst+'.partial',dst)
os.remove(src)
`;
const encode = (src, dst) =>
  new Promise((ok, fail) => execFile(python, ['-c', encoder, src, dst, quality], (e) => (e ? fail(e) : ok())));

// Runs in the page: one sheet, and a small grey and colour summary of each look.
async function drawSheet({ slug, first }) {
  const { BANKS } = await import('./preset-catalog.js'),
    { bankSize, buildPresetModel } = await import('./preset-recipe.js'),
    { SHEET } = await import('./preset-picture.js');
  const { createArtworkPlayer, prepareArtwork } = await import('./artwork.js');
  const { DEFAULTS } = await import('./project.js');
  const bank = BANKS.find((b) => b.slug === slug),
    { width: w, height: h, columns, looks } = SHEET;
  const last = Math.min(bankSize(bank), first + looks);
  if (bank.engines.includes('milk')) await (await import('./milk-lab.js')).prepareFactoryDecks();
  const sheet = Object.assign(document.createElement('canvas'), { width: w * columns, height: (h * looks) / columns });
  const pen = sheet.getContext('2d', { alpha: false });
  pen.imageSmoothingQuality = 'high';
  const small = Object.assign(document.createElement('canvas'), { width: 32, height: 18 });
  const probe = small.getContext('2d', { alpha: false, willReadFrequently: true });
  probe.imageSmoothingQuality = 'high';
  const frequencies = Uint8Array.from({ length: 512 }, (_, i) =>
    Math.round(18 + 163 * Math.exp(-i / 270) * (0.56 + 0.44 * Math.cos(i * 0.047) ** 2)),
  );
  const waveform = Uint8Array.from({ length: 1024 }, (_, i) =>
    Math.round(128 + 53 * Math.sin(i * 0.047) + 15 * Math.cos(i * 0.223)),
  );
  const audio = { bass: 0.48, mid: 0.32, treble: 0.24, level: 0.43, waveform, spectrum: frequencies, sampleRate: 44100 };
  const summaries = [],
    failures = [],
    cache = new Map();
  let player, canvas;
  try {
    for (let i = first; i < last; i++) {
      const model = await buildPresetModel(bank, i);
      // Reuse compatible shader programs and distance fields within the sheet.
      // Stateful simulation layers begin each picture with a fresh player.
      model.layers.forEach((l, n) => {
        if (l.engine === 'shader' || l.engine === 'field') l.id = 'layer-sheet-' + n;
      });
      const descriptor = await prepareArtwork(model, cache);
      const t = 2.35,
        engines = model.layers.map((l) => l.engine);
      const trails = model.layers.some((l) => l.engine === 'shader' && l.settings.source.includes('"PERSISTENT": true'));
      try {
        if (player) player.update(descriptor);
      } catch (e) {
        failures.push({ i, error: e.message.slice(0, 300) });
        summaries.push(null);
        continue;
      }
      if (!player) {
        canvas = Object.assign(document.createElement('canvas'), { width: 960, height: 540 });
        try {
          player = createArtworkPlayer(canvas, descriptor);
        } catch (e) {
          failures.push({ i, error: e.message.slice(0, 300) });
          summaries.push(null);
          continue;
        }
      }
      const steps = bank.warmup ?? (engines.includes('milk') ? 14 : trails ? 48 : engines.includes('reaction') ? 7 : 3);
      for (let n = 0; n < steps; n++) player.renderAt((t * n) / (steps - 1), DEFAULTS, audio);
      const k = i - first;
      pen.drawImage(canvas, (k % columns) * w, Math.floor(k / columns) * h, w, h);
      probe.drawImage(canvas, 0, 0, 32, 18);
      const data = probe.getImageData(0, 0, 32, 18).data;
      summaries.push(Array.from(data).filter((_, j) => j % 4 !== 3));
    }
  } finally {
    player?.dispose();
  }
  const blob = await new Promise((r) => sheet.toBlob(r, 'image/png'));
  const url = await new Promise((r) => {
    const f = new FileReader();
    f.onload = () => r(f.result);
    f.readAsDataURL(blob);
  });
  return { image: url.split(',')[1], summaries, failures };
}

(async () => {
  // Leave the computer usable: the browsers started here run at this priority too.
  os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  await fs.mkdir(dir, { recursive: true });
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'eidolarium-thumbs-'));
  const launch = () =>
    chromium.launch({
      executablePath: process.env.EIDOLARIUM_CHROME || undefined,
      args: [
        ...(software
          ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
          : ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=' + (process.env.EIDOLARIUM_ANGLE || 'default')]),
        '--disable-background-timer-throttling',
      ],
    });
  const open = async (browser) => {
    const page = await browser.newPage();
    await page.route('**/*', serve);
    await page.goto(origin + 'guide.html');
    return page;
  };
  const jobs = [],
    summaries = new Map();
  const browsers = await Promise.all(Array.from({ length: workers }, launch));
  const encoding = new Set();
  let done = 0;
  try {
    const page = await open(browsers[0]);
    const { banks, looks } = await page.evaluate(async () => ({
      banks: (await import('./preset-catalog.js')).BANKS.map((b) => [b.slug, b.works?.length ?? b.size ?? 128]),
      looks: (await import('./preset-picture.js')).SHEET.looks,
    }));
    await page.close();
    const selected = process.argv.slice(2);
    for (const name of selected)
      if (!banks.some(([slug]) => slug === name)) throw new Error('There is no collection called ' + name + '.');
    for (const [slug, size] of banks) {
      if (selected.length && !selected.includes(slug)) continue;
      summaries.set(slug, Array(size));
      for (let first = 0; first < size; first += looks) {
        const sheet = first / looks;
        // EIDOLARIUM_RESUME=on carries on after a stop: finished sheets are kept.
        if (process.env.EIDOLARIUM_RESUME === 'on' && existsSync(path.join(dir, slug + '-' + sheet + '.avif'))) continue;
        jobs.push({ slug, first, sheet });
      }
    }
    const total = jobs.length;
    await Promise.all(
      browsers.map(async (browser) => {
        let page = await open(browser),
          drawn = 0;
        for (let job; (job = jobs.shift()); ) {
          // A new page now and then gives the graphics contexts back.
          if (drawn++ % 24 === 23) {
            await page.close();
            page = await open(browser);
          }
          const result = await page.evaluate(drawSheet, job);
          for (const f of result.failures) {
            console.log(JSON.stringify({ slug: job.slug, ...f }));
            process.exitCode = 1;
          }
          const name = job.slug + '-' + job.sheet;
          const png = path.join(temporary, name + '.png');
          await fs.writeFile(png, Buffer.from(result.image, 'base64'));
          result.summaries.forEach((s, k) => (summaries.get(job.slug)[job.first + k] = s));
          const task = encode(png, path.join(dir, name + '.avif')).finally(() => encoding.delete(task));
          encoding.add(task);
          if (encoding.size > workers * 2) await Promise.race(encoding);
          if (++done % 20 === 0 || done === total) console.error(done + '/' + total + ' sheets');
        }
      }),
    );
    await Promise.all(encoding);
  } finally {
    await Promise.all(browsers.map((b) => b.close()));
    await fs.rm(temporary, { recursive: true, force: true });
  }
  // Blank or repeated pictures are a fault in the recipe.
  const seen = new Map();
  for (const [slug, list] of summaries) {
    const issues = [];
    list.forEach((s, i) => {
      if (!s) return;
      const mean = s.reduce((a, v) => a + v, 0) / s.length;
      const contrast = Math.sqrt(s.reduce((a, v) => a + (v - mean) ** 2, 0) / s.length);
      const key = s.join();
      if (contrast < 1) issues.push({ i, contrast });
      if (seen.has(key)) issues.push({ i, sameAs: seen.get(key) });
      seen.set(key, slug + ' ' + i);
    });
    if (issues.length) {
      console.log(JSON.stringify({ slug, issues }));
      process.exitCode = 1;
    }
  }
  if (process.env.EIDOLARIUM_SUMMARIES)
    await fs.writeFile(process.env.EIDOLARIUM_SUMMARIES, JSON.stringify(Object.fromEntries(summaries)));
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
