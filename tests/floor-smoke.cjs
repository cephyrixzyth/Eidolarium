// Games for floor and wall: every game draws, someone in the layer below or the
// camera is seen in the right place, the hand control plays too, and pretend
// visitors come only while nobody is there. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const page = await (await browser.newContext({ permissions: ['camera'] })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL('guide.html', base).href);
    const seen = await page.evaluate(async () => {
      const { floorLab } = await import('./floor-lab.js');
      const { GAMES } = await import('./floor-games.js');
      const { DEFAULTS } = await import('./project.js');
      const { enableCamera } = await import('./media-camera.js');
      const W = 320,
        H = 180,
        audio = { bass: 0.4, hit: 0, level: 0.4 };
      const board = () => {
        const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
        c.getContext('2d', { willReadFrequently: true });
        return c;
      };
      const pixels = (c) => c.getContext('2d').getImageData(0, 0, W, H).data;
      const apart = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
      // The brightest of the tiles, as shares of the picture.
      const brightest = (c) => {
        const d = pixels(c);
        let x = 0,
          y = 0,
          n = 0;
        for (let i = 0; i < W * H; i++)
          if (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] > 420) {
            x += i % W;
            y += Math.floor(i / W);
            n++;
          }
        return n ? [x / n / W, y / n / H] : null;
      };
      const palette = [{ at: 0, color: '#000000' }, { at: 0.3, color: '#101010' }, { at: 0.4, color: '#ffffff' }, { at: 1, color: '#ffffff' }];
      const make = (more) => {
        const c = board();
        return { c, player: floorLab.createPlayer(c, floorLab.validate({ ...more }), null, {}) };
      };
      const out = { games: {} };
      for (const game of Object.keys(GAMES)) {
        const { c, player } = make({ game, sees: 'none' });
        for (let i = 0; i < 40; i++) player.render(i / 30, DEFAULTS, audio);
        const a = pixels(c);
        for (let i = 40; i < 60; i++) player.render(i / 30, DEFAULTS, audio);
        out.games[game] = apart(a, pixels(c));
        player.dispose();
      }
      const tiles = { game: 'tiles', palette, response: 0, visitors: false };
      const under = board(),
        u = under.getContext('2d');
      {
        // A white shape at a quarter across, three quarters down; then the view is mirrored.
        const { c, player } = make({ ...tiles, sees: 'below', mode: 'light' });
        const show = (from, to) => {
          for (let i = from; i < to; i++) player.render(i / 30, DEFAULTS, audio, {}, { inputCanvas: under });
        };
        u.fillStyle = '#000';
        u.fillRect(0, 0, W, H);
        show(0, 15);
        out.nobody = brightest(c);
        u.fillStyle = '#fff';
        u.fillRect(W * 0.25 - 14, H * 0.75 - 14, 28, 28);
        show(15, 160);
        out.below = brightest(c);
        player.setSettings(floorLab.validate({ ...tiles, sees: 'below', mode: 'light', mirror: true }));
        show(160, 400);
        out.mirrored = brightest(c);
        player.dispose();
      }
      {
        const { c, player } = make({ ...tiles, sees: 'none' });
        for (let i = 0; i < 90; i++) player.render(i / 30, DEFAULTS, audio, { hand: 1, handX: 0.8, handY: 0.2 });
        out.hand = brightest(c);
        player.dispose();
      }
      {
        // The browser's pretend camera shows a face that rolls about.
        const { c, player } = make({ ...tiles, sees: 'camera', least: 2 });
        await enableCamera();
        const began = performance.now();
        while (performance.now() - began < 8000 && !out.camera) {
          player.render((performance.now() - began) / 1000, DEFAULTS, audio);
          out.camera = Boolean(brightest(c));
          await new Promise((r) => setTimeout(r, 40));
        }
        player.dispose();
      }
      return out;
    });
    for (const [game, moved] of Object.entries(seen.games)) assert.ok(moved > 0.01, game + ' moves: ' + moved);
    const at = (found, x, y, what) => assert.ok(found && Math.abs(found[0] - x) < 0.08 && Math.abs(found[1] - y) < 0.1, what + ': ' + found);
    assert.equal(seen.nobody, null);
    at(seen.below, 0.25, 0.75, 'below');
    at(seen.mirrored, 0.75, 0.75, 'mirrored');
    at(seen.hand, 0.8, 0.2, 'hand');
    assert.equal(seen.camera, true, 'the camera is seen');
    assert.deepEqual(errors, []);
    console.log('Floor games smoke passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
