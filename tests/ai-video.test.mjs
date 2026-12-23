import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base64, clipSize, jobText, readWorkflow, running, validateWish, videoRequest, wishDefaults } from '../ai-video.js';

const server = { kind: 'fal', url: '', key: 'k', models: { words: 'a/text', pictures: 'a/image', clip: '' }, lines: 720, workflows: {}, output: [1920, 1080] };

test('clip sizes follow the shape in steps of 16', () => {
  assert.deepEqual(clipSize('16:9', 720), [1280, 720]);
  assert.deepEqual(clipSize('9:16', 480), [480, 848]);
  assert.deepEqual(clipSize('output', 1080, [3840, 1080]), [3840, 1088]);
  assert.deepEqual(clipSize('output', 480, [10000, 100]), [1920, 480]);
});
test('a request carries the model for its source and the camera move', () => {
  const r = videoRequest({ ...wishDefaults, prompt: 'a sea ', camera: 'in', extra: '{"mood":1}' }, server, {});
  assert.equal(r.model, 'a/text');
  assert.equal(r.prompt, 'a sea, slow camera push in');
  assert.deepEqual([r.width, r.height, r.extra, r.key], [1280, 720, { mood: 1 }, 'k']);
  const p = videoRequest({ ...wishDefaults, from: 'pictures' }, server, { start: 'AA', end: 'BB', video: 'CC' });
  assert.deepEqual([p.model, p.start, p.end, p.video], ['a/image', 'AA', 'BB', undefined]);
});
test('what is missing is said before anything is sent', () => {
  const ask = (wish, files = {}, s = server) => () => videoRequest({ ...wishDefaults, ...wish }, s, files);
  assert.throws(ask({}), /Type what/);
  assert.throws(ask({ from: 'pictures' }), /start picture/);
  assert.throws(ask({ from: 'clip' }), /Choose a clip/);
  assert.throws(ask({ from: 'clip' }, { video: 'A' }), /Enter a model for “A clip/);
  assert.throws(ask({ prompt: 'x', extra: '[1]' }), /More options/);
  assert.throws(ask({ prompt: 'x' }, {}, { ...server, kind: 'comfyui' }), /ComfyUI workflow/);
});
test('only workflows in API format are taken', () => {
  assert.equal(readWorkflow('a.json', '{"1":{"class_type":"X","inputs":{}}}').name, 'a.json');
  assert.throws(() => readWorkflow('a.json', '{"nodes":[],"links":[]}'), /Export \(API\)/);
  for (const bad of ['', '{}', '[1]', '{"1":null}']) assert.throws(() => readWorkflow('a.json', bad), /not a ComfyUI/);
});
test('saved wishes are checked and jobs are told in words', async () => {
  assert.deepEqual(validateWish({ from: 'x', seconds: 900, camera: 'spin', prompt: 5 }), { ...wishDefaults, seconds: 60 });
  assert.equal(jobText({ state: 'waiting', note: '2 before it', error: '', seconds: 65 }), 'Waiting for its turn (2 before it) · 1:05');
  assert.equal(jobText({ state: 'failed', note: '', error: 'No.', seconds: 5 }), 'Failed: No.');
  assert.equal(running({ state: 'fetching' }), true);
  assert.equal(await base64(new Blob([new Uint8Array(70000).fill(65)])), Buffer.alloc(70000, 65).toString('base64'));
});
