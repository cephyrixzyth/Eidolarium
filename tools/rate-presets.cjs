// Measures every preset once, for sorting by feel: how bright, how colourful, how
// detailed and how fast it is, how much it answers to the music and how much it flickers. Writes
// preset-feel.js, a digit from 0 to 9 for each measure, by rank among all presets.
//   node tools/rate-presets.cjs [collection ...]
// Needs Playwright and Chrome or Chromium, but no running studio. It keeps what it
// measured in EIDOLARIUM_FEEL (default: a file in the temporary folder), so a stopped
// run goes on where it was, and only new or named collections are drawn again.
// With named collections and no measurements of the others, it measures four looks of each
// other collection and places the named ones among them by the digits those already have.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path');
const root = path.join(__dirname, '..');
const origin = 'http://localhost/';
const store = process.env.EIDOLARIUM_FEEL || path.join(os.tmpdir(), 'eidolarium-preset-feel.json');
const workers = Number(process.env.EIDOLARIUM_WORKERS || 3);
const software = process.env.EIDOLARIUM_GPU === 'off';
const PART = 16;
const kinds = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };

async function serve(route) {
  const file = path.resolve(root, '.' + decodeURIComponent(new URL(route.request().url()).pathname));
  const body = file.startsWith(root + path.sep) && (await fs.readFile(file).catch(() => null));
  if (!body) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ body, contentType: kinds[path.extname(file)] || 'application/octet-stream' });
}

// Runs in the page: [bright, colour, detail, motion, reaction, flicker] for each look of a part.
async function measure({ slug, first, part }) {
  const { BANKS } = await import('./preset-catalog.js'),
    { bankSize, buildPresetModel } = await import('./preset-recipe.js'),
    { createArtworkPlayer, prepareArtwork } = await import('./artwork.js'),
    { DEFAULTS } = await import('./project.js');
  const bank = BANKS.find((b) => b.slug === slug),
    last = Math.min(bankSize(bank), first + part);
  if (bank.engines.includes('milk')) await (await import('./milk-lab.js')).prepareFactoryDecks();
  const W = 48,
    H = 27;
  const probe = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { alpha: false, willReadFrequently: true });
  probe.imageSmoothingQuality = 'high';
  const sound = (k) => ({
    bass: 0.1 + 0.7 * k, mid: 0.1 + 0.45 * k, treble: 0.08 + 0.35 * k, level: 0.1 + 0.65 * k, sampleRate: 44100,
    spectrum: Uint8Array.from({ length: 512 }, (_, i) => Math.round((18 + 200 * Math.exp(-i / 270) * (0.56 + 0.44 * Math.cos(i * 0.047) ** 2)) * (0.15 + 0.85 * k))),
    waveform: Uint8Array.from({ length: 1024 }, (_, i) => Math.round(128 + (70 * Math.sin(i * 0.047) + 20 * Math.cos(i * 0.223)) * k)),
  });
  const soft = sound(0.35),
    loud = sound(1);
  const out = [],
    cache = new Map();
  let player,
    canvas = null;
  const see = () => {
    probe.drawImage(canvas, 0, 0, W, H);
    return probe.getImageData(0, 0, W, H).data;
  };
  const mean = (a) => {
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) sum += 0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2];
    return sum / (W * H);
  };
  const apart = (a, b) => {
    let d = 0;
    for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    return d / (W * H * 3);
  };
  try {
    for (let i = first; i < last; i++) {
      try {
        const model = await buildPresetModel(bank, i);
        model.layers.forEach((l, n) => {
          if (l.engine === 'shader' || l.engine === 'field') l.id = 'layer-feel-' + n;
        });
        const descriptor = await prepareArtwork(model, cache);
        if (player) player.update(descriptor);
        else {
          canvas = Object.assign(document.createElement('canvas'), { width: 192, height: 108 });
          player = createArtworkPlayer(canvas, descriptor);
        }
        const settles = model.layers.some((l) => ['milk', 'reaction', 'particles', 'fluid'].includes(l.engine) || (l.engine === 'shader' && l.settings.source.includes('"PERSISTENT": true')));
        const start = 2,
          steps = settles ? 12 : 1;
        for (let n = 0; n < steps; n++) player.renderAt(start - (steps - 1 - n) / 15, DEFAULTS, soft);
        // Movement: the picture now against a fifth and two fifths of a second later, in steady sound.
        const a = see();
        player.renderAt(start + 0.2, DEFAULTS, soft);
        const b = see();
        // Flicker: how far the brightness of the whole picture jumps between frames.
        let c = b,
          flicker = 0;
        for (let n = 1; n <= 3; n++) {
          player.renderAt(start + 0.2 + n / 15, DEFAULTS, soft);
          const next = see();
          flicker = Math.max(flicker, Math.abs(mean(next) - mean(c)));
          c = next;
        }
        // The answer to the music: a loud moment against what steady sound would have moved in that time.
        player.renderAt(start + 0.44, DEFAULTS, loud);
        const d = see();
        flicker += Math.abs(mean(d) - mean(c)) / 2;
        const motion = (apart(a, b) + apart(b, c)) / 2;
        let light = 0,
          colour = 0,
          detail = 0;
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            const p = (y * W + x) * 4,
              l = 0.2126 * b[p] + 0.7152 * b[p + 1] + 0.0722 * b[p + 2];
            light += l;
            colour += Math.max(b[p], b[p + 1], b[p + 2]) - Math.min(b[p], b[p + 1], b[p + 2]);
            if (x) detail += Math.abs(l - (0.2126 * b[p - 4] + 0.7152 * b[p - 3] + 0.0722 * b[p - 2]));
          }
        const n = W * H;
        out.push([light / n, colour / n, detail / n, motion, Math.max(0, apart(c, d) - motion * 0.2), flicker].map((v) => Math.round(v * 100) / 100));
      } catch (e) {
        out.push(null);
        console.error(slug + ' ' + i + ': ' + e.message.slice(0, 200));
        player?.dispose();
        player = null;
      }
    }
  } finally {
    player?.dispose();
  }
  return out;
}

async function write(rows) {
  const lines = rows.map(([slug, digits]) => '  ' + JSON.stringify(slug) + ': ' + JSON.stringify(digits).replaceAll('"', "'") + ',');
  await fs.writeFile(
    path.join(root, 'preset-feel.js'),
    '// Written by tools/rate-presets.cjs. Six digits for each preset, 0 to 9 by rank:\n// brightness, colour, detail, movement, answer to the music, flicker.\nexport const FEEL = {\n' + lines.join('\n').replace(/^ {2}"([^"]+)"/gm, "  '$1'") + '\n};\n',
  );
  console.error('Wrote preset-feel.js.');
}

(async () => {
  const known = JSON.parse(await fs.readFile(store, 'utf8').catch(() => '{}'));
  const launch = () =>
    chromium.launch({
      executablePath: process.env.EIDOLARIUM_CHROME || undefined,
      args: software ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=' + (process.env.EIDOLARIUM_ANGLE || 'default')],
    });
  const browsers = await Promise.all(Array.from({ length: workers }, launch));
  const open = async (browser) => {
    const page = await browser.newPage();
    page.on('console', (m) => m.type() === 'error' && console.error(m.text().slice(0, 300)));
    await page.route('**/*', serve);
    await page.goto(origin + 'guide.html');
    return page;
  };
  try {
    const page = await open(browsers[0]);
    const banks = await page.evaluate(async () => {
      const { bankSize } = await import('./preset-recipe.js');
      return (await import('./preset-catalog.js')).BANKS.map((b) => [b.slug, bankSize(b)]);
    });
    await page.close();
    const named = process.argv.slice(2);
    for (const name of named) if (!banks.some(([slug]) => slug === name)) throw new Error('There is no collection called ' + name + '.');
    const jobs = [];
    for (const [slug, size] of banks) {
      if (named.length && !named.includes(slug)) continue;
      if (named.length || known[slug]?.length !== size) known[slug] = Array(size).fill(0);
      for (let first = 0; first < size; first += PART) if (known[slug].slice(first, first + PART).includes(0)) jobs.push({ slug, first, part: PART });
    }
    const place = named.length > 0 && banks.some(([slug, size]) => !named.includes(slug) && known[slug]?.length !== size),
      near = [];
    if (place) banks.filter(([slug]) => !named.includes(slug)).forEach(([slug, size], n) => jobs.push({ slug, first: (n * 28) % (size - 3), part: 4, near }));
    const total = jobs.length;
    let done = 0;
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
          const { near: samples, ...ask } = job;
          (await page.evaluate(measure, ask)).forEach((v, k) => (samples ? samples.push({ slug: job.slug, i: job.first + k, v }) : (known[job.slug][job.first + k] = v)));
          if (++done % 10 === 0 || done === total) {
            await fs.writeFile(store, JSON.stringify(known));
            console.error(done + '/' + total + ' parts');
          }
        }
      }),
    );
    if (place) {
      const { FEEL } = await import('../preset-feel.js');
      for (const slug of named)
        FEEL[slug] = known[slug]
          .map((v) =>
            [0, 1, 2, 3, 4, 5]
              .map((k) => {
                if (!v) return 5;
                // The middle digit of the fifteen looks that measured nearest.
                const close = near
                  .filter((p) => p.v)
                  .sort((p, q) => Math.abs(p.v[k] - v[k]) - Math.abs(q.v[k] - v[k]))
                  .slice(0, 15)
                  .map((p) => +FEEL[p.slug][p.i * 6 + k])
                  .sort((p, q) => p - q);
                return close[7];
              })
              .join(''),
          )
          .join('');
      await write(banks.map(([slug]) => [slug, FEEL[slug]]));
      return;
    }
    // Ranks, not raw values: each digit then holds a tenth of the presets.
    const all = banks.flatMap(([slug]) => known[slug].map((v, i) => ({ slug, i, v })));
    const digits = new Map(banks.map(([slug, size]) => [slug, Array.from({ length: size }, () => '')]));
    for (let k = 0; k < 6; k++) {
      const sorted = all.filter((p) => p.v).sort((a, b) => a.v[k] - b.v[k]);
      sorted.forEach((p, at) => (p.digit = Math.min(9, Math.floor((at * 10) / sorted.length))));
      for (const p of all) digits.get(p.slug)[p.i] += p.v ? p.digit : 5;
    }
    await write(banks.map(([slug]) => [slug, digits.get(slug).join('')]));
  } finally {
    await Promise.all(browsers.map((b) => b.close()));
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
