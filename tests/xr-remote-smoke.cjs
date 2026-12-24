// A headset on the remote page runs and maps a studio on another computer.
// Starts its own launcher. The emulated headset here has no hit tests, so this
// also covers the way round them: the stage floats where it is put, and the wall
// to mark is the plane the program panel is on.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const { emulator, enter, helpers, leave } = require('./xr-emulator.cjs');

const root = path.resolve(__dirname, '..');
const python = ['python3', 'python', 'py'].find((cmd) => spawnSync(cmd, ['--version'], { timeout: 3000 }).status === 0);
const port = 21000 + Math.floor(Math.random() * 11000); // Below the ports Linux hands out by itself.
const shots = process.env.EIDOLARIUM_SHOTS;

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-xr-'));
  const server = spawn(python, ['launch.py', '--no-browser', '--port', String(port)], { cwd: root, env: { ...process.env, EIDOLARIUM_DATA: data } });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
      server.stdout.on('data', (d) => String(d).includes('ready') && (clearTimeout(timer), resolve()));
      server.on('exit', (code) => reject(new Error('server exited ' + code)));
    });
    browser = await chromium.launch({
      executablePath: process.env.EIDOLARIUM_CHROME || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
    });
    const errors = [];
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    if (shots) p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`http://127.0.0.1:${port}/#stage`);
    await waitForStudio(p);
    await p.goto(`http://127.0.0.1:${port}/#settings`);
    await p.locator('#settings-bridge-status .cx-status[data-tone="ok"]').waitFor();
    await p.fill('#setting-bridge-remotePort', String(port + 1));
    await p.press('#setting-bridge-remotePort', 'Tab');
    await p.check('#setting-bridge-remoteEnabled');
    await p.locator('.cx-pin').first().waitFor();
    const pin = await p.evaluate(async () => (await (await fetch('/api/info')).json()).pin);
    const corner = () => p.evaluate(() => {
      const pin = document.querySelector('[data-pin]');
      return [parseFloat(pin.style.left) / 100, parseFloat(pin.style.top) / 100];
    });
    const cornerAt = ([x, y]) => p.waitForFunction(([a, b]) => {
      const pin = document.querySelector('[data-pin]');
      return Math.abs(parseFloat(pin.style.left) / 100 - a) < 0.02 && Math.abs(parseFloat(pin.style.top) / 100 - b) < 0.02;
    }, [x, y], { polling: 100 });

    const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    await context.addInitScript({ content: emulator({ wall: false }) });
    const r = await context.newPage();
    r.on('pageerror', (e) => errors.push('remote: ' + e.message));
    await r.goto(`http://127.0.0.1:${port + 1}/`);
    await r.fill('#pin', pin);
    await r.click('#login button');
    await r.locator('#xr-section').waitFor();
    await r.evaluate(helpers);
    await enter(r, 'AR');

    // Cues and macros go to the studio.
    const cue = await p.textContent('#cue-status');
    await r.evaluate(() => window.xr.tap(window.xr.tool('Go')));
    await p.waitForFunction((b) => document.getElementById('cue-status').textContent !== b, cue, { polling: 100 });

    // Nothing to hit: the stage floats 1.8 m along the ray, then holds the wall.
    await r.evaluate(async () => {
      const { tap, tool, homeControls, onBoard } = window.xr;
      await tap(tool('Map'));
      await tap(onBoard([0.12, 1 - 8.5 / 11], homeControls()));
    });
    if (shots) await r.screenshot({ path: path.join(shots, 'remote-marking.png') });
    const LIGHT = [[-0.8, 0.5, -2.2], [0.6, 0.5, -2.2], [0.6, -0.3, -2.2], [-0.8, -0.3, -2.2]];
    await r.evaluate(async (LIGHT) => {
      for (const at of LIGHT) await window.xr.tap(at);
      await window.xr.drag(LIGHT[0], [-0.8 + 1.4 * 0.3, 0.5 - 0.8 * 0.2, -2.2]);
    }, LIGHT);
    await cornerAt([0.3, 0.2]);
    if (shots) await r.screenshot({ path: path.join(shots, 'remote-mapped.png') });

    // While marking, the projector shows the plain test grid over its whole light,
    // and its own warp comes back when marking stops.
    const [out] = await Promise.all([p.waitForEvent('popup'), p.evaluate(() => document.getElementById('open-output').click())]);
    const warped = (on) => out.waitForFunction((want) => {
      const t = document.getElementById('mapped-frame')?.style.transform || '';
      const m = t && new DOMMatrix(t);
      return m && (Math.abs(m.m11 - 1) + Math.abs(m.m22 - 1) + Math.abs(m.m41) + Math.abs(m.m42) > 0.01) === want;
    }, on, { polling: 100 });
    await warped(true);
    const MARK = [0.12, 1 - 8.5 / 11];
    await r.evaluate((uv) => window.xr.tap(window.xr.onBoard(uv)), MARK);
    await warped(false);
    await r.evaluate((uv) => window.xr.tap(window.xr.onBoard(uv)), MARK);
    await warped(true);
    await out.close();

    // Undo there is the studio's own undo.
    await r.evaluate(() => window.xr.tap(window.xr.onBoard([0.88, 1 - 8.5 / 11])));
    await cornerAt([0, 0]);
    assert.deepEqual((await corner()).map(Math.round), [0, 0]);
    // A new surface, its corners tapped on the panel's own picture.
    await r.evaluate(async () => {
      const { tap, onBoard, boardUv } = window.xr;
      await tap(onBoard([0.3, 1 - 8.5 / 11]));
      for (const at of [[0.3, 0.3], [0.7, 0.3], [0.8, 0.6], [0.5, 0.8], [0.2, 0.6], [0.3, 0.3]]) await tap(onBoard(boardUv(at)));
    });
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).projection.outputs[0].surfaces?.[0]?.path?.length === 5, null, { polling: 100 });
    if (shots) await r.screenshot({ path: path.join(shots, 'remote-traced.png') });
    await leave(r, 'AR');
    assert.deepEqual(errors, []);
    console.log('Remote headset: took a cue, marked the wall without hit tests, moved a corner of the studio on the other page and undid it.');
  } finally {
    await browser?.close();
    server.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
