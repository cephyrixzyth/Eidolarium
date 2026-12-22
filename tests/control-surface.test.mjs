import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import {
  commandFor,
  freePlace,
  hexToHsv,
  hsvToHex,
  isAddress,
  labelText,
  readSurfaceFile,
  starterPage,
  surfaceFile,
  validateSurfaces,
  valueFor,
} from '../control-surface.js';
import { addressOfOsc, importTosc, parseXml, toscSummary } from '../tosc-import.js';
import { routeCommand } from '../bridge-client.js';
import { fromUnitParam, unitParam } from '../scene-params.js';

test('surfaces are cleaned and kept on the page', () => {
  const { pages } = validateSurfaces({
    pages: [
      {
        name: ' ',
        columns: 10,
        rows: 5,
        widgets: [
          { type: 'fader', x: 99, y: 99, w: 3, h: 2, label: 'A', to: ['set:look.dimmer', 'macro:1'], color: 'red', across: true },
          { type: 'multi', to: ['macro:0', 'javascript:1', 'macro:2'] },
          { type: 'nope' },
          null,
        ],
      },
      5,
    ],
  });
  assert.equal(pages.length, 1);
  assert.equal(pages[0].name, 'Page');
  assert.deepEqual(pages[0].widgets[0], { type: 'fader', x: 7, y: 3, w: 3, h: 2, label: 'A', to: ['set:look.dimmer'], across: true });
  assert.deepEqual(pages[0].widgets[1].to, ['macro:0', '', 'macro:2']);
  assert.equal(pages[0].widgets.length, 2);
  assert.deepEqual(validateSurfaces(null), { pages: [] });
  // Cleaning twice changes nothing, so saved shows stay as they are.
  const start = validateSurfaces({ pages: [starterPage()] });
  assert.deepEqual(validateSurfaces(structuredClone(start)), start);
  assert.deepEqual(readSurfaceFile(surfaceFile(start)), start.pages);
  assert.throws(() => readSurfaceFile('{"kind":"other"}'), /not a control surface/);
});

test('the starter page fills its grid without overlaps', () => {
  const page = starterPage();
  const cells = new Set();
  for (const w of page.widgets)
    for (let x = w.x; x < w.x + w.w; x++)
      for (let y = w.y; y < w.y + w.h; y++) {
        assert.ok(!cells.has(x + ',' + y), w.label + ' overlaps');
        cells.add(x + ',' + y);
      }
  assert.deepEqual(freePlace(page, 1, 1), { x: 0, y: 0 }, 'full');
  assert.deepEqual(freePlace({ ...page, widgets: page.widgets.slice(0, 2) }, 3, 2), { x: 0, y: 1 });
  assert.ok(page.widgets.flatMap((w) => w.to || []).every(isAddress));
});

test('every address becomes a command the studio routes', () => {
  const got = [];
  const api = {
    actions: ['blackout'],
    run: (id) => got.push(['run', id]),
    takeCue: (i) => got.push(['cue', i]),
    takeScene: (i) => got.push(['scene', i]),
    setMacro: (i, v) => got.push(['macro', i, v]),
    targets: new Map([['look.dimmer', { min: 0, max: 2 }]]),
    applyTarget: (t, v) => got.push([t, v]),
    clip: (l, s) => (got.push(['clip', l, s]), ''),
    clipColumn: (c) => (got.push(['column', c]), ''),
    param: (i, v, axis) => (got.push(['param', i, v, axis]), ''),
    color: (t, v) => (got.push(['color', t, v]), ''),
  };
  const go = (a, v) => routeCommand(commandFor(a, v), api);
  for (const [a, v] of [
    ['set:look.dimmer', 0.5],
    ['macro:3', 7],
    ['action:blackout', 1],
    ['cue:2', 1],
    ['scene:abc-1', 1],
    ['clip:0:4', 1],
    ['clip:1:stop', 1],
    ['clips:stop', 1],
    ['column:2', 1],
    ['param:4', 0.25],
    ['param:4:y', 0.75],
    ['color:param.2', '#FF0000'],
  ])
    assert.equal(go(a, v), '', a);
  assert.deepEqual(got, [
    ['look.dimmer', 1],
    ['macro', 3, 1],
    ['run', 'blackout'],
    ['cue', 2],
    ['scene', 'abc-1'],
    ['clip', 0, 4],
    ['clip', 1, null],
    ['clip', null, null],
    ['column', 2],
    ['param', 4, 0.25, null],
    ['param', 4, 0.75, 'y'],
    ['color', 'param.2', '#ff0000'],
  ]);
  assert.equal(commandFor('color:text', 'red'), null);
  assert.equal(commandFor('nonsense', 1), null);
});

test('widgets show what the studio reports', () => {
  const state = {
    controls: { 'look.dimmer': 0.4 },
    macros: [{ value: 0.2 }],
    params: [{ v: 0.1 }, { v: [0.2, 0.9] }, { v: '#00ff00' }],
    colors: { text: '#ffffff' },
    frozen: true,
    cueIndex: 1,
    sceneId: 'a',
    clipsOn: [null, 3],
    scene: 'Tide',
    track: { artist: 'Plaid', title: 'Eyen' },
    bpm: 0,
  };
  const v = (a) => valueFor(a, state);
  assert.deepEqual(
    ['set:look.dimmer', 'set:gone', 'macro:0', 'macro:9', 'param:0', 'param:1:y', 'color:param.2', 'color:text', 'action:freeze', 'action:tap', 'cue:1', 'cue:0', 'scene:a', 'clip:1:3', 'clip:0:3'].map(v),
    [0.4, null, 0.2, null, 0.1, 0.9, '#00ff00', '#ffffff', true, null, true, false, true, true, false],
  );
  assert.equal(labelText('{scene}: {track} {bpm} {other}', state), 'Tide: Plaid - Eyen 0 {other}');
});

test('colours survive the wheel', () => {
  for (const c of ['#ff0000', '#00ff00', '#0000ff', '#ffffff', '#000000', '#e8ba7c', '#123456']) {
    const { h, s, v } = hexToHsv(c);
    assert.equal(hsvToHex(h, s, v), c);
  }
});

test('scene parameters go to 0..1 and back', () => {
  const number = { type: 'number', min: -1, max: 3 };
  assert.equal(unitParam(number, 0), 0.25);
  assert.equal(fromUnitParam(number, 0.25, 0), 0);
  const choice = { type: 'choice', options: [['a', 'A'], ['b', 'B'], ['c', 'C']] };
  assert.equal(unitParam(choice, 'b'), 0.5);
  assert.equal(fromUnitParam(choice, 0.6, 'a'), 'b');
  const pad = { type: 'xy', min: [0, -1], max: [2, 1] };
  assert.deepEqual(unitParam(pad, [1, 0]), [0.5, 0.5]);
  assert.deepEqual(fromUnitParam(pad, 1, [1, 0], 'y'), [1, 1]);
  const colour = { type: 'color', min: [0, 0, 0, 0], max: [1, 1, 1, 1] };
  assert.equal(unitParam(colour, [1, 0, 0, 0.3]), '#ff0000');
  assert.deepEqual(fromUnitParam(colour, '#0000ff', [1, 0, 0, 0.3]), [0, 0, 1, 0.3]);
  assert.equal(fromUnitParam(colour, 0.5, [1, 0, 0, 1]), undefined);
  assert.equal(fromUnitParam(number, '#0000ff', 0), undefined);
});

test('OSC addresses that Eidolarium knows are connected', () => {
  assert.equal(addressOfOsc('/eidolarium/set/look.dimmer'), 'set:look.dimmer');
  assert.equal(addressOfOsc('/prism/macro/3'), 'macro:2');
  assert.equal(addressOfOsc('/eidolarium/go'), 'action:nextCue');
  assert.equal(addressOfOsc('/eidolarium/clip/2/stop'), 'clip:1:stop');
  assert.equal(addressOfOsc('/eidolarium/clip/column/3'), 'column:2');
  assert.equal(addressOfOsc('/eidolarium/macro/0'), '');
  assert.equal(addressOfOsc('/1/fader1'), '');
});

// ── TouchOSC ──
const prop = (type, key, value) => `<property type='${type}'><key><![CDATA[${key}]]></key><value>${value}</value></property>`;
const frame = (x, y, w, h) => prop('r', 'frame', `<x>${x}</x><y>${y}</y><w>${w}</w><h>${h}</h>`);
const partial = (type, value) => `<partial><type>${type}</type><conversion>STRING</conversion><value><![CDATA[${value}]]></value><scaleMin>0</scaleMin><scaleMax>1</scaleMax></partial>`;
const osc = (...partials) => `<messages><osc><enabled>1</enabled><send>1</send><path>${partials.join('')}</path><arguments>${partial('VALUE', 'x')}</arguments></osc></messages>`;
const node = (type, name, box, more = '', messages = '', children = '', values = '') =>
  `<node ID='${name}' type='${type}'><properties>${prop('s', 'name', `<![CDATA[${name}]]>`)}${frame(...box)}${more}</properties><values>${values}</values>${messages}<children>${children}</children></node>`;
const file = (root) => new Uint8Array(deflateSync(`<?xml version='1.0' encoding='UTF-8'?><lexml version='3'>${root}</lexml>`));

test('a TouchOSC layout becomes pages', async () => {
  const red = prop('c', 'color', '<r>1</r><g>0</g><b>0</b><a>1</a>');
  const page1 = node('GROUP', 'one', [0, 40, 640, 320], prop('s', 'tabLabel', '<![CDATA[Mix & go]]>'), '',
    node('FADER', '3', [0, 0, 64, 320], red, osc(partial('CONSTANT', '/eidolarium/macro/'), partial('PROPERTY', 'name'))) +
    node('GROUP', 'box', [320, 160, 320, 160], '', '',
      node('BUTTON', 'go', [0, 0, 160, 160], prop('i', 'buttonType', '1'), osc(partial('CONSTANT', '/eidolarium/go'))) +
      node('XY', 'pad', [160, 0, 160, 160], '', osc(partial('CONSTANT', '/other/xy')))) +
    node('LABEL', 'l', [64, 0, 200, 30], '', '', '', '<value><key>text</key><default><![CDATA[Hello]]></default></value>') +
    node('RADIO', 'r', [100, 100, 50, 50]) + node('BOX', 'b', [0, 0, 640, 320]));
  const page2 = node('GROUP', 'two', [0, 40, 640, 320], '', '', node('FADER', 'f', [0, 0, 640, 80], prop('i', 'orientation', '1')));
  const r = await importTosc(file(node('GROUP', 'root', [0, 0, 640, 360], '', '', node('PAGER', 'p', [0, 0, 640, 360], '', '', page1 + page2))));
  assert.deepEqual(r.pages.map((p) => p.name), ['Mix & go', 'two']);
  const [fader, go, pad, label] = r.pages[0].widgets;
  assert.equal(r.pages[0].columns, 24);
  assert.equal(r.pages[0].rows, 12);
  assert.deepEqual(fader, { type: 'fader', x: 0, y: 0, w: 2, h: 12, label: '3', color: '#ff0000', to: ['macro:2'] });
  assert.deepEqual([go.x, go.y, go.w, go.h, go.to[0], go.mode], [12, 6, 6, 6, 'action:nextCue', 'toggle']);
  assert.deepEqual([pad.x, pad.to], [18, ['', '']]);
  assert.equal(label.label, 'Hello');
  assert.equal(r.pages[1].widgets[0].across, true);
  assert.deepEqual(r.skipped, { radio: 1 });
  assert.equal(toscSummary(r), '4 controls on 2 pages; 2 to connect: choose Edit and pick what each one moves; left out: 1 × radio.');
  // What comes out is already clean.
  assert.deepEqual(validateSurfaces({ pages: r.pages }).pages, r.pages);
});

test('damaged TouchOSC files are refused in words', async () => {
  const good = file(node('GROUP', 'root', [0, 0, 10, 10]));
  await assert.rejects(importTosc(good), /no faders/);
  await assert.rejects(importTosc(good.slice(0, 40)), /not a TouchOSC/);
  await assert.rejects(importTosc(new TextEncoder().encode('hello')), /not a TouchOSC/);
  await assert.rejects(importTosc(Uint8Array.from([0x50, 0x4b, 3, 4])), /Mk1/);
  await assert.rejects(importTosc(new TextEncoder().encode('<lexml><node>')), /cut short/);
  assert.throws(() => parseXml('<a></b>'), /damaged/);
  assert.equal(parseXml("<a t='1 &amp; 2'>x &#65;<![CDATA[<b>]]></a>").children[0].text, 'x A<b>');
});
