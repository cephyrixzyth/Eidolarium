import test from 'node:test';
import assert from 'node:assert/strict';
import { isShareChoice, listShareSources, parseShareChoice, shareChoice, shareFrameUrl, shareLabel } from '../share-input.js';

test('Spout and Syphon choices round-trip through the live video picker value', () => {
  assert.equal(shareChoice('spout', 'Resolume: Main'), 'spout:Resolume: Main');
  assert.deepEqual(parseShareChoice('spout:Resolume: Main'), { kind: 'spout', name: 'Resolume: Main' });
  assert.deepEqual(parseShareChoice('syphon:App - Out'), { kind: 'syphon', name: 'App - Out' });
  assert.equal(shareLabel('syphon:App - Out'), 'Syphon: App - Out');
  for (const other of ['', 'spout:', 'ndi:Cam', 'screen', 'abc', null, 'constructor:x'])
    assert.equal(isShareChoice(other), false, String(other));
});

test('frame URLs carry the kind, escape the sender and clamp the cursor', () => {
  assert.equal(shareFrameUrl('spout', 'A & B', 7), '/api/share-in/frame?kind=spout&source=A%20%26%20B&after=7');
  assert.equal(shareFrameUrl('syphon', 'A', -1), '/api/share-in/frame?kind=syphon&source=A&after=0');
});

test('listShareSources returns picker values and is empty without the launcher', async () => {
  assert.deepEqual(await listShareSources(async () => new Response('', { status: 404 })), []);
  assert.deepEqual(
    await listShareSources(async () => {
      throw new TypeError('offline');
    }),
    [],
  );
  const ok = async () =>
    Response.json({
      spout: { available: true, sources: ['Arena', '', 4] },
      syphon: { available: false, error: 'Syphon works on macOS only.', sources: [] },
      other: { sources: ['X'] },
    });
  assert.deepEqual(await listShareSources(ok), ['spout:Arena']);
});
