import test from 'node:test';
import assert from 'node:assert/strict';
import { cuesFromMarkers, parseAbletonXml, parseMarkerText, parseRekordbox, parseTime, tidyMarkers } from '../marker-import.js';

test('times in seconds, minutes and timecode', () => {
  assert.equal(parseTime('93.5'), 93.5);
  assert.equal(parseTime('1:33.5'), 93.5);
  assert.equal(parseTime('1:01:33'), 3693);
  assert.equal(parseTime('00:01:33:15', 30), 93.5);
  assert.equal(parseTime('00:01:33;12', 24), 93.5);
  assert.ok(Number.isNaN(parseTime('chorus')));
});

test('CSV with a header, plain lines and Audacity labels', () => {
  assert.deepEqual(parseMarkerText('Name,Start\n"Verse, one",0:30\nChorus,1:00\n'), [
    { time: 30, name: 'Verse, one' },
    { time: 60, name: 'Chorus' },
  ]);
  assert.deepEqual(parseMarkerText('# comment\n12.5 Drop\n45,Break'.replace(' Drop', ',Drop')), [
    { time: 12.5, name: 'Drop' },
    { time: 45, name: 'Break' },
  ]);
  assert.deepEqual(parseMarkerText('10.000000\t10.000000\tIntro\n42.5\t50\tBuild\n'), [
    { time: 10, name: 'Intro' },
    { time: 42.5, name: 'Build' },
  ]);
  // A REAPER marker list: #, Name, Start, End, Length.
  assert.deepEqual(parseMarkerText('#,Name,Start,End,Length\nM1,Intro,0:00.000,,\nM2,Drop,1:04.250,,'), [
    { time: 0, name: 'Intro' },
    { time: 64.25, name: 'Drop' },
  ]);
});

test('rekordbox XML takes the track with the most cues', () => {
  const xml = `<?xml version="1.0"?><DJ_PLAYLISTS><COLLECTION>
<TRACK TrackID="1" Name="Short" Artist="A"><POSITION_MARK Name="" Type="0" Start="1.0" Num="-1"/></TRACK>
<TRACK TrackID="2" Name="Night &amp; Day" Artist="B"><TEMPO Inizio="0" Bpm="128"/>
<POSITION_MARK Name="Drop" Type="0" Start="64.5" Num="0"/><POSITION_MARK Name="" Type="0" Start="0.2" Num="-1"/><POSITION_MARK Name="" Type="0" Start="96" Num="2"/></TRACK>
</COLLECTION></DJ_PLAYLISTS>`;
  const r = parseRekordbox(xml);
  assert.equal(r.track, 'B – Night & Day');
  assert.equal(r.tracks, 2);
  assert.deepEqual(r.markers, [
    { time: 64.5, name: 'Drop' },
    { time: 0.2, name: 'Memory cue' },
    { time: 96, name: 'Hot cue C' },
  ]);
  assert.throws(() => parseRekordbox('<DJ_PLAYLISTS></DJ_PLAYLISTS>'), /no tracks/);
});

test('Ableton locators convert from beats at the set tempo', () => {
  const xml = `<Ableton><LiveSet><MasterTrack><DeviceChain><Mixer><Tempo><LomId Value="0"/><Manual Value="120"/></Tempo></Mixer></DeviceChain></MasterTrack>
<Locators><Locators><Locator Id="0"><Time Value="16"/><Name Value="Verse"/></Locator><Locator Id="1"><Time Value="64"/><Name Value="Chorus &quot;A&quot;"/></Locator></Locators></Locators></LiveSet></Ableton>`;
  assert.deepEqual(parseAbletonXml(xml), { bpm: 120, markers: [{ time: 8, name: 'Verse' }, { time: 32, name: 'Chorus "A"' }] });
  assert.throws(() => parseAbletonXml('<Ableton><Tempo><Manual Value="120"/></Tempo></Ableton>'), /no locators/);
});

test('markers become whole-second cue boundaries that never drift', () => {
  assert.deepEqual(tidyMarkers([{ time: 5.4 }, { time: 1.2 }, { time: 5.45 }, { time: -1 }]).map((m) => m.time), [1.2, 5.4]);
  const cues = [
    { scene: 'a', seconds: 20, controls: {}, fade: 2 },
    { scene: 'b', seconds: 20, controls: {}, label: 'Old' },
  ];
  const out = cuesFromMarkers(cues, [{ time: 10.4, name: 'Verse' }, { time: 20.8, name: 'Chorus' }, { time: 31.2, name: '' }]);
  assert.deepEqual(out.map((c) => [c.scene, c.seconds, c.label]), [
    ['a', 10, 'Intro'],
    ['b', 11, 'Verse'],
    ['a', 10, 'Chorus'],
    ['b', 20, undefined],
  ]);
  // Boundaries add up to the rounded marker times.
  assert.equal(out.slice(0, 3).reduce((t, c) => t + c.seconds, 0), 31);
  assert.equal(out[0].fade, 2);
  assert.equal(cuesFromMarkers([], [{ time: 0, name: 'Top' }], { fallbackScene: 'x' })[0].scene, 'x');
  assert.throws(() => cuesFromMarkers(cues, []), /No markers/);
});
