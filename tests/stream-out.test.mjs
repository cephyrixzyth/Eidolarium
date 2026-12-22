import test from 'node:test';
import assert from 'node:assert/strict';
import { clockText, h264First, streamProblem } from '../stream-out.js';
import { freeName, isPhoneChoice, phoneLabel } from '../phone-camera.js';

test('a stream needs an address that fits its kind', () => {
  const v = (kind, url, key = '') => streamProblem({ 'stream.kind': kind, 'stream.url': url, 'stream.key': key });
  assert.equal(v('rtmp', 'rtmps://live.example/app', 'k'), '');
  assert.equal(v('srt', ' srt://10.0.0.1:9000 '), '');
  assert.equal(v('whip', 'https://live.example/whip'), '');
  assert.match(v('rtmp', ''), /Enter the server address/);
  assert.match(v('rtmp', 'https://live.example'), /rtmp:/);
  assert.match(v('whip', 'rtmp://live.example'), /https:/);
  assert.match(v('rtmp', 'rtmp://live.example/app', 'two words'), /spaces/);
});

test('time on air', () => {
  assert.equal(clockText(0), '00:00');
  assert.equal(clockText(754.9), '12:34');
  assert.equal(clockText(3600 * 2 + 65), '2:01:05');
});

test('H.264 comes first and nothing is lost', () => {
  const list = ['video/VP8', 'video/rtx', 'video/H264', 'video/AV1', 'video/H264'].map((mimeType) => ({ mimeType }));
  assert.deepEqual(h264First(list).map((c) => c.mimeType), ['video/H264', 'video/H264', 'video/VP8', 'video/rtx', 'video/AV1']);
});

test('phone choices', () => {
  assert.ok(isPhoneChoice('phone') && isPhoneChoice('phone:Pixel 9'));
  assert.ok(!isPhoneChoice('phone:') && !isPhoneChoice('') && !isPhoneChoice('phoney'));
  assert.equal(phoneLabel('phone:Pixel 9'), 'Phone: Pixel 9');
  assert.equal(freeName('iPhone', ['iPhone', 'iPhone 2']), 'iPhone 3');
});
