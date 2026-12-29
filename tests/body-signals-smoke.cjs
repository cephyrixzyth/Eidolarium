// Heartbeat and brain waves: a stand-in chest strap, a stand-in headband and a
// drawn fingertip on the camera give live data, and the heart sets the tempo.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => {
      window.sent = [];
      const make = (name, has) => {
        const parts = {};
        const device = Object.assign(new EventTarget(), { name });
        const service = {
          async getCharacteristic(id) {
            if (!has(id)) throw new DOMException('None', 'NotFoundError');
            return (parts[id] ||= Object.assign(new EventTarget(), { async startNotifications() {}, async writeValue(b) { sent.push(String.fromCharCode(...b.slice(1, -1))); } }));
          },
        };
        device.gatt = {
          connected: false,
          async connect() {
            device.gatt.connected = true;
            return { getPrimaryService: async () => service };
          },
          disconnect() {
            device.gatt.connected = false;
            device.dispatchEvent(new Event('gattserverdisconnected'));
          },
        };
        device.say = (id, bytes) => parts[id] && ((parts[id].value = new DataView(Uint8Array.from(bytes).buffer)), parts[id].dispatchEvent(new Event('characteristicvaluechanged')));
        return device;
      };
      const strap = make('Test strap', () => true),
        muse = make('Muse-1234', (id) => !id.startsWith('273e0010'));
      Object.assign(window, { strap, muse });
      setInterval(() => strap.gatt.connected && strap.say('heart_rate_measurement', [0x16, 96, 0x80, 0x02]), 500);
      let n = 0;
      setInterval(() => {
        if (!muse.gatt.connected) return;
        const bytes = [0, 0];
        for (let i = 0; i < 12; i += 2) {
          const [a, b] = [n + i, n + i + 1].map((k) => 2048 + Math.round(40 * Math.sin((k / 256) * 2 * Math.PI * 10)));
          bytes.push(a >> 4, ((a & 15) << 4) | (b >> 8), b & 255);
        }
        n += 12;
        for (const k of [3, 4, 5, 6]) muse.say('273e000' + k + '-4c4d-454d-96be-f03bac821358', bytes);
      }, 20);
      Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async (o) => (o.filters[0].services[0] === 'heart_rate' ? strap : muse) } });
      // A fingertip before a light: red, a little darker at each beat, 80 times a minute.
      navigator.mediaDevices.getUserMedia = async () => {
        const c = Object.assign(document.createElement('canvas'), { width: 160, height: 120 }),
          k = c.getContext('2d');
        setInterval(() => {
          const phase = (performance.now() / 750) % 1;
          k.fillStyle = 'rgb(' + Math.round(200 - 12 * Math.exp(-(((phase - 0.3) / 0.1) ** 2))) + ',50,30)';
          k.fillRect(0, 0, 160, 120);
        }, 33);
        return c.captureStream(30);
      };
    });
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const panel = p.locator('#data-panel');
    const value = (name) => panel.locator('.data-row[data-name="' + name + '"] .data-value');
    const addBody = async () => {
      await panel.locator('#data-kind').selectOption('body');
      await panel.locator('#data-add').click();
    };
    const until = async (name, ok) => {
      for (let i = 0; i < 150; i++) {
        const t = await value(name).textContent();
        if (ok(t)) return t;
        await p.waitForTimeout(100);
      }
      assert.fail(name + ' stayed at ' + (await value(name).textContent()));
    };
    await panel.scrollIntoViewIfNeeded();
    await addBody();
    await until('heart', (t) => t.includes('Nothing is connected'));
    await panel.locator('#body-connect').click();
    await until('heart', (t) => t === '96');
    await panel.locator('#body-tempo').check();
    await p.waitForFunction(() => /"tempo\.bpm":96\b/.test(JSON.stringify(Object.values(localStorage)).replaceAll('\\"', '"')));
    // The same strap gives each beat, counted.
    await panel.getByLabel('Reading').selectOption('beat');
    await until('heart', (t) => Number(t) > 3);

    await addBody();
    await panel.getByLabel('Reading').selectOption('alpha');
    assert.equal(await panel.locator('#body-device').inputValue(), 'muse');
    await panel.locator('#body-connect').click();
    await until('heart_2', (t) => Number(t) > 80);
    assert.deepEqual(await p.evaluate(() => sent), ['h', 'p21', 's', 'd']);
    if (process.env.SHOT) await panel.screenshot({ path: process.env.SHOT + '-body.png' });

    await addBody();
    await panel.locator('#body-who').selectOption('2');
    await panel.locator('#body-device').selectOption('finger');
    await panel.locator('#body-connect').click();
    await until('heart_3', (t) => Number(t) >= 74 && Number(t) <= 86);
    await panel.getByRole('button', { name: /Disconnect Muse-1234/ }).click();
    await until('heart_2', (t) => t.includes('Nothing is connected'));
    assert.ok((await p.evaluate(() => sent)).at(-1) === 'h');
    assert.deepEqual(errors, []);
    console.log('body signals smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
