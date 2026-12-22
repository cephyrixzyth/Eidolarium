// The schedule opens a show late, imports a calendar and logs what played; MIDI
// timecode goes out and reads back; Art-Net timecode runs the cues and, when it
// drops out, the show carries on for the freewheel time and then holds.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const fs = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--autoplay-policy=no-user-gesture-required'] });
  const tx = dgram.createSocket('udp4');
  try {
    const context = await browser.newContext({ viewport: { width: 1340, height: 1000 }, acceptDownloads: true, timezoneId: 'Europe/Berlin' });
    await context.addInitScript(() => {
      window.sentMidi = [];
      const out = { id: 'out-1', name: 'Test out', type: 'output', send: (bytes, at) => window.sentMidi.push([...bytes]), clear() {} };
      const access = { inputs: new Map(), outputs: new Map([['out-1', out]]), addEventListener() {}, removeEventListener() {}, onstatechange: null };
      navigator.requestMIDIAccess = async () => access;
    });
    const p = await context.newPage();
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#cues'));
    const active = () => p.evaluate(() => [...document.querySelectorAll('.cue-row')].findIndex((r) => r.classList.contains('active')));
    await p.setInputFiles('#import-markers-file', {
      name: 'cues.csv', mimeType: 'text/csv',
      buffer: Buffer.from('cue,song,name,scene,seconds,fade\n,,Doors,Orbital Loom,20,0\n,Main show,Opening,Solar Fern,20,0\n,,Finale,Orbital Loom,20,0\n'),
    });
    await p.waitForFunction(() => document.querySelectorAll('.cue-row').length === 3);

    // A calendar event that began five minutes ago, under the name of a song.
    await p.locator('#schedule summary').click();
    const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
    const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:1', 'SUMMARY:Main show', 'DTSTART:' + stamp(Date.now() - 300000), 'DTEND:' + stamp(Date.now() + 3600000), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    await p.setInputFiles('#schedule-file', { name: 'venue.ics', mimeType: 'text/calendar', buffer: Buffer.from(ics) });
    await p.waitForFunction(() => document.querySelector('#schedule-events').textContent === '1 calendar event');
    await p.click('#schedule-add');
    await p.fill('[aria-label="Time 1: when"]', 'sunset+30');
    await p.press('[aria-label="Time 1: when"]', 'Tab');
    await p.fill('#schedule-lat', '52.52');
    await p.fill('#schedule-lon', '13.4');
    await p.press('#schedule-lon', 'Tab');
    await p.waitForFunction(() => /^Not running\. It would be: .*close/.test(document.querySelector('#schedule-next').textContent));
    assert.equal(await active(), -1, 'nothing runs before the schedule is switched on');
    await p.locator('#play-log-panel summary').click();
    await p.check('#play-log');
    await p.check('#schedule-armed');
    await p.waitForFunction(() => document.querySelectorAll('.cue-row')[1].classList.contains('active'));
    await p.waitForTimeout(1200);
    await p.click('#cue-next');
    assert.equal(await active(), 2);
    await p.uncheck('#schedule-armed');
    if (process.env.EIDOLARIUM_SHOTS) await p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/schedule.png', fullPage: true });
    await p.waitForTimeout(400);
    const [file] = await Promise.all([p.waitForEvent('download'), p.click('#play-log-csv')]);
    const log = fs.readFileSync(await file.path(), 'utf8').trim().split('\r\n');
    assert.match(log.at(-2), /,Main show,2,Opening,Solar Fern,0,$/);
    assert.ok(Number(log.at(-2).split(',')[2]) >= 1);
    assert.match(log.at(-1), /,,,[^,]*,Main show,3,Finale/);
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).schedule);
    assert.equal(saved.events.length, 1);
    assert.equal(saved.rows[0].when, 'sunset+30');

    // MIDI timecode of the running show reads back as the cue position.
    await p.click('#sequence');
    await p.locator('.cue-show-clock summary').click();
    await p.fill('#cue-clock-origin', '10:00:00:00');
    await p.press('#cue-clock-origin', 'Tab');
    await p.check('#timecode-midi');
    await p.check('#timecode-ltc');
    await p.click('#sequence');
    await p.waitForFunction(() => /^Sending 10:00:0/.test(document.querySelector('#timecode-state').textContent));
    await p.waitForFunction(() => window.sentMidi.length > 60);
    const label = await p.evaluate(async () => {
      const { createQuarterFrameDecoder, clockLabel } = await import('./show-clock.js');
      const decoder = createQuarterFrameDecoder();
      return window.sentMidi.map((b) => decoder.read(b)).filter(Boolean).map(clockLabel);
    });
    assert.ok(label.length >= 6 && label.every((l) => l.startsWith('10:00:0')), label.join(' '));
    assert.deepEqual([...label].sort(), label);
    await p.click('#sequence');
    await p.waitForFunction(() => document.querySelector('#timecode-state').textContent === 'Stopped with the show');
    await p.uncheck('#timecode-midi');
    await p.uncheck('#timecode-ltc');

    // Art-Net timecode, 25 fps, pointing 25 seconds into the show.
    await p.evaluate(() => (location.hash = '#settings'));
    await p.evaluate(() => document.querySelectorAll('#settings-page details').forEach((d) => (d.open = true)));
    await p.check('#setting-timecode-artnet');
    await p.fill('#setting-timecode-freewheel', '2');
    await p.press('#setting-timecode-freewheel', 'Tab');
    await p.evaluate(() => (location.hash = '#cues'));
    await p.check('#cue-chase');
    let frame = 25 * 25;
    const send = () => {
      const s = Math.floor(frame / 25);
      tx.send(Buffer.concat([Buffer.from('Art-Net\0'), Buffer.from([0, 0x97, 0, 14, 0, 0, frame % 25, s, 0, 10, 1])]), 6454, '127.0.0.1');
      frame++;
    };
    const timer = setInterval(send, 40);
    await p.waitForFunction(() => document.querySelectorAll('.cue-row')[1].classList.contains('active'));
    await p.waitForFunction(() => /^10:00:\d\d:\d\d · cue chase/.test(document.querySelector('#cue-clock-state').textContent));
    await p.waitForTimeout(1000);
    clearInterval(timer);
    await p.waitForFunction(() => /carrying on/.test(document.querySelector('#cue-clock-state').textContent));
    const left = async () => Number(/(\d+) s remaining/.exec(await p.textContent('#cue-status'))[1]);
    const before = await left();
    await p.waitForFunction(() => /Timecode stopped/.test(document.querySelector('#cue-clock-state').textContent));
    const after = await left();
    assert.ok(before - after >= 1, 'the show carried on: ' + before + ' to ' + after);
    await p.waitForTimeout(1200);
    assert.equal(await left(), after, 'and then held');
    assert.deepEqual(errors, []);
    console.log('schedule smoke passed');
  } finally {
    await browser.close();
    tx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
