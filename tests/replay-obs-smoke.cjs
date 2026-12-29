// The last seconds saved as a video that plays and as a clip, and OBS (a
// stand-in here) told what to do by a cue and taking one itself. Start
// `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const asked = [];
    let obs;
    await p.routeWebSocket('ws://127.0.0.1:4455', (ws) => {
      obs = ws;
      ws.onMessage((text) => {
        const { op, d } = JSON.parse(text);
        if (op === 1) return ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
        asked.push([d.requestType, d.requestData]);
        const responseData = d.requestType === 'GetSceneList' ? { currentProgramSceneName: 'Camera', scenes: [{ sceneName: 'Cue 2' }, { sceneName: 'Camera' }] } : {};
        ws.send(JSON.stringify({ op: 7, d: { requestId: d.requestId, requestStatus: { result: true, code: 100 }, responseData } }));
      });
      ws.send(JSON.stringify({ op: 0, d: { rpcVersion: 1 } }));
    });
    await p.goto(url + '#stage');
    await p.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify({ 'obs.host': '127.0.0.1', 'obs.follow': 'cue', 'capture.recordSize': 'half' }));
    });
    await p.reload();
    await waitForStudio(p);

    // OBS: connected by itself, and a scene change there takes a cue here.
    await p.waitForFunction(() => /OBS shows Camera/.test(document.getElementById('obs-status').textContent), null, { timeout: 15000 });
    assert.deepEqual(await p.locator('#obs-scenes button').allTextContents(), ['Camera', 'Cue 2']);
    obs.send(JSON.stringify({ op: 5, d: { eventType: 'CurrentProgramSceneChanged', eventData: { sceneName: 'Cue 2' } } }));
    await p.waitForFunction(() => [...document.querySelectorAll('.cue-row')].findIndex((r) => r.hasAttribute('aria-current')) === 1);

    // The first press turns the memory on; later ones save it.
    await p.locator('.capture-settings summary').filter({ hasText: 'Program recording' }).click();
    await p.click('#replay-save');
    await p.waitForFunction(() => document.getElementById('replay-save').textContent === 'Save the last 30 s');
    await p.waitForTimeout(5000);
    const [file] = await Promise.all([p.waitForEvent('download'), p.click('#replay-save')]);
    assert.match(file.suggestedFilename(), /last seconds\.webm$/);
    const data = fs.readFileSync(await file.path());
    const seen = await p.evaluate(async (b64) => {
      const v = document.createElement('video');
      v.muted = true;
      v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'video/webm' }));
      await new Promise((ok, no) => ((v.onloadeddata = ok), (v.onerror = () => no(new Error('the video does not play')))));
      return [v.duration, v.videoWidth];
    }, data.toString('base64'));
    assert.ok(seen[0] > 2 && seen[0] < 15, 'length ' + seen[0]);
    assert.ok(seen[1] > 100);
    const filled = () => p.evaluate(() => document.querySelectorAll('#clip-grid-host img').length);
    const before = await filled();
    await p.click('#replay-clip');
    await p.waitForFunction((n) => document.querySelectorAll('#clip-grid-host img').length > n, before, { timeout: 30000 });

    // A cue sends an order to OBS.
    await p.evaluate(() => (location.hash = '#cues'));
    const row = p.locator('.cue-row').first();
    await row.locator('.cue-opts-toggle').click();
    const send = row.locator('.cue-send input').first();
    await send.fill('obs record start');
    await send.press('Tab');
    await row.locator('.cue-send button').first().click();
    for (let i = 0; i < 50 && !asked.some(([r]) => r === 'StartRecord'); i++) await p.waitForTimeout(100);
    assert.ok(asked.some(([r]) => r === 'StartRecord'));
    assert.deepEqual(errors, []);
    console.log('replay and OBS smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
