// Three windows of different shapes show their marks, a photo of them (one is
// turned) is opened, and each then shows the part of the picture behind it.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

// Where they stand in a photo 1600 wide and 900 high: middle, size in the photo, turn in degrees.
const SCREENS = [
  { size: [480, 270], x: 330, y: 260, k: 1, turn: 0 },
  { size: [400, 300], x: 900, y: 420, k: 1.2, turn: 20 },
  { size: [270, 480], x: 1380, y: 520, k: 1.1, turn: 0 },
];
const corners = ({ size: [w, h], x, y, k, turn }) => {
  const t = (turn * Math.PI) / 180;
  return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => {
    const [a, b] = [(u - 0.5) * w * k, (v - 0.5) * h * k];
    return [x + a * Math.cos(t) - b * Math.sin(t), y + a * Math.sin(t) + b * Math.cos(t)];
  });
};

(async () => {
  const browser = await chromium.launch({
    args: ['--disable-accelerated-2d-canvas', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 840 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base);
    await page.locator('#play[aria-label="Pause animation"]').click();
    await page.locator('[data-page=mapping]').click();
    const role = (name) => page.locator('[data-role="' + name + '"]'),
      action = (name) => page.locator('[data-act="' + name + '"]');
    await role('layout').selectOption('triptych');
    await role('overlap').fill('0');
    await action('layout').click();
    const windows = [];
    for (let i = 0; i < 3; i++) {
      await role('output').selectOption(String(i));
      const [popup] = await Promise.all([page.waitForEvent('popup'), action('open').click()]);
      popup.on('pageerror', (e) => errors.push(e.message));
      await popup.setViewportSize({ width: SCREENS[i].size[0], height: SCREENS[i].size[1] });
      await popup.locator('#mapped-frame').waitFor({ state: 'attached' });
      windows.push(popup);
    }
    await page.evaluate(() => {
      for (let d = document.querySelector('.mp-screens'); d; d = d.parentElement) if (d.tagName === 'DETAILS') d.open = true;
    });
    const find = (k) => page.locator('[data-find="' + k + '"]');
    await find('marks').click();
    const shots = [];
    for (const [i, w] of windows.entries()) {
      await w.waitForFunction(([wide]) => {
        const c = document.querySelector('#mapped-frame'),
          d = c?.width === wide && c.getContext('2d').getImageData(1, 1, 1, 1).data;
        return d && d[0] === 216 && d[1] === 216;
      }, SCREENS[i].size);
      shots.push((await w.screenshot()).toString('base64'));
    }
    const photo = await page.evaluate(
      async ([shots, screens]) => {
        const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 900 }),
          g = c.getContext('2d');
        g.fillStyle = '#555';
        g.fillRect(0, 0, 1600, 900);
        for (const [i, s] of screens.entries()) {
          const image = new Image();
          image.src = 'data:image/png;base64,' + shots[i];
          await image.decode();
          g.setTransform(1, 0, 0, 1, s.x, s.y);
          g.rotate((s.turn * Math.PI) / 180);
          g.scale(s.k, s.k);
          g.drawImage(image, -s.size[0] / 2, -s.size[1] / 2, ...s.size);
        }
        return c.toDataURL('image/jpeg', 0.8).split(',')[1];
      },
      [shots, SCREENS],
    );
    await page.setInputFiles('[data-find="file"]', { name: 'screens.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') });
    await page.waitForFunction(() => /Found all 3 screens/.test(document.querySelector('[data-find="status"]').textContent));
    await find('apply').click();
    assert.equal(await find('marks').getAttribute('aria-pressed'), 'false');
    // A picture whose red says how far right and whose green says how far down a place is.
    const aspect = await page.evaluate(() => {
      const c = document.querySelector('#program'),
        g = c.getContext('2d'),
        d = g.createImageData(c.width, c.height);
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) d.data.set([(x / c.width) * 255, (y / c.height) * 255, 0, 255], (y * c.width + x) * 4);
      g.putImageData(d, 0, 0);
      return c.width / c.height;
    });
    await page.waitForTimeout(600);
    const all = SCREENS.flatMap(corners),
      [left, top] = [0, 1].map((k) => Math.min(...all.map((p) => p[k]))),
      [right, bottom] = [0, 1].map((k) => Math.max(...all.map((p) => p[k]))),
      k = Math.min(aspect / (right - left), 1 / (bottom - top));
    for (const [i, w] of windows.entries()) {
      const seen = await w.evaluate(() => {
        const c = document.querySelector('#mapped-frame'),
          g = c.getContext('2d');
        return [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]].map(([x, y]) => [...g.getImageData(x * c.width, y * c.height, 1, 1).data].slice(0, 2).map((v) => v / 255));
      });
      const [a, b, , d] = corners(SCREENS[i]);
      [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]].forEach(([u, v], n) => {
        const at = [0, 1].map((q) => a[q] + (b[q] - a[q]) * u + (d[q] - a[q]) * v),
          want = [((at[0] - (left + right) / 2) * k) / aspect + 0.5, (at[1] - (top + bottom) / 2) * k + 0.5];
        for (const q of [0, 1]) assert.ok(Math.abs(seen[n][q] - want[q]) < 0.02, 'screen ' + (i + 1) + ', corner ' + n + ': ' + seen[n] + ' instead of ' + want);
      });
    }
    assert.deepEqual(errors, []);
    console.log('Screens by a photo smoke passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
