// Lights: a pattern over a strip, USB output through a stand-in serial port, the
// channel monitor, and lights from CSV, GDTF and MVR files.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

const GDTF = `<GDTF><FixtureType Name="Beam" LongName="Test Beam"><DMXModes><DMXMode Name="Basic"><DMXChannels>
<DMXChannel Offset="1,2"><LogicalChannel Attribute="Pan"><ChannelFunction Default="32768/2"/></LogicalChannel></DMXChannel>
<DMXChannel Offset="3"><LogicalChannel Attribute="Shutter1"><ChannelFunction Default="0/1"><ChannelSet Name="Closed" DMXFrom="0/1"/><ChannelSet Name="Open" DMXFrom="20/1"/></ChannelFunction></LogicalChannel></DMXChannel>
<DMXChannel Offset="4,5"><LogicalChannel Attribute="Dimmer"/></DMXChannel>
<DMXChannel Offset="6"><LogicalChannel Attribute="ColorAdd_R"/></DMXChannel>
<DMXChannel Offset="8"><LogicalChannel Attribute="Zoom"><ChannelFunction Default="77/1"/></LogicalChannel></DMXChannel>
</DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>`;
const light = (name, address, x, spec = 'Test Beam') => `<Fixture name="${name}"><Matrix>{1,0,0}{0,1,0}{0,0,1}{${x},0,4000}</Matrix><GDTFSpec>${spec}.gdtf</GDTFSpec><GDTFMode>Basic</GDTFMode><Addresses><Address break="0">${address}</Address></Addresses></Fixture>`;
const MVR = `<GeneralSceneDescription><Scene><Layers><Layer><ChildList>${light('Left', 1, -3000)}${light('Right', '2.33', 3000)}${light('Odd', 600, 0, 'Missing')}</ChildList></Layer></Layers></Scene></GeneralSceneDescription>`;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1340, height: 1000 }, acceptDownloads: true });
    await context.addInitScript(() => {
      window.usbFrames = [];
      const port = {
        open: async (o) => (window.usbOpened = o),
        close: async () => {},
        writable: { getWriter: () => ({ write: async (b) => window.usbFrames.push([...b]), releaseLock() {} }) },
      };
      Object.defineProperty(navigator, 'serial', { value: { requestPort: async () => port, getPorts: async () => [port], addEventListener() {} } });
    });
    const p = await context.newPage();
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#settings'));
    const box = p.locator('#settings-fixtures');
    await box.getByRole('button', { name: 'Add LED strip' }).click();
    const field = (scope, name) => scope.locator('label').filter({ hasText: name }).locator('input,select').first();
    await field(box, /^Pixels/).fill('10');
    await field(box, /^Pixels/).press('Tab');
    await field(box, 'Layout').selectOption('snake');
    await field(box, 'Pixels per row').fill('5');
    await field(box, 'Pixels per row').press('Tab');

    // One colour over the strip, out of the USB port as Adalight.
    await box.locator('#light-patterns summary').click();
    await box.locator('#pattern-add').click();
    const pattern = box.locator('#light-patterns .cx-fixture');
    await pattern.locator('select').first().selectOption('solid');
    await pattern.locator('input[type=color]').first().fill('#0a64c8');
    await box.locator('#usb-lights summary').click();
    await field(box.locator('#usb-lights'), 'Device').selectOption('adalight');
    await box.locator('#usb-lights-connect').click();
    await p.waitForFunction(() => window.usbFrames.some((f) => f.length === 36 && f[6] === 10 && f[7] === 100 && f[35] === 200));
    assert.deepEqual(await p.evaluate(() => [window.usbOpened.baudRate, window.usbFrames.at(-1).slice(0, 6)]), [115200, [65, 100, 97, 0, 9, 0 ^ 9 ^ 0x55]]);
    await box.locator('#dmx-monitor summary').click();
    await box.locator('#dmx-monitor canvas').scrollIntoViewIfNeeded();
    const cell = await box.locator('#dmx-monitor canvas').boundingBox();
    await p.mouse.move(cell.x + (cell.width * 2.5) / 32, cell.y + cell.height / 32);
    await p.waitForFunction(() => /Channel 3: 200 \(78%\)/.test(document.querySelector('#dmx-monitor').textContent));
    if (process.env.EIDOLARIUM_SHOTS) await box.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/lights.png' });
    // Held patterns run only while the button is down.
    await pattern.getByRole('button', { name: 'Pattern 1 on' }).click();
    const running = () => p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.light-patterns.v1'))[0].on);
    assert.equal(await running(), false);
    const hold = await pattern.getByRole('button', { name: 'Hold' }).boundingBox();
    await p.mouse.move(hold.x + 5, hold.y + 5);
    await p.mouse.down();
    assert.equal(await running(), true);
    await p.mouse.up();
    assert.equal(await running(), false);

    // A camera finds the LEDs: it films a canvas on which the USB frames light a zigzag.
    await p.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 360;
      const g = c.getContext('2d');
      const draw = () => {
        const f = window.usbFrames.at(-1).slice(6);
        g.fillStyle = '#111';
        g.fillRect(0, 0, 640, 360);
        for (let i = 0; i < 10; i++) {
          g.fillStyle = 'rgb(' + f.slice(i * 3, i * 3 + 3) + ')';
          g.fillRect(100 + i * 44, i % 2 ? 280 : 80, 10, 10);
        }
        requestAnimationFrame(draw);
      };
      draw();
      navigator.mediaDevices.getUserMedia = async () => c.captureStream(30);
    });
    await box.locator('#led-files summary').click();
    await field(box.locator('#led-files'), 'Fit').selectOption('fill');
    await box.locator('#led-map-start').click();
    await p.waitForFunction(() => /Found 10 of 10 LEDs/.test(document.querySelector('#led-map-status').textContent), null, { timeout: 30000 });
    const points = (await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.dmx-fixtures.v1'))[0])).points;
    points.forEach(([x, y], i) => assert.ok(Math.abs(x - (0.02 + (0.96 * i) / 9)) < 0.01 && Math.abs(y - (i % 2 ? 0.98 : 0.02)) < 0.01, 'LED ' + i + ' at ' + x + ', ' + y));
    const [map] = await Promise.all([p.waitForEvent('download'), box.locator('#pixel-map-save').click()]);
    const mapText = fs.readFileSync(await map.path(), 'utf8');
    assert.equal(mapText.trim().split('\r\n').length, 11);
    await p.setInputFiles('#pixel-map-file', { name: 'map.csv', mimeType: 'text/csv', buffer: Buffer.from('x,y\n0,0\n0.5,0.5\n1,1\n') });
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.dmx-fixtures.v1'))[0].count === 3);
    await p.setInputFiles('#pixel-map-file', { name: 'map.csv', mimeType: 'text/csv', buffer: Buffer.from(mapText) });
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.dmx-fixtures.v1'))[0].count === 10);
    await field(box, 'Layout').selectOption('snake');
    await field(box, 'Pixels per row').fill('5');
    await field(box, 'Pixels per row').press('Tab');
    // A GIF for a matrix, read back by the browser.
    await field(box.locator('#led-files'), 'Seconds').fill('1');
    const [gif] = await Promise.all([p.waitForEvent('download'), box.locator('#gif-record').click()]);
    const size = await p.evaluate(async (bytes) => {
      const d = new ImageDecoder({ data: new Uint8Array(bytes), type: 'image/gif' });
      await d.tracks.ready;
      const { image } = await d.decode({ frameIndex: 5 });
      return [image.codedWidth, image.codedHeight, d.tracks.selectedTrack.frameCount];
    }, [...fs.readFileSync(await gif.path())]);
    assert.deepEqual(size, [32, 32, 17]);

    // Files.
    const [file] = await Promise.all([p.waitForEvent('download'), box.locator('#patch-export').click()]);
    const csv = fs.readFileSync(await file.path(), 'utf8');
    assert.match(csv, /strip,0,1,10,,rgb,snake,5,/);
    const zips = await p.evaluate(async ([gdtf, mvr]) => {
      const { writeZip } = await import('./show-package.js');
      const one = await writeZip([{ name: 'description.xml', data: gdtf }]);
      const rig = await writeZip([{ name: 'GeneralSceneDescription.xml', data: mvr }, { name: 'Test Beam.gdtf', data: one }]);
      return Promise.all([one, rig].map(async (b) => [...new Uint8Array(await b.arrayBuffer())]));
    }, [GDTF, MVR]);
    await p.setInputFiles('#fixture-file', { name: 'beam.gdtf', mimeType: 'application/octet-stream', buffer: Buffer.from(zips[0]) });
    await box.locator('#fixture-modes').getByRole('button', { name: 'Add' }).click();
    await p.setInputFiles('#fixture-file', { name: 'rig.mvr', mimeType: 'application/octet-stream', buffer: Buffer.from(zips[1]) });
    await p.waitForFunction(() => /Added 3 lights\. Missing was added as RGB/.test(document.querySelector('#notice').textContent));
    const rig = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.dmx-fixtures.v1')));
    assert.deepEqual(rig[1].channels.map((c) => c.role + (c.value ?? '')), ['pan', 'panFine', 'fixed20', 'dimmer', 'dimmerFine', 'red', 'fixed0', 'fixed77']);
    assert.equal(rig[1].address, 31, 'after the strip');
    assert.deepEqual(rig.slice(2).map((f) => [f.name, f.type, f.universe, f.address, Math.round(f.x * 100)]), [['Left', 'custom', 0, 1, 5], ['Right', 'custom', 1, 33, 95], ['Odd', 'rgb', 1, 88, 50]]);
    assert.deepEqual(errors, []);
    console.log('lights smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
