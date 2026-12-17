import test from 'node:test';
import assert from 'node:assert/strict';
import { audioUrl } from '../audio.js';

test('only http and https stream addresses are accepted', () => {
  assert.equal(audioUrl(' https://radio.example/live.mp3 '), 'https://radio.example/live.mp3');
  assert.equal(audioUrl('http://10.0.0.5:8000/stream'), 'http://10.0.0.5:8000/stream');
  for (const bad of ['', 'radio.example', 'ftp://x/y', 'javascript:alert(1)', 'file:///etc/passwd', 'https://x/' + 'a'.repeat(2100)]) assert.equal(audioUrl(bad), '', bad);
});
