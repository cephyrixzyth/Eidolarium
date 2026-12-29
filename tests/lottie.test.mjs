// Vector animations: reading files, colours and words, and which moment is on.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkLottie, createRun, describeLottie, dressLottie, lottieDefaults, placeOf, readLottie, spotsOf, validateLottie } from '../lottie-model.js';
import { validateOverlays } from '../overlays.js';
import { readZip, writeZip } from '../show-package.js';

const sample = () => JSON.parse(readFileSync(new URL('./fixtures/ball.lottie.json', import.meta.url), 'utf8'));

test('A file tells its length, colours, words and parts', () => {
  const d = describeLottie(checkLottie(sample()).doc);
  assert.deepEqual([d.seconds, d.w, d.h], [2, 200, 100]);
  assert.deepEqual(d.colours.sort(), ['#0000ff', '#ff0000']);
  assert.deepEqual(d.words, ['HELLO']);
  assert.deepEqual(d.parts, [{ name: 'Second half', from: 0.5, to: 1 }]);
});
test('Colours and words change in a copy', () => {
  const doc = sample(),
    out = dressLottie(doc, { '#ff0000': '#00ff00' }, { HELLO: 'BYE' });
  assert.ok(describeLottie(out).colours.includes('#00ff00'));
  assert.deepEqual(describeLottie(out).words, ['BYE']);
  assert.ok(describeLottie(doc).colours.includes('#ff0000'));
});
test('Nothing is fetched from elsewhere', () => {
  const doc = sample();
  doc.assets.push({ id: 'p', w: 10, h: 10, u: 'https://example.com/', p: 'a.png' }, { id: 'q', w: 10, h: 10, u: 'x/', p: 'data:image/png;base64,AAAA' });
  doc.fonts = { list: [{ fFamily: 'X', fPath: 'https://example.com/x.css', origin: 1 }] };
  const { missing } = checkLottie(doc);
  assert.equal(missing, 1);
  assert.doesNotMatch(JSON.stringify(doc), /example\.com/);
});
test('Other files are refused in plain words', async () => {
  for (const bad of ['{}', '[]', 'null', '{"layers":[],"w":1}', 'hello']) await assert.rejects(readLottie(new Blob([bad]), readZip), /no Lottie animation/);
});
test('A .lottie file is a zip with its pictures beside it', async () => {
  const doc = sample();
  doc.assets.push({ id: 'p', w: 1, h: 1, u: 'images/', p: 'dot.png' });
  const zip = await writeZip([
    { name: 'manifest.json', data: '{}' },
    { name: 'animations/one.json', data: JSON.stringify(doc) },
    { name: 'images/dot.png', data: new Blob([new Uint8Array([137, 80, 78, 71])]) },
  ]);
  const read = await readLottie(zip, readZip);
  assert.equal(read.missing, 0);
  assert.match(read.doc.assets.at(-1).p, /^data:image\/png;base64,iVBORw==$/);
});
test('A run goes with the clock, the beat and each hit', () => {
  assert.deepEqual([placeOf(1.25, 'loop'), placeOf(1.25, 'back'), placeOf(1.25, 'hold'), placeOf(-0.25, 'loop')], [0.25, 0.75, 1, 0.75]);
  const s = { ...lottieDefaults(), speed: 2 },
    run = createRun();
  run.next(s, 0, null, 2);
  assert.equal(run.next(s, 0.5, null, 2), 0.5);
  assert.equal(createRun().next({ ...s, run: 'beat', beats: 8 }, 3, { beat: 4 }, 2), 0.5);
  const hits = createRun(),
    h = { ...s, run: 'hit', speed: 1 };
  hits.next(h, 0, { hit: 0 }, 2);
  assert.equal(hits.next(h, 0.1, { hit: 1 }, 2), 0);
  assert.ok(Math.abs(hits.next(h, 1.1, { hit: 0.2 }, 2) - 0.5) < 1e-9);
});
test('Copies stand in the picture', () => {
  const s = { ...lottieDefaults(), copies: 6 };
  for (const layout of ['one', 'row', 'ring', 'tiles', 'mirror']) for (const p of spotsOf({ ...s, layout }, 16 / 9, 2)) assert.ok(Math.abs(p.x) <= 16 / 9 && Math.abs(p.y) <= 1 && p.size > 0, layout);
});
test('Settings and overlays keep only what is valid', () => {
  const file = { hash: 'a'.repeat(64), name: 'x', seconds: 2, w: 200, h: 100, colours: ['#ff0000', 'red'], words: ['A', 3], parts: [{ name: 'p', from: 0, to: 5 }] };
  const s = validateLottie({ ...lottieDefaults(), from: 0.8, to: 0.2, file, colours: { '#ff0000': 'red', '#0000ff': '#ffffff' } });
  assert.deepEqual([s.from, s.to, s.colours, s.file.colours, s.file.words, s.file.parts[0].to], [0.2, 0.8, { '#0000ff': '#ffffff' }, ['#ff0000'], ['A'], 1]);
  assert.equal(validateLottie({ ...lottieDefaults(), file: { hash: '../x' } }).file, null);
  const [o] = validateOverlays([{ id: 'overlay1', kind: 'animation', name: 'Sting', x: 0.5, y: 0.5, size: 0.4, file, ends: 'nonsense', speed: 99 }]);
  assert.deepEqual([o.ends, o.speed, o.file.hash], ['loop', 4, file.hash]);
});
