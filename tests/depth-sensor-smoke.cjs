// A stand-in OpenNI sensor as live video: found, shown, the room learned, and chosen for a
// camera layer. Needs gcc; starts its own launcher.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { waitForStudio } = require('./readiness.cjs');
const port = 21000 + Math.floor(Math.random() * 9000);
const url = 'http://127.0.0.1:' + port + '/';

async function test() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-depth-'));
  const library = path.join(data, 'fake.so');
  const box = path.join(data, 'box');
  execFileSync('gcc', ['-shared', '-fPIC', '-w', '-o', library, path.join(__dirname, 'fixtures/fake-openni.c')]);
  const launcher = spawn(process.env.PYTHON || 'python3', ['launch.py', '--no-browser', '--port', String(port)], { cwd: path.join(__dirname, '..'), env: { ...process.env, EIDOLARIUM_DATA: data, EIDOLARIUM_OPENNI_LIBRARY: library, FAKE_BOX: box }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const browser = await chromium.launch({ executablePath: process.env.EIDOLARIUM_CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    p.setDefaultTimeout(15000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.goto(url + '#settings');
    await p.locator('#settings-bridge-status .cx-status[data-tone="ok"]').waitFor();
    const panel = p.locator('#settings-depth-sensors');
    await panel.scrollIntoViewIfNeeded();
    await panel.locator('#depth-status', { hasText: 'Found 1 sensor.' }).waitFor();
    assert.match(await panel.locator('#depth-makers').innerText(), /RealSense: Needs pip install pyrealsense2/);
    await panel.getByRole('button', { name: 'Show its picture' }).click();
    await panel.locator('#depth-view').waitFor();
    // The wall alone is grey, before the room is learned and the box appears.
    await panel.locator('#depth-look').selectOption('shape');
    await panel.locator('#depth-smooth').fill('0');
    await panel.getByRole('button', { name: 'Learn the empty room' }).click();
    await panel.getByRole('button', { name: 'Forget the room' }).waitFor();
    const sample = () => p.evaluate(() => {
      const v = document.getElementById('depth-view'), g = new OffscreenCanvas(64, 48).getContext('2d');
      g.drawImage(v, 0, 0, 64, 48);
      // Mirrored: the box on the sensor's left stands on the right.
      return [g.getImageData(56, 30, 1, 1).data[0], g.getImageData(20, 30, 1, 1).data[0]];
    });
    await p.waitForTimeout(300);
    assert.ok((await sample()).every((v) => v < 20), 'the empty room is black');
    fs.writeFileSync(box, '');
    await p.waitForTimeout(700);
    const [near, wall] = await sample();
    assert.ok(near > 230 && wall < 20, near + ' ' + wall);
    if (process.env.EIDOLARIUM_SHOTS) await panel.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/depth.png' });
    await panel.getByRole('button', { name: 'Hide its picture' }).click();

    // As the live video of the studio, through the same door as every camera.
    const size = await p.evaluate(async () => {
      const cam = await import('/media-camera.js');
      const drop = cam.keepCamera(() => {});
      await cam.enableCamera('depth:openni:fake/1');
      const v = Object.assign(document.createElement('video'), { muted: true, srcObject: cam.cameraStatus().stream });
      await v.play();
      for (let i = 0; i < 50 && v.videoWidth !== 64; i++) await new Promise((r) => setTimeout(r, 100));
      drop();
      return [v.videoWidth, v.videoHeight];
    });
    assert.deepEqual(size, [64, 48]);
    assert.deepEqual(errors, []);
    console.log('depth sensor smoke passed');
  } finally {
    await browser.close();
    launcher.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
}
test().catch((e) => {
  console.error(e);
  process.exit(1);
});
