// Loops the studio makes itself, dragging a shader's points, and recorded typing
// that plays back with the scene. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const shots = process.env.EIDOLARIUM_SHOTS;
const flat = (red, green) => `/*{"ISFVSN":"2"}*/\nvoid main() { gl_FragColor = vec4(${red}, ${green}, 0.0, 1.0); }`;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(30000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);

    // Every loop moves, and its end meets its start: the step from the last frame
    // to the first is no bigger than the steps inside the loop.
    const seams = await p.evaluate(async () => {
      const { LOOPS, createLoopPainter } = await import('/loop-maker.js');
      const two = Object.assign(document.createElement('canvas'), { width: 128, height: 72 }).getContext('2d', { willReadFrequently: true });
      return LOOPS.map(({ id }) => {
        const painter = createLoopPainter({ id }, 128, 72);
        const at = (phase) => {
          painter.draw(phase);
          two.drawImage(painter.canvas, 0, 0);
          return two.getImageData(0, 0, 128, 72).data;
        };
        const apart = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
        const steps = Array.from({ length: 12 }, (_, k) => apart(at(k / 13), at(k / 13 + 0.01)));
        const seam = apart(at(0.99), at(0)), far = apart(at(0), at(0.37));
        painter.dispose();
        return { id, seam, most: Math.max(...steps), far };
      });
    });
    for (const s of seams) {
      assert.ok(s.far > 1, s.id + ' moves: ' + JSON.stringify(s));
      assert.ok(s.seam <= s.most * 1.5 + 0.5, s.id + ' joins up: ' + JSON.stringify(s));
    }

    await p.locator('#loop-maker summary').click();
    await p.locator('#make-loop-look').selectOption('squares');
    await p.locator('#make-loop-bars').selectOption('1');
    if (shots) await p.locator('#clip-panel').screenshot({ path: shots + '/loop-maker.png' });
    await p.locator('#make-loop').click();
    const clip = await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.show.v1') || 'null')?.clipGrid?.layers?.[0]?.slots?.[0], null, { timeout: 90000 });
    const { name, duration, width } = await clip.jsonValue();
    assert.equal(name, 'Turning squares loop.webm');
    assert.equal(width, 1280);
    assert.ok(Math.abs(duration - 2) < 0.05, 'one bar at 120 BPM lasts ' + duration);

    await p.evaluate(() => (location.hash = '#workshop'));
    const w = (k) => p.locator('[data-w="' + k + '"]'),
      s = (k) => p.locator('[data-s="' + k + '"]');
    const settled = () => p.waitForFunction(() => /Preview ready|is live/.test(document.querySelector('[data-w="state"]').textContent));
    await settled();
    await w('engine').selectOption('shader');
    await w('add').click();
    await s('source').waitFor();

    // Eight boxes, each with a point to drag or to move with the keys.
    await s('recipe').selectOption('boxes');
    await p.waitForFunction(() => document.querySelectorAll('.points-pad button').length === 8);
    await s('inputs').getByLabel('How many boxes').selectOption('8');
    await s('inputs').getByLabel('Rows').selectOption('2');
    const dot = p.locator('.points-pad button').nth(7),
      field = s('inputs').getByLabel('Vanishing point, box 8');
    await dot.scrollIntoViewIfNeeded();
    const pad = await p.locator('.points-pad').boundingBox(),
      from = await dot.boundingBox();
    await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await p.mouse.down();
    await p.mouse.move(pad.x + pad.width * 0.25, pad.y + pad.height * 0.25, { steps: 4 });
    await p.mouse.up();
    const [x, y] = (await field.inputValue()).split(',').map(Number);
    assert.ok(Math.abs(x - 0.25) < 0.02 && Math.abs(y - 0.75) < 0.02, [x, y].join());
    await dot.press('ArrowRight');
    assert.equal(Number((await field.inputValue()).split(',')[0]), Number((x + 0.01).toFixed(3)));
    await settled();
    if (shots) {
      await p.locator('.points-pad').screenshot({ path: shots + '/points.png' });
      await w('canvas').screenshot({ path: shots + '/boxes.png' });
    }

    // Red, then green, then a mistake: the recording plays them at their times.
    const looks = () => p.evaluate(() => {
      const one = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      one.drawImage(document.querySelector('[data-w="canvas"]'), 4, 4, 1, 1, 0, 0, 1, 1);
      const [r, g] = one.getImageData(0, 0, 1, 1).data;
      return r > 200 ? 'red' : g > 200 ? 'green' : 'other';
    });
    const until = async (wanted) => {
      const end = Date.now() + 20000;
      while ((await looks()) !== wanted) {
        assert.ok(Date.now() < end, 'waiting for ' + wanted);
        await p.waitForTimeout(80);
      }
    };
    await s('source').fill(flat('1.0', '0.0'));
    await s('apply').click();
    await until('red');
    await s('record').click();
    await p.waitForTimeout(600);
    await s('source').fill(flat('0.0', '1.0'));
    await s('apply').click();
    await until('green');
    await s('source').fill(flat('oops', '1.0'));
    await s('apply').click();
    await p.waitForTimeout(300);
    await s('record').click();
    await s('replay').waitFor();
    assert.equal(await s('replay').isChecked(), true);
    assert.match(await s('replay-length').textContent(), /^Lasts \d/);
    if (shots) await p.locator('.ws-inspector').screenshot({ path: shots + '/typing.png' });
    const scrub = (t) => w('scrub').evaluate((el, v) => ((el.value = v), el.dispatchEvent(new Event('input', { bubbles: true }))), t);
    await settled();
    await scrub(0);
    await until('red');
    await scrub(8);
    await until('green');
    const code = await p.evaluate(async () => (await import('/code-view.js')).codeView.text);
    assert.match(code, /oops/);
    await scrub(0.1);
    await until('red');

    // Editing by hand turns the replay off; removing it leaves the text alone.
    await s('source').fill(flat('0.0', '1.0'));
    await s('apply').click();
    await until('green');
    assert.equal(await s('replay').isChecked(), false);
    await s('forget').click();
    await s('replay').waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    console.log('Loop and typing smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
