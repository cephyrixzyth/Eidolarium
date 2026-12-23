import test from 'node:test';
import assert from 'node:assert/strict';
import { photoMessages, readSurfaces } from '../photo-map.js';

test('answers of different models become outlines', () => {
  const quad = [[100, 200], [300, 200], [300, 400], [100, 400]];
  const want = [[0.1, 0.2], [0.3, 0.2], [0.3, 0.4], [0.1, 0.4]];
  assert.deepEqual(readSurfaces('<think>{hm}</think>Here:\n```json\n' + JSON.stringify({ surfaces: [{ name: ' Door ', points: quad }] }) + '\n```'), [{ name: 'Door', points: want }]);
  assert.deepEqual(readSurfaces(JSON.stringify([{ label: 'Door', bbox_2d: [100, 200, 300, 400] }]))[0].points, want);
  assert.deepEqual(readSurfaces(JSON.stringify({ surfaces: [{ points: want.map(([x, y]) => ({ x, y })) }] }))[0].points, want);
  // Dots, too few points and nonsense are left out; points stay on the photo.
  assert.deepEqual(readSurfaces(JSON.stringify({ surfaces: [{ points: [[5, 5], [6, 5], [6, 6]] }, { points: [[1, 2]] }, { points: 'x' }, { points: [[-50, 0], [1200, 0], [500, 900]] }] })).map((s) => s.points), [[[0, 0], [1, 0], [0.5, 0.9]]]);
  assert.throws(() => readSurfaces('I cannot see pictures.'), /can see pictures/);
});

test('the wish and the photo are in the question', () => {
  const [, user] = photoMessages('data:image/jpeg;base64,AA==', 'windows');
  assert.match(user.content[0].text, /windows/);
  assert.equal(user.content[1].image_url.url, 'data:image/jpeg;base64,AA==');
});
