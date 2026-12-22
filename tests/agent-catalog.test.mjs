import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CATALOG, catalogText } from '../tools/build-agent-catalog.mjs';

test('the catalog for assistants matches the studio (node tools/build-agent-catalog.mjs)', () => {
  assert.equal(fs.readFileSync(CATALOG, 'utf8').replace(/\r\n/g, '\n'), catalogText());
});
