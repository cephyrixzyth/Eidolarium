// USB controls: a stand-in Arduino with Firmata and a stand-in controller
// move the studio. Works on a plain web server too.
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
    await p.addInitScript(() => {
      const port = {
        sent: [],
        getInfo: () => ({ usbVendorId: 0x2341, usbProductId: 0x43 }),
        async open() {
          port.readable = new ReadableStream({ start: (c) => (port.say = (...b) => c.enqueue(Uint8Array.from(b))) });
          port.writable = new WritableStream({ write: (b) => void port.sent.push(...b) });
        },
        async close() {},
      };
      const serial = Object.assign(new EventTarget(), { requestPort: async () => port, getPorts: async () => [] });
      const pedal = Object.assign(new EventTarget(), {
        productName: 'Test pedal', opened: false, async open() {}, async close() {}, async forget() {},
        collections: [{ children: [], inputReports: [{ reportId: 0, items: [{ usages: [0x10036], reportSize: 8, reportCount: 1, logicalMinimum: 0, logicalMaximum: 255 }] }] }],
      });
      const hid = Object.assign(new EventTarget(), { requestDevice: async () => [pedal], getDevices: async () => [] });
      Object.defineProperty(navigator, 'serial', { value: serial });
      Object.defineProperty(navigator, 'hid', { value: hid });
      Object.assign(window, { port, press: (v) => pedal.dispatchEvent(Object.assign(new Event('inputreport'), { reportId: 0, data: new DataView(Uint8Array.of(v).buffer) })) });
    });
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#settings'));
    const box = p.locator('#settings-desk-control');
    await box.locator('#usb-board').click();
    await p.evaluate(() => port.say(0xf9, 2, 5));
    await p.waitForFunction(() => port.sent.includes(0xf4));
    await p.evaluate(() => port.say(0xe0, 0, 0));
    await box.locator('#desk-add-usb').click();
    const first = box.locator('#desk-rows .cx-fixture').first();
    await first.locator('label').filter({ hasText: 'Moves' }).locator('select').selectOption('look.dimmer');
    // Learn takes the knob that turns.
    await p.evaluate(() => port.say(0xe3, 0, 0));
    await first.getByRole('button', { name: 'Learn' }).click();
    await p.evaluate(() => port.say(0xe3, 0x7f, 0x07));
    await p.waitForFunction(() => document.querySelector('#desk-rows select')?.value === 'A3');
    const dimmer = () => p.evaluate(() => Number(document.querySelector('#master-dimmer').value) / Number(document.querySelector('#master-dimmer').max));
    await p.evaluate(() => port.say(0xe3, 0, 2));
    await p.waitForTimeout(300);
    assert.ok(Math.abs((await dimmer()) - 0.25) < 0.02, 'the knob moves the dimmer: ' + (await dimmer()));

    await box.locator('#usb-hid').click();
    await p.evaluate(() => press(255));
    await box.locator('#desk-add-usb').click();
    const second = box.locator('#desk-rows .cx-fixture').nth(1);
    await second.locator('select').first().selectOption('Test pedal: Slider');
    await second.locator('label').filter({ hasText: 'Moves' }).locator('select').selectOption('look.dimmer');
    await p.evaluate(() => press(128));
    await p.waitForTimeout(300);
    assert.ok(Math.abs((await dimmer()) - 0.5) < 0.02, 'the pedal moves the dimmer');
    assert.match(await box.locator('#usb-inputs-status').textContent(), /The board is connected\. Connected: Test pedal\./);
    if (process.env.EIDOLARIUM_SHOTS) await box.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/usb-inputs.png' });
    await box.locator('#usb-board').click();
    await box.getByRole('button', { name: 'Remove Test pedal' }).click();
    await p.waitForFunction(() => document.querySelector('#usb-inputs-status').textContent === '');
    assert.deepEqual(errors, []);
    console.log('usb inputs smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
