// Controller pages: one knob drives another control on each page, pads change
// the page, a page comes up with a page of the studio, and a mapping follows
// the chosen clip layer. A stand-in controller sends the MIDI.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => {
      const port = Object.assign(new EventTarget(), { type: 'input', id: 'knobs', name: 'Knobs', state: 'connected', open: async () => {}, close: async () => {} });
      window.sent = [];
      const out = { type: 'output', id: 'lights', name: 'Knobs', state: 'connected', send: (bytes) => window.sent.push([...bytes].join(' ')) };
      const access = Object.assign(new EventTarget(), { inputs: new Map([['knobs', port]]), outputs: new Map([['lights', out]]) });
      navigator.requestMIDIAccess = async () => access;
      window.midi = (...data) => port.dispatchEvent(Object.assign(new Event('midimessage'), { data: new Uint8Array(data) }));
    });
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const midi = (...data) => p.evaluate((d) => window.midi(...d), data);
    const knob = async (from, to) => {
      for (let v = from; v !== to; v += Math.sign(to - from)) await midi(0xb0, 20, v);
      await midi(0xb0, 20, to);
    };
    const value = async (id) => Math.round(Number(await p.inputValue('#' + id)) * 100);
    const near = (got, want, what = '') => assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= 1), what + ' ' + got + ', not ' + want);
    const learn = async (id, ...data) => {
      await p.click('#learn-toggle');
      await p.locator('#' + id).click({ force: true });
      await midi(...data);
      await p.click('#learn-toggle');
    };
    await learn('macro-1', 0xb0, 20, 0);
    await learn('strobe-toggle', 0x90, 40, 127);
    await p.click('#map-page-add');
    assert.equal(await p.locator('.perf-mappings li').count(), 0, 'the new page is empty');
    await learn('macro-2', 0xb0, 20, 0);
    // Pads for the pages count everywhere.
    await learn('map-page-1', 0x90, 36, 127);
    await learn('map-page-2', 0x90, 37, 127);
    await knob(0, 100);
    near([await value('macro-1'), await value('macro-2')], [0, 79], 'page 2 has the knob');
    await midi(0x90, 36, 127);
    assert.equal(await p.getAttribute('#map-page-1', 'aria-pressed'), 'true');
    assert.equal(await p.locator('.perf-mappings li').count(), 4);
    // The knob stands at 100: on page 1 it waits until it is back at the macro's 0.
    await knob(100, 60);
    assert.equal(await value('macro-1'), 0, 'no jump');
    await knob(60, 0);
    await knob(0, 50);
    near([await value('macro-1'), await value('macro-2')], [39, 79]);
    // A pad that is lit goes dark on a page that has no use for it.
    await midi(0x90, 40, 127);
    await p.waitForFunction(() => window.sent.includes('144 40 127'));
    await p.keyboard.press('Shift+KeyK');
    await p.waitForFunction(() => window.sent.at(-1) === '144 40 0' || window.sent.includes('144 40 0'));
    assert.equal(await p.getAttribute('#map-page-2', 'aria-pressed'), 'true');
    assert.equal(await p.getAttribute('#strobe-toggle', 'aria-pressed'), 'true', 'the strobe itself stays on');
    await p.click('#strobe-toggle');

    // Page 1 comes up with the Cue list.
    await midi(0x90, 36, 127);
    await p.getByLabel('Studio page that brings up this controller page').selectOption('cues');
    await p.getByLabel('Name of this controller page').fill('Cues');
    await p.getByLabel('Name of this controller page').press('Tab');
    await midi(0x90, 37, 127);
    await p.evaluate(() => (location.hash = '#cues'));
    await p.waitForFunction(() => document.querySelector('#map-page-1').getAttribute('aria-pressed') === 'true');
    await p.evaluate(() => (location.hash = '#stage'));

    // One fader for whichever clip layer is chosen.
    await midi(0x90, 37, 127);
    await learn('clip-opacity-1', 0xb0, 20, 0);
    const row = p.locator('.perf-mappings li', { hasText: 'Layer 1 opacity' });
    await row.locator('.perf-shape-toggle').click();
    await row.getByLabel('Follow the chosen clip layer').check();
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('.perf-mappings').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/controller-pages.png' });
    await p.locator('.clip-row[data-layer="2"] .clip-layer-name').click();
    await knob(127, 64);
    await p.waitForTimeout(100);
    near([await value('clip-opacity-1'), await value('clip-opacity-2')], [100, 50]);
    await p.locator('body').click({ position: { x: 640, y: 5 } });
    await p.keyboard.press('Shift+KeyJ');
    assert.equal(await p.locator('.clip-row.chosen-layer').getAttribute('data-layer'), '3');
    await knob(127, 32);
    near([await value('clip-opacity-2'), await value('clip-opacity-3')], [50, 25]);

    // Kept after a reload, and gone with the page.
    await p.waitForTimeout(500);
    await p.reload();
    await waitForStudio(p);
    assert.deepEqual(await p.locator('.perf-map-page').allTextContents(), ['Cues', 'Page 2']);
    await p.click('#map-page-2');
    await p.getByRole('button', { name: 'Remove page' }).click();
    assert.equal(await p.locator('.perf-map-page').count(), 0);
    assert.equal(await p.locator('.perf-mappings li', { hasText: 'Macro 1' }).count(), 1);
    assert.deepEqual(errors, []);
    console.log('controller pages smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
