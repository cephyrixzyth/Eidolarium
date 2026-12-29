// DJ software over OS2L sets the tempo, takes a cue by its button and moves a macro,
// and the studio sends MIDI clock at that tempo.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const net = require('node:net');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let dj;
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => {
      window.sentMidi = [];
      const out = { id: 'o1', name: 'Drum machine', type: 'output', state: 'connected', send: (b, at) => window.sentMidi.push([b[0], at]), clear() {} };
      navigator.requestMIDIAccess = async () => ({ inputs: new Map(), outputs: new Map([['o1', out]]), addEventListener() {} });
      const s = JSON.parse(localStorage.getItem('eidolarium.settings.v1') || '{}');
      Object.assign(s, { 'tempo.source': 'os2l', 'tempo.clockOut': true, 'tempo.clockPort': 'drum' });
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify(s));
    });
    await p.goto(url + '#stage');
    await waitForStudio(p);
    // The launcher listens as soon as the studio has told it to.
    for (let i = 0; !dj && i < 80; i++) {
      dj = await new Promise((resolve) => {
        const s = net.connect(9996, new URL(url).hostname, () => resolve(s));
        s.on('error', () => resolve(null));
      });
      if (!dj) await p.waitForTimeout(100);
    }
    assert.ok(dj, 'port 9996 answers');
    const say = (x) => dj.write(JSON.stringify(x));
    for (let i = 0; i < 6; i++) {
      say({ evt: 'beat', change: false, pos: i, bpm: 133, strength: 0.9 });
      await p.waitForTimeout(60000 / 133);
    }
    const bpm = () => p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.settings.v1'))['tempo.bpm']);
    assert.equal(await bpm(), 133);
    say({ evt: 'btn', name: 'cue 2', state: 'on' });
    await p.waitForFunction(() => /^\D*0?2\b/.test(document.getElementById('cue-status').textContent));
    say({ evt: 'btn', name: 'No such thing', state: 'on' });
    await p.getByText('is called No such thing').first().waitFor();
    // The gap in the middle of the last two beats. A page that was busy for a moment, as when a
    // cue starts, sends what it missed at once, so give it time to run evenly again.
    const clock = () =>
      p.evaluate(() => {
        const at = window.sentMidi.filter(([b]) => b === 0xf8).slice(-48).map(([, t]) => t);
        return 60000 / (at.slice(1).map((t, i) => t - at[i]).sort((a, b) => a - b)[23] * 24);
      });
    let tempo;
    for (let i = 0; i < 40 && !(Math.abs((tempo = await clock()) - 133) < 3); i++) await p.waitForTimeout(250);
    assert.ok(Math.abs(tempo - 133) < 3, 'the clock runs at ' + tempo);
    if (process.env.SHOT) {
      await p.goto(url + '#settings');
      await p.locator('#settings-search').fill('MIDI clock');
      await p.waitForTimeout(500);
      await p.screenshot({ path: process.env.SHOT + '.png' });
    }
    assert.deepEqual(errors, []);
    console.log('Tempo links passed: tempo, cue and error over OS2L, and MIDI clock out.');
  } finally {
    dj?.destroy();
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
