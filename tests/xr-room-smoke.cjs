// Start the local studio first. Runs the real studio in an emulated Quest 3
// (Meta's IWER, `npm install --no-save iwer@2.10.0`): places the stage on a wall
// and finds it there again, marks the projector's light and drags a corner on
// the wall, works with tracked hands, and does the mapping from the remote page.
// An emulator is not a headset: it proves the WebXR calls, not the feel.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { savedShow, waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const shots = process.env.EIDOLARIUM_SHOTS;
const { emulator, enter, helpers, leave } = require('./xr-emulator.cjs');

const near = (a, b, by, label) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < by, label + ': ' + a + ' instead of ' + b));
const pins = (p) => p.evaluate(() => [...document.querySelectorAll('[data-pin]')].map((pin) => [parseFloat(pin.style.left) / 100, parseFloat(pin.style.top) / 100]));
const shot = async (p, name) => shots && fs.writeFileSync(path.join(shots, name + '.png'), await p.screenshot());
const MARK_WALL = [0.12, 1 - 8.5 / 11], UNDO = [0.88, 1 - 8.5 / 11], TRACE = [0.3, 1 - 8.5 / 11], DONE = [0.5, 0.04];
const LIGHT = [[-1.2, 0.7, -3], [0.2, 0.8, -3], [0.3, -0.3, -3], [-1.1, -0.2, -3]];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.EIDOLARIUM_CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    await context.addInitScript({ content: emulator() });
    const p = await context.newPage();
    p.setDefaultTimeout(process.env.EIDOLARIUM_SHOTS ? 8000 : 30000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    if (shots) p.on('console', (m) => m.type() === 'error' && console.log(m.text()));
    await p.goto(url);
    await waitForStudio(p);
    await p.evaluate(helpers);

    // Place: the stage goes flat on the wall, is remembered, and is there next time.
    await enter(p, 'AR');
    const room = () => p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.xr.room.v1')));
    await p.evaluate(async () => {
      const { tap, tool } = window.xr;
      await tap(tool('Place'));
      await tap([-0.5, 0.2, -3]);
    });
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.xr.room.v1'))?.stage);
    await shot(p, 'placed');
    const placed = (await room()).stage;
    assert.ok(placed.anchor && placed.size === 1);
    await leave(p, 'AR');
    await enter(p, 'AR');
    // Map is pressed where the stage was left, not where a new session starts.
    await p.evaluate(async () => {
      const { tap, tool, onWall } = window.xr;
      await tap(tool('Map', onWall([-0.5, 0.2, -3])));
    });
    await shot(p, 'map');

    // Mark the light, then drag the top left corner to the middle of its quarter.
    await p.evaluate(async ({ LIGHT, MARK_WALL }) => {
      const { tap, onBoard, onWall, besidePanel } = window.xr;
      window.xr.board = besidePanel(onWall([-0.5, 0.2, -3]), 0.95, 0.45);
      await tap(onBoard(MARK_WALL, window.xr.board));
      for (const at of LIGHT) await tap(at);
    }, { LIGHT, MARK_WALL });
    await shot(p, 'marked');
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.xr.room.v1'))?.walls[0]);
    near((await pins(p))[0], [0, 0], 0.001, 'the corner before');
    const target = await p.evaluate(async (LIGHT) => {
      const { litWall } = await import('./xr-room.js');
      const to = litWall(LIGHT).worldOf([0.2, 0.25]);
      await window.xr.drag(LIGHT[0], to);
      return to;
    }, LIGHT);
    await shot(p, 'dragged');
    near((await pins(p))[0], [0.2, 0.25], 0.005, 'the corner follows the hand on the wall');

    // Undo on the panel is the studio's own mapping undo.
    await p.evaluate((uv) => window.xr.tap(window.xr.onBoard(uv, window.xr.board)), UNDO);
    near((await pins(p))[0], [0, 0], 0.001, 'one undo step');

    // A new surface traced on the wall, closed on its first corner; undo takes it away.
    const surfaces = () => p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).projection.outputs[0].surfaces ?? []);
    const corners = [[0.3, 0.3], [0.6, 0.25], [0.65, 0.6], [0.3, 0.55]];
    await p.evaluate(async ({ LIGHT, corners, TRACE }) => {
      const { litWall } = await import('./xr-room.js');
      const { tap, onBoard, board } = window.xr, wall = litWall(LIGHT);
      await tap(onBoard(TRACE, board));
      for (const c of corners) await tap(wall.worldOf(c));
    }, { LIGHT, corners, TRACE });
    await shot(p, 'tracing');
    await p.evaluate(async ({ LIGHT, corners }) => {
      const { litWall } = await import('./xr-room.js');
      await window.xr.tap(litWall(LIGHT).worldOf(corners[0]));
    }, { LIGHT, corners });
    await shot(p, 'traced');
    await savedShow(p);
    const [made, ...none] = await surfaces();
    assert.equal(none.length, 0);
    assert.equal(made.shape, 'quad');
    made.corners.forEach((c, i) => near(c, corners[i], 0.01, 'a traced corner'));
    await p.evaluate((uv) => window.xr.tap(window.xr.onBoard(uv, window.xr.board)), UNDO);
    await savedShow(p);
    assert.equal((await surfaces()).length, 0, 'one undo step');
    near((await pins(p))[0], [0, 0], 0.001, 'nothing else changed');

    // Grip cancels a drag that is under way.
    await p.evaluate(async ({ LIGHT, target }) => {
      const { aim, hold, frames } = window.xr;
      aim(LIGHT[0]);
      await frames();
      hold('select', true);
      await frames();
      aim(target);
      await frames();
      window.xrMid = parseFloat(document.querySelector('[data-pin]').style.left);
      hold('squeeze', true);
      await frames();
      hold('squeeze', false);
      hold('select', false);
      await frames();
    }, { LIGHT, target });
    assert.ok((await p.evaluate(() => window.xrMid)) > 15, 'the corner was moving');
    near((await pins(p))[0], [0, 0], 0.001, 'grip puts it back');
    await leave(p, 'AR');

    // The marks survive a new session, and hands do the same with a pinch.
    await p.evaluate(() => { window.xr.device.primaryInputMode = 'hand'; });
    await enter(p, 'AR');
    await p.evaluate(async ({ LIGHT, target }) => {
      const { tap, drag, tool, onWall } = window.xr;
      await tap(tool('Map', onWall([-0.5, 0.2, -3])));
      await drag(LIGHT[0], target);
    }, { LIGHT, target });
    await shot(p, 'hands');
    near((await pins(p))[0], [0.2, 0.25], 0.02, 'a pinch drags the corner on the remembered wall');
    await leave(p, 'AR');

    // A middle finger pinch carries the stage, the other hand sizes it, and the
    // remembered placement keeps the new size.
    await enter(p, 'AR');
    await p.evaluate(async () => {
      const { aim, hold, frames } = window.xr;
      const at = { left: [-1.1, 0.2, -2.99], right: [0.1, 0.2, -2.99] };
      for (const side of ['left', 'right']) {
        hold('squeeze', false, side);
        aim(at[side], side);
      }
      await frames();
      hold('squeeze', true, 'left');
      await frames();
      hold('squeeze', true, 'right');
      await frames();
      aim(at.left, 'left', [-0.3, -0.3, -0.2]);
      aim(at.right, 'right', [0.3, -0.3, -0.2]);
      await frames(5);
    });
    await shot(p, 'resized');
    await p.evaluate(async () => {
      window.xr.hold('squeeze', false, 'left');
      window.xr.hold('squeeze', false, 'right');
      await window.xr.frames(5);
    });
    near([(await room()).stage.size], [1.5], 0.1, 'hands half as far apart again');
    await leave(p, 'AR');

    // VR has no real wall: the panel alone moves the corner.
    await enter(p, 'VR');
    await p.evaluate(async () => {
      const { tap, drag, tool, onBoard, boardUv, homePanel } = window.xr;
      window.xr.hold('squeeze', false, 'left');
      await tap(tool('Map', homePanel(), false));
      await drag(onBoard(boardUv([0.2, 0.25])), onBoard(boardUv([0.1, 0.1])));
    });
    await shot(p, 'vr');
    near((await pins(p))[0], [0.1, 0.1], 0.02, 'dragged on the panel in VR');
    await p.evaluate((uv) => window.xr.tap(window.xr.onBoard(uv)), DONE);
    await leave(p, 'VR');
    assert.deepEqual(errors, []);
    console.log('Emulated headset: stage placed and remembered, wall marked, corner dragged with controller and hand, undone and cancelled.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
