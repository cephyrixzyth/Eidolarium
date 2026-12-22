// The Patch layer: every block compiles, the examples run, and blocks can be
// added, wired by pressing and by dragging, changed and shown as controls.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1500 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const failed = await p.evaluate(async () => {
      const { testCompile } = await import('/shader-lab.js');
      const { BLOCKS, EXAMPLES, newBlock, patchSource, validatePatch } = await import('/patch-graph.js');
      const out = [];
      const attempt = (what, make) => {
        try {
          testCompile(patchSource(make()));
        } catch (e) {
          out.push(what + ': ' + e.message);
        }
      };
      for (const [id, e] of Object.entries(EXAMPLES)) attempt(id, e.patch);
      for (const [type, b] of Object.entries(BLOCKS)) {
        if (type === 'out') continue;
        // Linked to a picture and to a number, with every value as a control, and with every menu choice.
        for (const from of ['color', 'number'])
          for (const choice of b.inputs.find((i) => i.type === 'menu')?.options.map(([o]) => o) || [null]) {
            if (from === 'color' && choice && choice !== b.inputs.find((i) => i.type === 'menu').options[0][0]) continue;
            attempt(type + ' ' + from + ' ' + choice, () => {
              const one = { ...newBlock(type, []), id: 'b2' };
              for (const i of b.inputs) {
                if (i.type === 'image' || (from === 'color' && i.type === 'number')) one.links[i.id] = 'b1';
                if (i.type === 'menu' && choice) one.values[i.id] = choice;
              }
              one.shown = b.inputs.map((i) => i.id);
              return validatePatch({ nodes: [{ ...newBlock(from, []), id: 'b1' }, one, { ...newBlock('out', []), id: 'b3', links: { in: 'b2' } }] });
            });
          }
      }
      return out;
    });
    assert.deepEqual(failed, []);

    await p.evaluate(() => (location.hash = '#workshop'));
    const w = (k) => p.locator('[data-w="' + k + '"]'),
      body = w('engine-body');
    const settled = () => p.waitForFunction(() => document.querySelector('[data-w="state"]').textContent === 'Preview ready');
    await settled();
    await w('engine').selectOption('patch');
    await w('add').click();
    await body.locator('.patch-block').first().waitFor();
    await settled();
    await p.getByRole('checkbox', { name: 'Show Zone rings' }).uncheck();
    if (process.env.EIDOLARIUM_SHOTS) await body.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/patch.png' });
    const pixel = () => p.evaluate(() => {
      const c = document.querySelector('[data-w="canvas"]');
      const k = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      k.drawImage(c, c.width / 2, c.height / 2, 1, 1, 0, 0, 1, 1);
      return [...k.getImageData(0, 0, 1, 1).data].slice(0, 3);
    });
    const until = async (ok, what) => {
      let v;
      for (let i = 0; i < 100; i++) {
        if (ok((v = await pixel()))) return;
        await p.waitForTimeout(80);
      }
      assert.fail(what + ': ' + v);
    };
    const block = (type) => body.locator('.patch-block[data-type="' + type + '"]').last();
    const addBlock = (type) => body.getByLabel('Add a block').selectOption(type);
    // Wired by pressing: one colour straight to the picture.
    await addBlock('color');
    await block('color').locator('input[type=color]').fill('#ff0000');
    await block('color').locator('.patch-dot.out').click();
    await block('out').locator('.patch-dot.in').click();
    await until(([r, g, b]) => r > 240 && g < 15 && b < 15, 'red');
    // A circle is refused.
    await addBlock('invert');
    const drag = async (from, to) => {
      await from.scrollIntoViewIfNeeded();
      const a = await from.boundingBox(),
        b = await to.boundingBox();
      await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await p.mouse.down();
      await p.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
      await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 3 });
      await p.mouse.up();
    };
    // Moves a block, then wires it by dragging.
    await block('invert').locator('header b').hover();
    await p.mouse.down();
    await p.mouse.move(...(await body.locator('.patch-board').boundingBox().then((r) => [r.x + 300, r.y + 400])), { steps: 4 });
    await p.mouse.up();
    await drag(block('color').locator('.patch-dot.out'), block('invert').locator('.patch-dot.in'));
    await block('invert').locator('.patch-dot.out').click();
    await block('out').locator('.patch-dot.in').click();
    await until(([r, g, b]) => r < 15 && g > 240 && b > 240, 'the inverse of red');
    await block('invert').locator('.patch-dot.out').click();
    await block('invert').locator('.patch-dot.in').click();
    await body.getByText('That would run in a circle.').waitFor();
    await block('invert').locator('.patch-dot.out').click();
    // The colour as a control of the layer keeps its value, and shows among the motion targets.
    await block('color').locator('.patch-star').click();
    await block('color').locator('input[type=color]').fill('#0000ff');
    await until(([r, g, b]) => r > 240 && g > 240 && b < 15, 'the inverse of blue');
    await body.getByLabel('Start from an example').selectOption('pulse');
    await settled();
    await body.getByRole('button', { name: 'Clear trails' }).waitFor();
    await w('take').click();
    await p.waitForFunction(() => /is live/.test(document.querySelector('[data-w="state"]').textContent));
    await p.evaluate(() => (location.hash = '#stage'));
    await p.locator('#scene-params-host').getByText('Kaleidoscope: Mirrors').first().waitFor();
    assert.deepEqual(errors, []);
    console.log('Patch smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
