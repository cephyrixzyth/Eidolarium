import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAudioOffer } from '../audiotheca-input.js';

test('accepts a send-only audio offer and rejects video and unexpected directions', () => {
  const sdp = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendonly\r\n';
  assert.deepEqual(parseAudioOffer(JSON.stringify({ type: 'offer', sdp })), { type: 'offer', sdp });
  for (const bad of [
    { type: 'answer', sdp },
    { type: 'offer', sdp: sdp.replace('sendonly', 'sendrecv') },
    { type: 'offer', sdp: sdp + 'm=video 9 UDP/TLS/RTP/SAVPF 96\r\n' },
  ]) assert.throws(() => parseAudioOffer(JSON.stringify(bad)), /audio offer/);
});
