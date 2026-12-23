// An emulated Quest 3 for the XR browser tests: Meta's IWER, installed with
// `npm install --no-save --no-package-lock iwer@2.10.0`, or at EIDOLARIUM_IWER.
const fs = require('node:fs');
const path = require('node:path');

// In the page: an emulated headset 1.6 m up, facing a wall 3 m away.
function emulate(wall) {
  const { XRDevice, metaQuest3 } = window.IWER;
  const device = new XRDevice(metaQuest3, { stereoEnabled: false });
  device.installRuntime({ forceInstall: true });
  const canvas = document.createElement('canvas');
  // Without it the headset has no hit tests, like a device that lacks them.
  if (wall) device.installSEM(class {
    environmentCanvas = canvas;
    trackedPlanes = new Set();
    trackedMeshes = new Set();
    render() {}
    computeHitTestResults(m) {
      const t = (-3 - m[14]) / -m[10];
      return t > 0 ? [new Float32Array([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, m[12] - m[8] * t, m[13] - m[9] * t, -3, 1])] : [];
    }
  });
  device.position.set(0, 1.6, 0);
  const EYE = 1.6;
  const frames = (n = 3) => new Promise((done) => {
    const step = () => (n-- > 0 ? requestAnimationFrame(step) : done());
    step();
  });
  // Points a hand or controller, held at from, at a place in the room. Places
  // are given from the head, as the workspace counts them.
  function aim(to, side = 'right', from = [side === 'left' ? -0.2 : 0.2, -0.3, -0.2]) {
    const kind = device.primaryInputMode === 'hand' ? device.hands : device.controllers;
    const d = to.map((v, i) => v - from[i]);
    const yaw = Math.atan2(-d[0], -d[2]), pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]));
    const [sy, cy, sp, cp] = [Math.sin(yaw / 2), Math.cos(yaw / 2), Math.sin(pitch / 2), Math.cos(pitch / 2)];
    kind[side].position.set(from[0], from[1] + EYE, from[2]);
    kind[side].quaternion.set(cy * sp, sy * cp, -sy * sp, cy * cp);
  }
  const hold = (button, on, side = 'right') => {
    if (device.primaryInputMode !== 'hand') device.controllers[side].updateButtonValue(button === 'select' ? 'trigger' : 'squeeze', on ? 1 : 0);
    else if (button === 'select') device.hands[side].updatePinchValue(on ? 1 : 0);
    else device.hands[side].poseId = on ? 'pinch-middle' : 'open';
  };
  async function tap(to, side) {
    aim(to, side);
    await frames();
    hold('select', true, side);
    await frames();
    hold('select', false, side);
    await frames();
  }
  async function drag(from, to, side) {
    aim(from, side);
    await frames();
    hold('select', true, side);
    await frames();
    aim(to, side);
    await frames();
    hold('select', false, side);
    await frames();
  }
  window.xrDevice = device;
  window.xr = { device, frames, aim, hold, tap, drag };
}

// In the page: where things are in the room, from the modules themselves.
async function helpers() {
  const stage = await import('./xr-stage.js');
  const board = await import('./xr-map-board.js');
  const { panelOnSurface, besidePanel } = await import('./xr-room.js');
  const picture = document.getElementById('program') ?? { width: 16, height: 9 };
  const half = (0.95 * picture.height) / picture.width / 0.87;
  Object.assign(window.xr, {
    half,
    tool: (name, panel = stage.homePanel(), ar = true) => {
      const tools = stage.toolsFor(ar, {});
      return stage.panelPoint(panel, 0.95, half, [(tools.indexOf(name) + 0.5) / tools.length, 0.05]);
    },
    onBoard: (uv, panel = stage.homeControls()) => stage.panelPoint(panel, board.MAP_HALF_WIDTH, board.MAP_HALF_HEIGHT, uv),
    boardUv: board.boardUv,
    onWall: (at) => panelOnSurface([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, ...at, 1], [0, 0, 0], half),
    besidePanel,
    homeControls: stage.homeControls,
    homePanel: stage.homePanel,
  });
}

const enter = async (p, name) => {
  await p.getByRole('button', { name: 'Enter ' + name }).click();
  await p.getByRole('button', { name: 'Exit ' + name }).waitFor();
  await p.evaluate(() => window.xr.frames(30));
};
const leave = (p, name) => p.evaluate((n) => {
  [...document.querySelectorAll('#xr-stage button')].find((b) => b.textContent === 'Exit ' + n).click();
  return window.xr.frames(3);
}, name);

// The script that puts the headset in a page before its own code runs.
function emulator({ wall = true } = {}) {
  const iwer = fs.readFileSync(process.env.EIDOLARIUM_IWER || path.join(__dirname, '../node_modules/iwer/build/iwer.min.js'), 'utf8');
  return iwer + '\n;(' + emulate + ')(' + wall + ');';
}

module.exports = { emulator, enter, helpers, leave };
