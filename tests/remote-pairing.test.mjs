import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pairingUrl, qrSvg } from '../connections-ui.js';
import { decodeGrid } from '../qr-read.js';

test('the QR pairing address carries the PIN in the hash, never the query', () => {
  assert.equal(pairingUrl('http://192.168.1.5:4864/', '123456'), 'http://192.168.1.5:4864/#pin=123456');
  assert.equal(pairingUrl('http://192.168.1.5:4864/#old', '0042'), 'http://192.168.1.5:4864/#pin=0042');
  assert.equal(pairingUrl('http://192.168.1.5:4864/', ''), 'http://192.168.1.5:4864/', 'account sign-in: no PIN');
});

test('the phone remote reads the PIN from the hash and clears it', () => {
  const src = readFileSync(new URL('../control.js', import.meta.url), 'utf8');
  const m = /const paired = (\/.*\/)\.exec\(location\.hash\)/.exec(src);
  assert.ok(m, 'control.js looks for #pin=');
  const re = eval(m[1]);
  assert.equal(re.exec('#pin=123456')[1], '123456');
  assert.equal(re.exec('#a=1&pin=0042')[1], '0042');
  assert.equal(re.exec('#pin=12'), null);
  assert.match(src, /history\.replaceState\(null, '', location\.pathname \+ location\.search\)/);
});

test('the pairing picture holds the address', async () => {
  const url = 'http://192.168.100.250:4864/stage.html#pin=12345678&timers',
    svg = await qrSvg(url);
  const size = Number(/viewBox="0 0 (\d+) /.exec(svg)[1]) - 8,
    rows = Array.from({ length: size }, () => Array(size).fill(false));
  for (const [, x, y] of svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) rows[y - 4][x - 4] = true;
  assert.equal(decodeGrid(rows), url);
});
