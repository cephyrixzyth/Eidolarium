import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pairingUrl } from '../connections-ui.js';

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

test('the QR library is vendored with its licence', () => {
  assert.match(readFileSync(new URL('../vendor/qrcode-generator.LICENSE', import.meta.url), 'utf8'), /MIT License/);
  assert.match(readFileSync(new URL('../vendor/SOURCES.md', import.meta.url), 'utf8'), /qrcode-generator-2\.0\.4\.js/);
});
