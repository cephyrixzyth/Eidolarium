import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAudioFrame } from '../ndi-audio.js';

test('decodes planar stereo PCM and rejects incomplete frames', async () => {
  const pcm = new ArrayBuffer(16);
  [0.25, 0.5, -0.25, -0.5].forEach((v, i) => new DataView(pcm).setFloat32(i * 4, v, true));
  const headers = { 'X-Frame-Seq': '3', 'X-Audio-Sample-Rate': '48000', 'X-Audio-Channels': '2' };
  const result = await readAudioFrame(new Response(pcm, { headers }));
  assert.equal(result.seq, 3);
  assert.equal(result.rate, 48000);
  assert.deepEqual(result.planes.map((plane) => [...plane]), [[0.25, 0.5], [-0.25, -0.5]]);
  await assert.rejects(readAudioFrame(new Response(pcm.slice(0, 12), { headers })), /launcher audio frame/);
  assert.equal(await readAudioFrame(new Response(null, { status: 204 })), null);
});
