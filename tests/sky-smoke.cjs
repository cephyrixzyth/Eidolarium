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
    await page.goto(new URL('guide.html', base).href);
    const seen = await page.evaluate(async () => {
      const { skyLab } = await import('./sky-lab.js');
      const { newLayer } = await import('./artwork.js');
      const { DEFAULTS } = await import('./project.js');
      const [W, H] = [1280, 720],
        data = await skyLab.prepare(),
        out = { layer: (await newLayer('sky')).engine, shots: {} };
      const show = (name, more, times = [0]) => {
        const c = Object.assign(document.createElement('canvas'), { width: W, height: H }),
          g = c.getContext('2d', { willReadFrequently: true }),
          player = skyLab.createPlayer(c, skyLab.validate({ when: 'date', moment: '2026-01-15T21:30', twinkle: 0, falling: 0, speed: 0, response: 0, ...more }), data, { offline: true });
        const from = performance.now();
        for (const t of times) player.render(t, { ...DEFAULTS, scale: 0.5, intensity: 0.65, motion: 0.4, hue: 0 }, {});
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
      out.south = show('south', { toward: 175, height: 36, field: 90 });
      out.dome = show('dome', { view: 'dome', names: 0.4 });
      out.day = show('day', { moment: '2026-01-15T12:00', daylight: 1 });
      out.dusk = show('dusk', { moment: '2026-01-15T17:00', daylight: 1, toward: 235, height: 25, ground: 'town' });
      out.summer = show('summer', { moment: '2026-08-12T22:30', toward: 190, height: 30, field: 110, ground: 'trees' });
      const turns = Array.from({ length: 60 }, (_, i) => i / 20);
      out.short = show('short', { trail: 1, speed: 0.4, toward: 0, height: 45, lines: 0, names: 0, milky: 0 }, turns.slice(0, 2));
      out.trails = show('trails', { trail: 1, speed: 0.8, toward: 0, height: 45, lines: 0, names: 0, milky: 0, ground: 'trees' }, turns);
      const host = document.body.appendChild(document.createElement('div'));
      let kept;
      const close = skyLab.mountEditor(host, skyLab.defaults(), (s) => (kept = s));
      const place = host.querySelector('[data-param="place"]');
      place.value = 'Sydney';
      place.dispatchEvent(new Event('change'));
      out.place = [kept.lat, kept.lon];
      close();
      return out;
    });
    if (process.env.SHOT) for (const [name, url] of Object.entries(seen.shots)) writeFileSync(process.env.SHOT + '-' + name + '.png', Buffer.from(url.split(',')[1], 'base64'));
    delete seen.shots;
    console.log(JSON.stringify(seen));
    assert.equal(seen.layer, 'sky');
    assert.ok(seen.south.middle > 0.5 && seen.south.low < seen.south.middle, 'stars above dark ground');
    assert.ok(seen.dome.corner < 0.01 && seen.dome.middle > 0.5, 'the dome is round');
    assert.ok(seen.day.all > 30 && seen.dusk.all > 5 && seen.dusk.all < seen.day.all, 'day is light, dusk less');
    assert.ok(seen.trails.middle > seen.short.middle * 2, 'trails grow');
    assert.deepEqual(seen.place, [-33.87, 151.21]);
    assert.deepEqual(errors, []);
    console.log('PASS: the real sky');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
