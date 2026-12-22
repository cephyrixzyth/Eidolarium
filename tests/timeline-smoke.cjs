// The cue timeline: automation lanes move a control as the show plays, markers
// hold and jump, a song is analysed into sections and plays from cue 1, and the
// sound survives a show package. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

// 32 seconds at 120 BPM: a kick on every beat, and a loud lead in the middle half.
function songFile() {
  const rate = 22050,
    n = rate * 32;
  const wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + n * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate,
      b = t % 0.5,
      first = Math.floor(t / 0.5) % 4 === 0;
    let v = (first ? 0.6 : 0.35) * Math.sin(2 * Math.PI * 60 * b) * Math.exp(-b * 18);
    if (t >= 16) v += 0.2 * Math.sign(Math.sin(2 * Math.PI * 880 * t));
    wav.writeInt16LE(Math.round(v * 30000), 44 + i * 2);
  }
  return wav;
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1340, height: 1100 }, acceptDownloads: true });
    await context.addInitScript(() => {
      window.players = [];
      const Real = window.Audio;
      window.Audio = function (...a) {
        const el = new Real(...a);
        window.players.push(el);
        return el;
      };
    });
    const p = await context.newPage();
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#cues'));
    const active = () => p.evaluate(() => [...document.querySelectorAll('.cue-row')].findIndex((r) => r.classList.contains('active')));
    const show = async () => {
      await p.waitForTimeout(600);
      return p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')));
    };
    await p.setInputFiles('#import-markers-file', {
      name: 'cues.csv', mimeType: 'text/csv',
      buffer: Buffer.from('cue,name,scene,seconds,fade\n,One,Orbital Loom,20,0\n,Two,Solar Fern,20,0\n'),
    });
    await p.waitForFunction(() => document.querySelectorAll('.cue-row').length === 2);

    // Draw a lane with the pointer: two points in cue 1, one in cue 2.
    const canvas = p.locator('#cue-timeline canvas');
    await p.selectOption('#lane-target', 'control.hue');
    await p.waitForFunction(() => document.querySelector('#cue-timeline canvas').clientHeight > 100);
    const at = async (seconds, level) => {
      const box = await canvas.boundingBox();
      await p.mouse.click(box.x + seconds * 8, box.y + 76 + 8 + (1 - level) * 76);
    };
    await at(0.5, 0);
    await at(10, 1);
    await at(30, 0.5);
    let cues = (await show()).cues;
    assert.equal(cues[0].auto['control.hue'].length, 2);
    assert.ok(Math.abs(cues[0].auto['control.hue'][1].t - 10) < 0.3 && cues[0].auto['control.hue'][1].v > 0.97, JSON.stringify(cues[0].auto));
    assert.ok(Math.abs(cues[1].auto['control.hue'][0].t - 10) < 0.3);
    // The newest point is selected: type its value, then take it out and put it back with Undo.
    await p.fill('#lane-editor input >> nth=1', '0.25');
    await p.press('#lane-editor input >> nth=1', 'Tab');
    await p.locator('#lane-editor').getByText('Delete point').click();
    assert.equal((await show()).cues[1].auto, undefined);
    await p.click('#cue-undo');
    cues = (await show()).cues;
    assert.equal(cues[1].auto['control.hue'][0].v, 0.25);
    assert.equal(cues[0].controls.hue, 0, 'the lane leaves the saved look alone');

    // Markers: hold at 1.5 s; after Go, jump from 3 s to a marker in cue 2 once.
    const ruler = async (seconds) => {
      const box = await canvas.boundingBox();
      await p.mouse.dblclick(box.x + seconds * 8, box.y + 5);
    };
    const fields = p.locator('#lane-editor');
    await ruler(26);
    await fields.locator('input[type=text]').fill('Chorus');
    await fields.locator('input[type=text]').press('Tab');
    await ruler(1.5);
    await fields.locator('select').first().selectOption('hold');
    await ruler(4);
    await fields.locator('select').first().selectOption('jump');
    await fields.locator('select').nth(1).selectOption('Chorus');
    if (process.env.EIDOLARIUM_SHOTS) await p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/timeline.png', fullPage: true });
    await p.click('#sequence');
    await p.waitForFunction(() => document.querySelector('#cue-hold').textContent === 'Resume timer');
    const held = await p.textContent('.ct-time');
    await p.waitForTimeout(700);
    assert.equal(await p.textContent('.ct-time'), held, 'the timer waits at the marker');
    assert.equal(await active(), 0);
    await p.click('#cue-next');
    assert.equal(await active(), 0, 'Go carries on inside the cue');
    await p.waitForFunction(() => document.querySelectorAll('.cue-row')[1].classList.contains('active'));
    await p.waitForFunction(() => /^0:2[678] /.test(document.querySelector('.ct-time').textContent), null, { timeout: 3000 });
    await p.click('#sequence');

    // A song: analysed, cut into cues, and played with the show.
    const song = { name: 'Test song.wav', mimeType: 'audio/wav', buffer: songFile() };
    await p.setInputFiles('#cue-timeline input[type=file]', song);
    const tools = p.locator('#song-tools');
    await tools.getByText('Find beats and sections').click();
    await p.waitForFunction(() => /BPM/.test(document.querySelector('#song-tools').textContent), null, { timeout: 60000 });
    assert.match(await tools.textContent(), /^(119|120)(\.\d+)? BPM · 1\d bars · 2 sections/);
    const [file] = await Promise.all([p.waitForEvent('download'), tools.getByText('Save CSV').click()]);
    assert.match(fs.readFileSync(await file.path(), 'utf8'), /^time,name,kind\r\n0\.\d+,(Part 1|Bar 1|Beat)/);
    await tools.getByText('Make a cue per section').click();
    await p.waitForFunction(() => document.querySelectorAll('.cue-row').length === 2);
    cues = (await show()).cues;
    assert.deepEqual(cues.map((c) => c.seconds), [16, 16]);
    assert.ok(cues.some((c) => c.auto), 'automation keeps its time in the show');
    await p.evaluate(() => [...document.querySelectorAll('.ct-lanes')].length);
    await tools.getByText('Play it with the show').click();
    await p.waitForFunction(() => /plays from cue 1/.test(document.querySelector('#notice').textContent));
    cues = (await show()).cues;
    assert.equal(cues[0].sound.name, 'Test song.wav');
    assert.equal(cues[0].sound.carry, true);

    // The sound follows the timeline: a locate, a hold, the next cue and Stop.
    const sound = () => p.evaluate(() => {
      const el = window.players.filter((x) => x.src && !x.paused).at(-1);
      return el ? el.currentTime : null;
    });
    const box = await canvas.boundingBox();
    await p.mouse.click(box.x + 12 * 8, box.y + 30);
    await p.waitForFunction(() => window.players.some((x) => !x.paused && x.currentTime > 11.5 && x.currentTime < 14));
    await p.click('#cue-hold');
    await p.waitForTimeout(200);
    assert.equal(await sound(), null, 'the sound holds with the cue');
    await p.click('#cue-hold');
    await p.waitForFunction(() => document.querySelectorAll('.cue-row')[1].classList.contains('active'));
    await p.waitForTimeout(500);
    const now = await sound();
    const t = await p.textContent('.ct-time');
    assert.ok(now > 16 && now < 20, 'the song plays on under cue 2, at ' + now);
    assert.match(t, /^0:1[6789] /);
    await p.click('#sequence');
    await p.waitForTimeout(900);
    assert.equal(await sound(), null, 'Stop ends the sound');

    // The file travels in a show package.
    const [pack] = await Promise.all([p.waitForEvent('download'), p.click('#save')]);
    const path = await pack.path();
    assert.match(pack.suggestedFilename(), /\.eidolshow\.zip$/);
    const other = await (await browser.newContext()).newPage();
    await other.goto(url + '#stage');
    await waitForStudio(other);
    await other.setInputFiles('#show-file', { name: pack.suggestedFilename(), mimeType: 'application/zip', buffer: fs.readFileSync(path) });
    await other.waitForFunction(() => /Opened .* with 1 /.test(document.querySelector('#notice').textContent));
    const stored = await other.evaluate(async (hash) => {
      const { getClipRecord } = await import('./media-assets.js');
      const r = await getClipRecord(hash);
      return [r.blob.type, r.asset.name, Math.round(r.asset.duration)];
    }, cues[0].sound.hash);
    assert.deepEqual(stored, ['audio/wav', 'Test song.wav', 32]);
    assert.deepEqual(errors, []);
    console.log('timeline smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
