import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanStreams, isStreamChoice, openNetworkStream, streamChoice, streamLabel } from '../stream-input.js';

test('names of network cameras are one of a kind', () => {
  assert.deepEqual(cleanStreams([{ name: ' Door ', address: ' rtsp://a/1 ' }, { name: 'door' }, {}, null]), [
    { name: 'Door', address: 'rtsp://a/1' },
    { name: 'door 2', address: '' },
    { name: 'Camera 3', address: '' },
  ]);
  assert.equal(streamLabel(streamChoice('Door')), 'Network: Door');
  assert.equal(isStreamChoice('stream:'), false);
});
test('what is wrong is said before anything opens', async () => {
  const options = { streams: [{ name: 'Door', address: 'x' }], doc: {} };
  await assert.rejects(openNetworkStream('stream:Gate', options), /no network camera called Gate/);
  await assert.rejects(openNetworkStream('stream:Door', { ...options, fetcher: async () => ({ ok: false }) }), /need the launcher/);
  await assert.rejects(openNetworkStream('stream:Door', { ...options, fetcher: async () => ({ ok: true, json: async () => ({ error: 'Not an address.' }) }) }), /Not an address/);
});
