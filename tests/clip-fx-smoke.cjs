// Clip effects: every effect draws, the ones with a sure result give it, and the
// clip settings panel adds, moves, switches off and saves them.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

async function test() {
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && /GL|shader/i.test(m.text()) && errors.push(m.text()));
    await p.goto(url + '#stage');
    await waitForStudio(p);

    // A 100 x 50 picture: red on the left, green on the right, blue along the bottom.
    const seen = await p.evaluate(async () => {
      const { CLIP_FX, createClipFx } = await import('./clip-fx.js');
      const source = new OffscreenCanvas(100, 50);
      const s = source.getContext('2d');
      const paint = (c, ...r) => ((s.fillStyle = c), s.fillRect(...r));
      paint('#f00', 0, 0, 50, 50);
      paint('#0f0', 50, 0, 50, 50);
      paint('#00f', 0, 40, 100, 10);
      const ready = Promise.withResolvers();
      const engine = createClipFx({ onImage: ready.resolve });
      const out = new OffscreenCanvas(100, 50).getContext('2d', { willReadFrequently: true });
      const draw = (options, points, frames = 1) => {
        let target;
        for (let i = 0; i < frames; i++) {
          engine.drop(target);
          target = engine.picture({ key: 0, source, w: 100, h: 50, W: 100, H: 50, rect: [0, 0, 100, 50], ...options });
          engine.tidy();
        }
        out.clearRect(0, 0, 100, 50);
        out.drawImage(engine.show(target), 0, 0);
        engine.drop(target);
        return points.map(([x, y]) => [...out.getImageData(x, y, 1, 1).data].map((v) => Math.round(v / 51)).join(''));
      };
      const at = [[10, 10], [90, 10], [50, 45]];
      const r = { plain: draw({}, at) };
      for (const type of Object.keys(CLIP_FX)) draw({ fx: [{ type }] }, at, 2);
      const one = (fx, points = at) => draw({ fx: [fx] }, points);
      r.mirror = one({ type: 'mirror' });
      r.flip = one({ type: 'mirror', flip: true });
      r.slide = one({ type: 'slide', x: 0.5 });
      r.hue = one({ type: 'hue', hue: 1 / 3 });
      r.channels = one({ type: 'channels', red: false });
      r.half = one({ type: 'transform', scaleX: 0.5, scaleY: 0.5 }, [[10, 10], [30, 20], [70, 20]]);
      r.turned = one({ type: 'transform', rotate: 180 }, [[10, 40], [90, 40], [50, 5]]);
      r.behind = one({ type: 'transform', scaleX: -1 });
      r.round = one({ type: 'roundmask', size: 0.3, blur: 0 }, [[3, 10], [45, 25]]);
      r.hole = one({ type: 'roundmask', size: 0.3, blur: 0, invert: true }, [[3, 10], [45, 25]]);
      r.grey = one({ type: 'levels', ratio: 0 });
      r.mixed = one({ type: 'hue', hue: 1 / 3, mix: 0 });
      r.off = one({ type: 'mirror', off: true });
      r.added = one({ type: 'slide', x: 0.5, blend: 'add' });
      r.key = one({ type: 'colourkey', color: '#00ff00' });
      // A dull, unevenly lit green screen, a grey and a skin tone.
      ['#468c50', '#2f6638', '#808080', '#c68863'].forEach((c, i) => paint(c, i * 25, 0, 25, 50));
      r.screen = draw({ fx: [{ type: 'colourkey', spill: false }] }, [[10, 25], [35, 25], [60, 25], [85, 25]]).map((v) => v[3]);
      paint('#f00', 0, 0, 50, 50);
      paint('#0f0', 50, 0, 50, 50);
      paint('#00f', 0, 40, 100, 10);
      r.luma = one({ type: 'lumakey', low: 0.5, soft: 0.02 });
      r.invert = one({ type: 'invert' });
      r.duotone = one({ type: 'duotone', dark: '#ff0000', light: '#ff0000' });
      r.still = [
        ['posterize', {}],
        ['pixelate', { size: 0.02 }],
        ['split', { amount: 0 }],
        ['wave', { amount: 0 }],
        ['displace', { amount: 0 }],
        ['shake', { amount: 0 }],
        ['dirblur', { amount: 0 }],
        ['zoomblur', { amount: 0 }],
      ].map(([type, more]) => [type, one({ type, ...more })]);
      r.polar = one({ type: 'polar' }, [[2, 2], [28, 25], [72, 25], [50, 25]]);
      // Nothing moves, so nothing shows; then the left half changes.
      const moves = { key: 7, fx: [{ type: 'motion', amount: 1 }] };
      r.unmoved = draw(moves, at, 2);
      paint('#fff', 0, 0, 50, 40);
      r.moved = draw(moves, at);
      paint('#f00', 0, 0, 50, 40);
      // Red for a second, then all white: the far side of the slit scan is still the old picture.
      const slit = { fx: [{ type: 'slitscan', seconds: 1, across: true }], key: 8, dt: 0.05 };
      const tiles = { fx: [{ type: 'timetiles', seconds: 1, tiles: 2 }], key: 9, dt: 0.05 };
      paint('#f00', 0, 0, 100, 50);
      draw(slit, at, 30);
      draw(tiles, at, 30);
      paint('#fff', 0, 0, 100, 50);
      r.slit = draw(slit, [[2, 25], [97, 25]], 10);
      r.tiles = draw(tiles, [[10, 10], [90, 40]], 10);
      r.slitDone = draw(slit, [[2, 25], [97, 25]], 30);
      paint('#f00', 0, 0, 50, 50);
      paint('#0f0', 50, 0, 50, 50);
      paint('#00f', 0, 40, 100, 10);
      // Before Position an effect sees the clip; after it, the frame.
      r.before = draw({ fx: [{ type: 'slide', x: 0.5 }, { type: 'transform', scaleX: 0.5, scaleY: 0.5 }] }, [[30, 20], [70, 20]]);
      r.after = draw({ fx: [{ type: 'transform', scaleX: 0.5, scaleY: 0.5 }, { type: 'slide', x: 0.5 }] }, [[10, 20], [50, 20]]);
      r.layer = draw({ layerFx: [{ type: 'mirror' }] }, at);
      // Trails keep what was there; frame blend starts from the first frame, not from black.
      draw({ fx: [{ type: 'trails', feedback: 0.99 }] }, at);
      paint('#000', 0, 0, 100, 50);
      r.trails = draw({ fx: [{ type: 'trails', feedback: 0.99 }] }, at);
      paint('#fff', 0, 0, 100, 50);
      r.blendStart = draw({ key: 5, fx: [{ type: 'frameblend', amount: 0.9 }] }, at);
      // A mask picture, white on the left.
      const mask = document.createElement('canvas');
      mask.width = mask.height = 20;
      mask.getContext('2d').fillStyle = '#fff';
      mask.getContext('2d').fillRect(0, 0, 10, 20);
      const image = mask.toDataURL('image/png');
      draw({ fx: [{ type: 'mask', image }] }, at);
      await ready.promise;
      r.mask = draw({ fx: [{ type: 'mask', image }] }, at.slice(0, 2));
      r.maskInverted = draw({ fx: [{ type: 'mask', image, invert: true }] }, at.slice(0, 2));
      // A mask layer: white on the left half shows the picture there only.
      const picture = engine.picture({ key: 1, source, w: 100, h: 50, W: 100, H: 50, rect: [0, 0, 100, 50] });
      const cover = engine.picture({ key: 2, source: mask, w: 20, h: 20, W: 100, H: 50, rect: [0, 0, 100, 50] });
      const done = engine.masked(picture, cover, 1);
      out.clearRect(0, 0, 100, 50);
      out.drawImage(engine.show(done), 0, 0);
      r.masked = [[10, 10], [90, 10]].map(([x, y]) => [...out.getImageData(x, y, 1, 1).data].map((v) => Math.round(v / 51)).join(''));
      return r;
    });
    const red = '5005', green = '0505', blue = '0055', clear = '0000';
    assert.deepEqual(seen.plain, [red, green, blue], 'the right way up');
    assert.deepEqual(seen.mirror, [red, red, blue]);
    assert.deepEqual(seen.flip, [green, green, blue]);
    assert.deepEqual(seen.slide, [green, red, blue]);
    assert.deepEqual(seen.hue, [green, blue, red]);
    assert.deepEqual(seen.channels, ['0005', green, blue]);
    assert.deepEqual(seen.half, [clear, red, green]);
    assert.deepEqual(seen.turned, [green, red, blue]);
    assert.deepEqual(seen.behind, [green, red, blue]);
    assert.deepEqual(seen.round, [clear, red]);
    assert.deepEqual(seen.hole, [red, clear]);
    assert.deepEqual(seen.grey, ['3335', '3335', '3335']);
    assert.deepEqual(seen.mixed, seen.plain);
    assert.deepEqual(seen.off, seen.plain);
    assert.deepEqual(seen.added, ['5505', '5505', blue]);
    assert.deepEqual(seen.key, [red, clear, blue]);
    assert.deepEqual(seen.screen, ['0', '0', '5', '5'], 'a real green screen goes, greys and skin stay');
    assert.deepEqual(seen.luma, [clear, green, clear]);
    assert.deepEqual(seen.invert, ['0555', '5055', '5505']);
    assert.deepEqual(seen.duotone, [red, red, red]);
    for (const [type, got] of seen.still) assert.deepEqual(got, seen.plain, type + ' at nothing changes nothing');
    assert.equal(seen.polar[0], clear, 'outside the circle');
    assert.deepEqual(seen.polar.slice(1), [green, red, blue], 'the bottom of the picture is the middle');
    assert.deepEqual(seen.unmoved, [clear, clear, clear]);
    assert.deepEqual(seen.moved, ['5555', clear, clear]);
    assert.deepEqual(seen.slit, ['5555', red]);
    assert.deepEqual(seen.tiles, ['5555', red]);
    assert.deepEqual(seen.slitDone, ['5555', '5555']);
    assert.deepEqual(seen.before, [green, red]);
    assert.deepEqual(seen.after, [green, clear]);
    assert.deepEqual(seen.layer, seen.mirror);
    assert.deepEqual(seen.trails, [red, green, blue]);
    assert.deepEqual(seen.blendStart, ['5555', '5555', '5555']);
    assert.deepEqual(seen.mask, ['5555', clear]);
    assert.deepEqual(seen.maskInverted, [clear, '5555']);
    assert.deepEqual(seen.masked, ['5555', clear]);

    // The panel: fill a slot, play it, and take its red out.
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    const panel = p.locator('#clip-panel');
    const chooser = p.waitForEvent('filechooser');
    await panel.locator('#clip-1-1').click();
    await (await chooser).setFiles({
      name: 'magenta.webm',
      mimeType: 'video/webm',
      buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'clip-magenta.webm')),
    });
    await panel.locator('#clip-1-1:not(.empty)').waitFor();
    await panel.locator('#clip-blend-1').selectOption('source-over');
    await panel.locator('#clip-1-1').click();
    const program = (test) =>
      p.waitForFunction((source) => {
        const c = document.getElementById('program');
        const [r, g, b] = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
        return new Function('r', 'g', 'b', 'return ' + source)(r, g, b);
      }, test);
    await program('r > 220 && g < 40 && b > 220');
    await panel.locator('#clip-edit-1-1').evaluate((b) => b.click());
    await panel.locator('#clip-fx summary').click();
    await panel.locator('#clip-fx-add').selectOption('channels');
    await panel.locator('#clip-fx-1-red').uncheck();
    await program('r < 40 && g < 40 && b > 220');
    await panel.locator('#clip-fx-1-on').uncheck();
    await program('r > 220 && b > 220');
    await panel.locator('#clip-fx-1-on').check();
    await panel.locator('#clip-fx-add').selectOption('slide');
    await panel.locator('#clip-fx-2-x-move').click();
    await panel.locator('#clip-fx-2-x-seconds').waitFor();
    await panel.locator('button[aria-label="Move Slide 2 earlier"]').click();
    assert.equal(await panel.locator('.clip-fx-row').first().getAttribute('data-type'), 'slide');
    // A layer's own effect, saved with the show like the clip's.
    await panel.locator('#layer-fx summary').click();
    await panel.locator('#layer-fx-add').selectOption('channels');
    await panel.locator('#layer-fx-1-blue').uncheck();
    await program('r < 40 && g < 40 && b < 40');
    await p.waitForTimeout(800);
    await p.reload();
    await waitForStudio(p);
    await panel.locator('#clip-1-1:not(.empty)').waitFor();
    await panel.locator('#clip-edit-1-1').evaluate((b) => b.click());
    assert.equal(await panel.locator('#clip-fx .clip-fx-row').count(), 2);
    assert.equal(await panel.locator('#layer-fx-1-blue').isChecked(), false);
    await panel.locator('button[aria-label="Remove Slide 1"]').click();
    assert.equal(await panel.locator('#clip-fx .clip-fx-row').count(), 1);
    assert.deepEqual(errors, []);
    console.log('clip-fx-smoke: ok');
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exit(1);
});
