// Clocks, countdowns and words on boards: every look draws, a board clatters
// and comes to rest, and a clock with hands points at the time of a place.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    // The boards by themselves, on a plain picture with a clock of our own.
    const seen = await p.evaluate(async (shot) => {
      const { createOverlayPainter, defaultOverlay, validateOverlays } = await import('./overlays.js');
      const w = 1280, h = 720, c = Object.assign(document.createElement('canvas'), { width: w, height: h, id: 'boards' });
      const g = c.getContext('2d', { willReadFrequently: true }), out = {};
      if (shot) document.body.replaceChildren(c);
      const noon = new Date(2026, 5, 1, 12, 34, 56).getTime();
      const lit = () => { const d = g.getImageData(0, 0, w, h).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i] + d[i + 1] + d[i + 2] > 380; return n; };
      const same = () => g.getImageData(0, 0, w, h).data.reduce((n, v, i) => (n * 31 + v + i) | 0, 7);
      const one = (kind, more) => validateOverlays([{ ...defaultOverlay(kind), on: true, fade: 0, x: 0.5, y: 0.5, size: 0.2, ...more }]);
      const run = (items) => { const paint = createOverlayPainter(() => {}); return (t, clock = noon + t) => { g.fillStyle = '#203040'; g.fillRect(0, 0, w, h); return paint(g, w, h, items, { now: 1000 + t, clock }); }; };
      for (const board of ['flip', 'board', 'seven', 'dots', 'nixie', 'hands']) {
        const draw = run(one('clock', { board, seconds: board !== 'dots', hours: '24', color: board === 'nixie' ? '#ffaa44' : '#ffffff' }));
        draw(0);
        draw(5000, noon);
        out[board] = [lit(), same()];
        draw(5001, noon + 1000);
        draw(5150, noon + 1000);
        out[board].push(same());
      }
      // Words clatter, then rest until they change.
      const words = one('text', { board: 'board', text: 'Doors open\nat eight', size: 0.12 });
      const draw = run(words);
      out.starts = draw(0);
      draw(300);
      const middle = same();
      out.rests = draw(6000);
      out.changed = middle !== same();
      out.words = lit();
      // A very long line is made to fit.
      run(one('text', { board: 'flip', text: 'A line that is far too long for any picture at all', size: 0.3 }))(5000);
      out.edges = [...g.getImageData(2, h / 2, 1, 1).data].slice(0, 3).join();
      if (shot) {
        g.fillStyle = '#203040'; g.fillRect(0, 0, w, h);
        const all = [['flip', 0.27, 0.17], ['seven', 0.27, 0.42], ['nixie', 0.27, 0.7], ['dots', 0.75, 0.17], ['hands', 0.88, 0.5]].flatMap(([board, x, y]) => one('clock', { board, seconds: true, hours: '24', x, y, size: board === 'hands' ? 0.1 : 0.12, ...(board === 'nixie' ? {} : { color: board === 'seven' ? '#ff4030' : board === 'dots' ? '#ffb020' : '#ffffff' }) })).concat(one('text', { board: 'board', text: 'Doors open\nat eight', x: 0.65, y: 0.75, size: 0.09 }));
        all.forEach((o, i) => (o.id = 'oabcdef' + i));
        const paint = createOverlayPainter(() => {});
        paint(g, w, h, all, { now: 1000, clock: noon });
        g.fillStyle = '#203040'; g.fillRect(0, 0, w, h);
        paint(g, w, h, all, { now: 1550, clock: noon });
        g.fillStyle = '#203040'; g.fillRect(0, 0, w, h);
        paint(g, w, h, all, { now: 1650, clock: noon + 4000 });
      }
      return out;
    }, !!process.env.SHOT);
    if (process.env.SHOT) {
      await p.locator('#boards').screenshot({ path: process.env.SHOT + '.png' });
      console.log(seen);
      return;
    }
    for (const board of ['flip', 'board', 'seven', 'dots', 'nixie', 'hands']) assert.ok(seen[board][0] > 1000, board + ' draws: ' + seen[board][0]);
    for (const board of ['flip', 'board', 'seven', 'nixie', 'hands']) assert.notEqual(seen[board][1], seen[board][2], board + ' moves with the second');
    assert.deepEqual([seen.starts, seen.rests, seen.changed], [true, false, true], 'the board clatters, then rests');
    assert.equal(seen.edges, '32,48,64', 'a long line stays inside the picture');

    // And from the panel.
    const panel = p.locator('#overlays-panel');
    await panel.locator('#overlay-kind').selectOption('clock');
    await panel.locator('#overlay-add').click();
    const field = (name) => panel.locator('.overlay-edit label').filter({ hasText: name }).locator('input,select').first();
    await field('Shown on').selectOption('hands');
    await field('Seconds').check();
    await field('The second hand glides').check();
    await field('The time in').fill('Asia/Tokyo');
    await field('The time in').blur();
    await field('Shown on').selectOption('flip');
    assert.equal(await field('The time in').inputValue(), 'Asia/Tokyo');
    await field('Hours').selectOption('24');
    assert.equal(await panel.locator('.overlay-edit').getByText('The second hand glides').count(), 0);
    assert.deepEqual(errors, []);
    console.log('Boards passed: six looks, a clattering board that rests, a long line that fits, and the panel.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
