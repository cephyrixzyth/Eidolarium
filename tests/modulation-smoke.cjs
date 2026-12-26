// Universal modulation: link the bar ramp to a control, shape the mapping, and
// see the control follow. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    // A stand-in controller: window.turn(cc, value) moves one of its knobs.
    await p.addInitScript(() => {
      const port = Object.assign(new EventTarget(), { type: 'input', id: 'knobs', name: 'Knobs', state: 'connected', open: async () => {}, close: async () => {} });
      const access = Object.assign(new EventTarget(), { inputs: new Map([['knobs', port]]), outputs: new Map() });
      navigator.requestMIDIAccess = async () => access;
      window.turn = (cc, value) => port.dispatchEvent(Object.assign(new Event('midimessage'), { data: new Uint8Array([0xb0, cc, value]) }));
    });
    await p.goto(url);
    await p.waitForSelector('#perf-panel');
    // Pick the bar ramp, press Link, then click macro 2: it is linked at once.
    await p.selectOption('#mod-source', 'beat:bar');
    await p.click('#mod-link');
    await p.locator('#macro-2').click({ force: true });
    await p.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('eidolarium.performance.v1') || '{}');
      return (s.bindings || []).some((b) => b.source === 'beat:bar' && b.target === 'macro-2');
    });
    await p.keyboard.press('Escape');
    // The macro moves on its own as the bar runs.
    const seen = new Set();
    for (let i = 0; i < 12; i++) {
      seen.add(await p.inputValue('#macro-2'));
      await p.waitForTimeout(150);
    }
    assert.ok(seen.size >= 3, 'macro follows the bar ramp: ' + [...seen].join(','));
    // Shape it: only the top half of the knob's travel.
    const row = p.locator('.perf-mappings li', { hasText: 'Bar ramp' });
    await row.locator('.perf-shape-toggle').click();
    await row.getByLabel('From (%)').fill('50');
    await row.getByLabel('From (%)').press('Tab');
    await p.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('eidolarium.performance.v1') || '{}');
      return s.bindings.some((b) => b.source === 'beat:bar' && b.lo === 0.5);
    });
    await p.waitForTimeout(300);
    const low = [];
    for (let i = 0; i < 10; i++) {
      low.push(Number(await p.inputValue('#macro-2')));
      await p.waitForTimeout(120);
    }
    const max = Number(await p.getAttribute('#macro-2', 'max')) || 1;
    assert.ok(Math.min(...low) >= max * 0.49, 'range applied: ' + low.join(','));
    assert.equal(await row.locator('.perf-shape-toggle').textContent(), 'Shaped');

    // An endless knob on macro 3: it goes on from where the control is, by steps.
    const learn = async (macro, cc) => {
      await p.click('#perf-panel button:text-is("Learn")');
      await p.locator('#macro-' + macro).click({ force: true });
      await p.evaluate((n) => window.turn(n, 1), cc);
      await p.keyboard.press('Escape');
      const li = p.locator('.perf-mappings li').last();
      await li.locator('.perf-shape-toggle').click();
      return li;
    };
    const value = (macro) => p.locator('#macro-' + macro).evaluate((n) => (Number(n.value) - Number(n.min)) / (Number(n.max) - Number(n.min)));
    const put = (macro, x) =>
      p.locator('#macro-' + macro).evaluate((n, x) => {
        n.value = Number(n.min) + x * (Number(n.max) - Number(n.min));
        n.dispatchEvent(new Event('input', { bubbles: true }));
      }, x);
    const endless = await learn(3, 20);
    await endless.getByLabel('Knob type').selectOption('twos');
    assert.equal(await endless.getByLabel('Pick up (no jump)').isVisible(), false);
    await endless.getByLabel('Each click moves the control by (%)').fill('2');
    await endless.getByLabel('Each click moves the control by (%)').press('Tab');
    await put(3, 0.5);
    await p.evaluate(() => [1, 1, 1, 1, 1].forEach((v) => window.turn(20, v)));
    assert.ok(Math.abs((await value(3)) - 0.6) < 0.011, 'five clicks up: ' + (await value(3)));
    await p.evaluate(() => [127, 125].forEach((v) => window.turn(20, v)));
    assert.ok(Math.abs((await value(3)) - 0.52) < 0.011, 'four clicks down: ' + (await value(3)));
    // A 14-bit knob on macro 4: the fine half moves it between two coarse steps.
    const fine = await learn(4, 21);
    await fine.getByLabel('Knob type').selectOption('fine');
    await p.evaluate(() => (window.turn(21, 64), window.turn(53, 0)));
    const coarse = await value(4);
    await p.evaluate(() => window.turn(53, 127));
    assert.ok(Math.abs(coarse - 0.5) < 0.011 && (await value(4)) >= coarse, 'fine half: ' + coarse + ' then ' + (await value(4)));
    assert.equal(await p.locator('.perf-mappings li').count(), 3, 'the fine half is no knob of its own');
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('.perf-mappings').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/mappings.png' });
    assert.deepEqual(errors, []);
    console.log('modulation smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
