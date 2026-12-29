// The real sky: Orion stands in the south on a January evening in Amsterdam, the ground
// is dark, day is light, trails grow, the dome is round. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await (await browser.newContext({ timezoneId: 'UTC' })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // The browser may restart its graphics while it draws, and then the pictures that the
    // stars are stamped from are blank until it gives them back.
    await page.addInitScript(() => {
      window.lost = window.onChip = 0;
      const plain = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (...a) {
        if (!this.watched) this.addEventListener('contextlost', () => window.lost++);
        if (window.drawing && !this.watched && a[0] === '2d' && !a[1]?.willReadFrequently) window.onChip++;
        this.watched = true;
        return plain.apply(this, a);
      };
    });
    await page.goto(new URL('guide.html', base).href);
    const seen = await page.evaluate(async () => {
      const { skyLab } = await import('./sky-lab.js');
      const { newLayer } = await import('./artwork.js');
      const { DEFAULTS } = await import('./project.js');
      const [W, H] = [1280, 720],
        data = await skyLab.prepare(),
        out = { layer: (await newLayer('sky')).engine, shots: {} };
      const show = async (name, more, times) => {
        for (let tries = 1; ; tries++) {
          const before = window.lost,
            answer = draw(name, more, times);
          await new Promise((r) => setTimeout(r, 60));
          if (window.lost === before || tries === 4) return { ...answer, tries };
          await new Promise((r) => setTimeout(r, 700));
        }
      };
      const draw = (name, more, times = [0]) => {
        window.drawing = true;
        const c = Object.assign(document.createElement('canvas'), { width: W, height: H }),
          g = c.getContext('2d', { willReadFrequently: true }),
          player = skyLab.createPlayer(c, skyLab.validate({ when: 'date', moment: '2026-01-15T21:30', twinkle: 0, falling: 0, speed: 0, response: 0, ...more }), data, { offline: true });
        const from = performance.now();
        for (const t of times) player.render(t, { ...DEFAULTS, scale: 0.5, intensity: 0.65, motion: 0.4, hue: 0 }, {});
        window.drawing = false;
        const ms = (performance.now() - from) / times.length;
        const light = (x, y, w, h) => {
          const d = g.getImageData(x * W, y * H, w * W, h * H).data;
          let n = 0;
          for (let i = 0; i < d.length; i += 4) n += ((d[i] + d[i + 1] + d[i + 2]) * d[i + 3]) / 255 / 765;
          return (n / (d.length / 4)) * 100;
        };
        const s = document.createElement('canvas');
        Object.assign(s, { width: W, height: H });
        const k = s.getContext('2d');
        k.fillRect(0, 0, W, H);
        k.drawImage(c, 0, 0);
        out.shots[name] = s.toDataURL('image/png');
        const answer = { ms, all: light(0, 0, 1, 1), low: light(0, 0.93, 1, 0.07), middle: light(0.35, 0.3, 0.3, 0.4), corner: light(0, 0, 0.1, 0.1) };
        player.dispose();
        return answer;
      };
      out.south = await show('south', { toward: 175, height: 36, field: 90 });
      out.dome = await show('dome', { view: 'dome', names: 0.4 });
      out.day = await show('day', { moment: '2026-01-15T12:00', daylight: 1 });
      out.dusk = await show('dusk', { moment: '2026-01-15T17:00', daylight: 1, toward: 235, height: 25, ground: 'town' });
      out.summer = await show('summer', { moment: '2026-08-12T22:30', toward: 190, height: 30, field: 110, ground: 'trees' });
      const turns = Array.from({ length: 60 }, (_, i) => i / 20);
      out.short = await show('short', { trail: 1, speed: 0.4, toward: 0, height: 45, lines: 0, names: 0, milky: 0 }, turns.slice(0, 2));
      out.trails = await show('trails', { trail: 1, speed: 0.8, toward: 0, height: 45, lines: 0, names: 0, milky: 0, ground: 'trees' }, turns);
      const host = document.body.appendChild(document.createElement('div'));
      let kept;
      const close = skyLab.mountEditor(host, skyLab.defaults(), (s) => (kept = s));
      const place = host.querySelector('[data-param="place"]');
      place.value = 'Sydney';
      place.dispatchEvent(new Event('change'));
      out.place = [kept.lat, kept.lon];
      close();
      out.onChip = window.onChip;
      return out;
    });
    if (process.env.SHOT) for (const [name, url] of Object.entries(seen.shots)) writeFileSync(process.env.SHOT + '-' + name + '.png', Buffer.from(url.split(',')[1], 'base64'));
    delete seen.shots;
    console.log(JSON.stringify(seen));
    assert.equal(seen.layer, 'sky');
    assert.equal(seen.onChip, 0, 'pictures that are kept are drawn in plain memory');
    assert.ok(seen.south.middle > 0.5 && seen.south.low < seen.south.middle, 'stars above dark ground');
    assert.ok(seen.dome.corner < 0.01 && seen.dome.middle > 0.5, 'the dome is round');
    assert.ok(seen.day.all > 30 && seen.dusk.all > 5 && seen.dusk.all < seen.day.all, 'day is light, dusk less');
    assert.ok(seen.trails.middle > seen.short.middle * 2, 'trails grow');
    assert.deepEqual(seen.place, [-33.87, 151.21]);

    // The stars come back after the graphics chip was reset, with the same player.
    const stars = () => page.evaluate(() => window.starlight());
    await page.evaluate(async () => {
      const { skyLab } = await import('./sky-lab.js'),
        { DEFAULTS } = await import('./project.js'),
        c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 }),
        g = c.getContext('2d', { willReadFrequently: true }),
        player = skyLab.createPlayer(c, skyLab.validate({ when: 'date', moment: '2026-01-15T21:30', twinkle: 0, falling: 0, speed: 0, view: 'dome', lines: 0, names: 0, ground: 'none', milky: 0 }), await skyLab.prepare(), { offline: true });
      let t = 0;
      window.starlight = () => {
        player.render((t += 0.1), { ...DEFAULTS, scale: 0.5, intensity: 0.65, motion: 0.4, hue: 0 }, {});
        return g.getImageData(0, 0, 640, 360).data.reduce((n, v, i) => n + (i % 4 === 3 ? 0 : v), 0);
      };
    });
    const whole = await stars();
    const session = await browser.newBrowserCDPSession();
    session.send('Browser.crashGpuProcess').catch(() => {});
    await page.waitForFunction(() => window.lost > 0, null, { timeout: 10000 }).catch(() => console.log('this browser drew without a graphics process'));
    await page.waitForFunction((n) => window.starlight() > n * 0.95, whole, { timeout: 15000, polling: 200 });
    assert.deepEqual(errors, []);
    console.log('PASS: the real sky');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
