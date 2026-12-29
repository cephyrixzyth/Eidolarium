// Start the local studio first. Surfaces on the Projection page: drawing them,
// editing on the preview, dropped media, groups, splitting and undo.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.EIDOLARIUM_CHROME || undefined });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => /Surfaces cannot be drawn/.test(m.text()) && errors.push(m.text()));
    await p.goto(new URL('guide.html', url).href);
    const drawn = await p.evaluate(async () => {
      const { layoutConfig, createMappedOutput } = await import('./projection.js');
      const { newSurface } = await import('./surfaces.js');
      const out = document.createElement('canvas'),
        frame = document.createElement('canvas');
      document.body.append(out);
      frame.width = 400;
      frame.height = 200;
      const f = frame.getContext('2d');
      f.fillStyle = '#f00';
      f.fillRect(0, 0, 200, 200);
      f.fillStyle = '#00f';
      f.fillRect(200, 0, 200, 200);
      const r = createMappedOutput(out);
      const o = layoutConfig().outputs[0];
      const at = (x, y) => [...out.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3);
      const show = (surfaces, more = {}, beat = 0) => {
        Object.assign(o, { surfaces, surfaceGroups: undefined, surfacesOver: undefined }, more);
        r.render(frame, o, { width: 400, height: 200, beat });
      };
      const square = (x, more) => ({ ...newSurface(), corners: [[x, 0.25], [x + 0.25, 0.25], [x + 0.25, 0.75], [x, 0.75]], ...more });
      const res = {};
      show([square(0.25)]);
      res.quad = [at(20, 100), at(110, 100), at(190, 100)];
      show([square(0.25)], { surfacesOver: true });
      res.over = at(20, 100);
      const green = { source: { type: 'colour', colour: '#00ff00' } };
      show([square(0.25, { ...green, shape: 'ellipse' })]);
      res.ellipse = [at(150, 100), at(103, 53)];
      show([square(0.25, { ...green, shape: 'triangle' })]);
      res.triangle = [at(150, 130), at(105, 60), at(195, 60), at(106, 146)];
      show([square(0.25, { ...green, shape: 'rounded', radius: 0.4 })]);
      res.rounded = [at(150, 100), at(102, 52)];
      show([square(0.25, { mirror: true })]);
      res.mirror = [at(110, 100), at(190, 100)];
      show([square(0.25, { fit: 'contain', crop: [0, 0, 1, 1] })]);
      res.contain = [at(150, 60), at(110, 100)];
      const L = [[0.1, 0.1], [0.6, 0.1], [0.6, 0.3], [0.2, 0.3], [0.2, 0.9], [0.1, 0.9]];
      show([{ ...newSurface('path'), ...green, path: L.map((q) => ({ p: q })) }]);
      res.path = [at(60, 160), at(200, 40), at(200, 120)];
      show([{ ...newSurface('line'), path: [{ p: [0, 0.5] }, { p: [1, 0.5] }], outline: { width: 0.1, colour: '#ffffff', effect: 'draw', beats: 4, length: 0.2 } }], {}, 2);
      res.line = [at(100, 100), at(300, 100), at(100, 80)];
      show([square(0.1, { ...green, group: 'g' }), square(0.6, { ...green, group: 'g' })], { surfaceGroups: { g: { effect: 'chase', beats: 2, order: 'forward' } } }, 1.5);
      res.chase = [at(90, 100), at(290, 100)];
      const half = '#808080';
      show([square(0.25, { source: { type: 'colour', colour: half } }), square(0.25, { source: { type: 'colour', colour: half }, additive: true, opacity: 0.5 })]);
      res.add = at(150, 100);
      r.dispose();
      return res;
    });
    const close = (a, b, what) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= 6, what + ': ' + a + ' expected ' + b));
    const G = [0, 255, 0], K = [0, 0, 0];
    close(drawn.quad[0], K, 'outside a surface');
    close(drawn.quad[1], [255, 0, 0], 'left of a surface');
    close(drawn.quad[2], [0, 0, 255], 'right of a surface');
    close(drawn.over, [255, 0, 0], 'program behind');
    close(drawn.ellipse[0], G, 'ellipse');
    close(drawn.ellipse[1], K, 'ellipse corner');
    [G, K, K, G].forEach((c, i) => close(drawn.triangle[i], c, 'triangle ' + i));
    close(drawn.rounded[0], G, 'rounded');
    close(drawn.rounded[1], K, 'rounded corner');
    close(drawn.mirror[0], [0, 0, 255], 'a mirrored surface shows the right half on its left');
    close(drawn.mirror[1], [255, 0, 0], 'and the left half on its right');
    close(drawn.contain[0], K, 'bars above a contained picture');
    close(drawn.contain[1], [255, 0, 0], 'contained picture');
    [G, G, K].forEach((c, i) => close(drawn.path[i], c, 'drawn shape ' + i));
    [[255, 255, 255], K, K].forEach((c, i) => close(drawn.line[i], c, 'line ' + i));
    [K, G].forEach((c, i) => close(drawn.chase[i], c, 'chase ' + i));
    close(drawn.add, [192, 192, 192], 'added light');

    await p.goto(url);
    await waitForStudio(p);
    await p.locator('[data-page=mapping]').click();
    const sf = (k) => p.locator('[data-sf="' + k + '"]');
    const count = () => p.locator('[data-sf="list"] li').count();
    await sf('add').click();
    assert.equal(await count(), 1);
    assert.equal(await p.locator('[data-extra="tool"]').inputValue(), 'surfaces');
    const stage = async () => {
      await p.locator('.mp-stage').scrollIntoViewIfNeeded();
      return p.locator('.mp-stage').boundingBox();
    };
    const num = (k) => p.locator('[data-num="' + k + '"]');
    // Drag the whole surface, then one corner.
    let b = await stage();
    const drag = async (x0, y0, x1, y1) => {
      await p.mouse.move(b.x + x0 * b.width, b.y + y0 * b.height);
      await p.mouse.down();
      await p.mouse.move(b.x + x1 * b.width, b.y + y1 * b.height, { steps: 5 });
      await p.mouse.up();
    };
    const left = async (i = 0) => parseFloat(await p.locator('[data-node]').nth(i).evaluate((n) => n.style.left));
    await drag(0.5, 0.5, 0.38, 0.45);
    assert.ok(Math.abs((await left()) - 18) < 1.5, 'moved: ' + (await left()));
    await drag(0.18, 0.25, 0.1, 0.1);
    assert.ok(Math.abs((await left()) - 10) < 1.5, 'corner moved: ' + (await left()));
    await p.click('#mapping-undo');
    await sf('list').locator('button').first().click();
    assert.ok(Math.abs((await left()) - 18) < 1.5, 'undo puts the corner back');
    // Drop a picture on the empty part of the preview.
    b = await stage();
    await p.evaluate(async ([x, y]) => {
      const c = document.createElement('canvas');
      c.width = 80;
      c.height = 40;
      c.getContext('2d').fillRect(0, 0, 80, 40);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const data = new DataTransfer();
      data.items.add(new File([blob], 'logo.png', { type: 'image/png' }));
      document.querySelector('.mp-stage').dispatchEvent(new DragEvent('drop', { dataTransfer: data, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    }, [b.x + b.width * 0.85, b.y + b.height * 0.8]);
    await p.waitForFunction(() => document.querySelectorAll('[data-sf="list"] li').length === 2);
    assert.equal(await sf('name').inputValue(), 'logo');
    assert.equal(await sf('source').inputValue(), 'media');
    // Split it, group the parts and chase them.
    await p.locator('.mp-surfaces summary', { hasText: 'Arrange' }).click();
    await sf('split-c').fill('3');
    await sf('split').click();
    assert.equal(await count(), 4);
    await p.locator('.mp-surfaces summary', { hasText: 'Group' }).click();
    await sf('group').fill('signs');
    await sf('group').press('Enter');
    await sf('group-effect').selectOption('chase');
    await num('opacity').fill('50');
    await num('opacity').press('Enter');
    // Copies that follow each other: one undo step to make, and one to change all.
    await sf('array-n').fill('3');
    await sf('do-array').click();
    const three = await count();
    assert.ok(three > 4);
    assert.ok(await sf('array-set').isVisible());
    await sf('array-bake').click();
    assert.ok(!(await sf('array-set').isVisible()));
    assert.equal(await count(), three);
    await p.locator('#mapping-undo').click();
    await p.locator('#mapping-undo').click();
    assert.equal(await count(), 4);
    // Draw a shape with the pen.
    await sf('draw').click();
    b = await stage();
    for (const [x, y] of [[0.6, 0.1], [0.9, 0.15], [0.75, 0.4]]) await p.mouse.click(b.x + x * b.width, b.y + y * b.height);
    await p.keyboard.press('Enter');
    assert.equal(await count(), 5);
    assert.equal(await sf('shape').inputValue(), 'path');
    if (process.env.SHOT) await p.locator('#mapping-page').screenshot({ path: process.env.SHOT });
    await p.keyboard.press('Delete');
    assert.equal(await count(), 4);
    assert.deepEqual(errors, []);
    console.log('Surfaces smoke test passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
