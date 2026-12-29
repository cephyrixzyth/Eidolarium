// Link audio: a channel another app shares in a Link session turns up in the
// audio input menu, and choosing it plays it into the studio. The other app is
// tests/fixtures/link_peer.py. Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { waitForStudio } = require('./readiness.cjs');
const origin = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const peer = spawn(process.platform === 'win32' ? 'python' : 'python3', [path.join(__dirname, 'fixtures/link_peer.py')], { stdio: ['ignore', 'pipe', 'inherit'] });
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    await new Promise((done, fail) => {
      peer.stdout.once('data', done);
      peer.once('exit', () => fail(new Error('The stand-in app did not start.')));
    });
    const studio = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    studio.on('pageerror', (e) => errors.push(e.message));
    await studio.addInitScript(() => {
      const wave = AnalyserNode.prototype.getByteTimeDomainData;
      AnalyserNode.prototype.getByteTimeDomainData = function (data) {
        wave.call(this, data);
        if (data.some((v) => Math.abs(v - 128) > 20)) window.linkHeard = true;
      };
    });
    await studio.goto(new URL('#stage', origin).href, { waitUntil: 'commit' });
    await waitForStudio(studio);
    assert.equal(await studio.locator('#audio-link-sources option').count(), 0, 'opening the page does not join the session');
    await studio.locator('label[for="audio-source"]').click();
    await studio.locator('#audio-source').focus();
    await studio.locator('#audio-link-sources option').nth(1).waitFor({ state: 'attached', timeout: 10000 });
    assert.deepEqual(await studio.locator('#audio-link-sources option').allTextContents(), ['Test set: Bass', 'Test set: Drums']);
    await studio.locator('#audio-source').selectOption('link:Test set: Drums');
    await studio.waitForFunction(() => window.linkHeard === true, null, { timeout: 15000 });
    assert.equal(await studio.locator('#audio-source').inputValue(), 'link:Test set: Drums');
    await studio.locator('#audio-source').selectOption('off');
    assert.equal(await studio.locator('#audio-source').inputValue(), 'off');
    assert.deepEqual(errors, []);
    console.log('Link audio smoke passed.');
  } finally {
    peer.kill();
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
