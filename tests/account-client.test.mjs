import test from 'node:test';
import assert from 'node:assert/strict';
import { safeNext } from '../account-client.js';

test('sign-in returns only to pages on this server', () => {
  assert.equal(safeNext('/output.html?display=2'), '/output.html?display=2');
  for (const bad of ['https://other.example/', '//other.example', '/\\other.example', '/\t/other.example', '/\n/other.example', '/\u0000x', '', null])
    assert.equal(safeNext(bad), '/', JSON.stringify(bad));
});
