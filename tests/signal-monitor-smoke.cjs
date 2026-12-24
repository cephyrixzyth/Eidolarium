// MIDI and OSC monitors: a software MIDI input and real OSC packets show up
// with what each one did. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const oscPort = 20000 + Math.floor(Math.random() * 11000); // Below the ports Linux hands out by itself.

function osc(address, value) {
  const pad = (b) => Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]);
  const parts = [pad(Buffer.from(address)), pad(Buffer.from(value === undefined ? ',' : ',f'))];
  if (value !== undefined) {
    const f = Buffer.alloc(4);
    f.writeFloatBE(value);
    parts.push(f);
  }
  return Buffer.concat(parts);
}

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const sender = dgram.createSocket('udp4');
  try {
    const page = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    const issues = [];
    page.on('pageerror', (e) => issues.push(e.message));
    await page.addInitScript(() => {
      const port = Object.assign(new EventTarget(), {
        type: 'input', id: 'test-pad', name: 'Software pad', state: 'connected',
        async open() {}, async close() {},
      });
      const access = Object.assign(new EventTarget(), { inputs: new Map([[port.id, port]]) });
      Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => access });
      window.sendMidi = (...bytes) => {
        const e = new Event('midimessage');
        Object.defineProperty(e, 'data', { value: Uint8Array.from(bytes) });
        port.dispatchEvent(e);
      };
    });
    await page.goto(url + '#stage');
    await waitForStudio(page);

    // MIDI: learn a fader for Intensity, then watch the monitor.
    await page.locator('#performance-midi .eidolarium-midi > summary').click();
    await page.getByRole('button', { name: 'Connect MIDI', exact: true }).click();
    await page.getByLabel('MIDI input', { exact: true }).selectOption('test-pad');
    await page.getByRole('button', { name: 'Learn Intensity MIDI mapping' }).click();
    await page.evaluate(() => window.sendMidi(0xb0, 7, 10));
    await page.locator('.signal-monitor summary').click();
    // More than the fold window, so the learning move keeps its own line.
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      for (let v = 20; v <= 100; v += 20) window.sendMidi(0xb0, 7, v);
      window.sendMidi(0x99, 36, 90);
      window.sendMidi(0xf8);
    });
    const list = page.locator('.eidolarium-midi .signal-list li');
    await list.filter({ hasText: 'Clock' }).waitFor();
    const midi = await list.allInnerTexts();
    assert.match(midi[0], /Clock[\s\S]*tempo source/);
    assert.match(midi[1], /Note 36 \(C2\) on, velocity 90 · ch 10[\s\S]*not mapped/);
    assert.match(midi[2], /CC 7 = 100 · ch 1 ×5[\s\S]*→ Intensity 79%/, 'fader moves fold into one line');
    assert.match(midi.at(-1), /learned for Intensity/);

    // Mapping presets: save, clear, load back.
    await page.fill('#midi-preset-name', 'Club laptop');
    await page.click('#midi-preset-save');
    assert.equal(await page.inputValue('#midi-preset'), 'Club laptop');
    await page.getByRole('button', { name: 'Clear Intensity MIDI mapping' }).click();
    await page.locator('.midi-mapping', { hasText: 'Intensity' }).getByText('Unassigned').waitFor();
    await page.click('#midi-preset-load');
    await page.locator('.midi-mapping', { hasText: 'Intensity' }).getByText('CC 7 · Ch 1').waitFor();
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.midi.v1')).presets);
    assert.deepEqual(Object.keys(stored), ['Club laptop']);

    // Scene mappings: a preset that binds Motion to CC 8 takes over while this scene is live.
    await page.getByRole('button', { name: 'Learn Motion MIDI mapping' }).click();
    await page.evaluate(() => window.sendMidi(0xb0, 8, 30));
    await page.locator('.midi-mapping', { hasText: 'Motion' }).getByText('CC 8 · Ch 1').waitFor();
    await page.fill('#midi-preset-name', 'Scene drop');
    await page.click('#midi-preset-save');
    await page.getByRole('button', { name: 'Clear Motion MIDI mapping' }).click();
    await page.selectOption('#midi-scene-link', 'Scene drop');
    await page.locator('.midi-mapping', { hasText: 'Motion' }).getByText('CC 8 · Ch 1 · scene').waitFor();
    await page.evaluate(() => window.sendMidi(0xb0, 8, 127));
    await list.filter({ hasText: '→ Motion 100%' }).waitFor();
    const links = await page.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.midi.v1')).sceneLinks);
    assert.equal(Object.values(links)[0], 'Scene drop');
    await page.locator('.scene-card:not(.selected)').first().click();
    await page.locator('.midi-mapping', { hasText: 'Motion' }).getByText('Unassigned').waitFor();
    assert.equal(await page.inputValue('#midi-scene-link'), '');

    // OSC: turn the listener on, send one Eidolarium command and one foreign address.
    await page.goto(url + '#settings');
    await page.locator('#settings-bridge-status .cx-status[data-tone="ok"]').waitFor();
    await page.fill('#setting-bridge-oscPort', String(oscPort));
    await page.press('#setting-bridge-oscPort', 'Tab');
    await page.check('#setting-bridge-oscEnabled');
    await page.locator('#settings-bridge-status .cx-status', { hasText: 'OSC on port ' + oscPort }).waitFor();
    const send = (packet) => new Promise((resolve, reject) =>
      sender.send(packet, oscPort, '127.0.0.1', (error) => (error ? reject(error) : resolve())));
    await send(osc('/live/tempo', 120));
    await send(osc('/eidolarium/macro/1', 0.25));
    await page.locator('.cx-osc-monitor summary').click();
    const rows = page.locator('.cx-osc-monitor .signal-list li');
    await rows.filter({ hasText: '/eidolarium/macro/1' }).waitFor({ timeout: 10000 });
    const oscRows = await rows.allInnerTexts();
    assert.match(oscRows[0], /\/eidolarium\/macro\/1 0\.25[\s\S]*→ macro/);
    assert.match(oscRows[1], /\/live\/tempo 120[\s\S]*not a \/eidolarium address/);
    await page.uncheck('#setting-bridge-oscEnabled');
    assert.deepEqual(issues, []);
    console.log('Signal monitor smoke test passed: MIDI and OSC messages listed with what they did.');
  } finally {
    sender.close();
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
