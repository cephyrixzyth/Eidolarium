import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import link from '../companion/link.js';

const { StudioLink, eventReader, variablesOf } = link;

test('variables of a state', () => {
  const v = variablesOf({ show: 'Gala', scene: 'Prism', cueIndex: 1, cues: ['One', 'Two', 'Three'], bpm: 128, dimmer: 0.5, playing: true, track: { artist: 'A', title: 'B' } });
  assert.deepEqual([v.cue_number, v.cue_name, v.next_cue_name, v.cue_count, v.dimmer, v.track], [2, 'Two', 'Three', 3, 50, 'A - B']);
  assert.equal(variablesOf({ cueIndex: -1 }).cue_number, '');
});

test('messages are put together from pieces', () => {
  const got = [];
  const read = eventReader((m) => got.push(m.a));
  for (const piece of [': hello\n\ndata: {"a"', ':1}\n', '\ndata: oops\n\ndata: {"a":2}\r\n\r\n']) read(piece);
  assert.deepEqual(got, [1, 2]);
});

test('it follows the studio, sends commands and reports a wrong PIN', async () => {
  const seen = [];
  const server = http.createServer((q, r) => {
    if (q.headers['x-eidolarium-pin'] !== '2468') return r.writeHead(401).end('{}');
    if (q.url === '/api/stream') {
      r.writeHead(200, { 'Content-Type': 'text/event-stream' });
      return r.write('data: {"kind":"state","state":{"scene":"Prism"}}\n\n');
    }
    let body = '';
    q.on('data', (d) => (body += d)).on('end', () => (seen.push(JSON.parse(body)), r.end('{"ok":true}')));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const address = 'http://127.0.0.1:' + server.address().port;
  let good;
  const state = await new Promise((resolve) => (good = new StudioLink({ http: { http, https }, address, pin: '2468', onState: resolve, onStatus() {} })));
  assert.equal(state.scene, 'Prism');
  good.send({ type: 'cue', index: 3 });
  while (!seen.length) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(seen, [{ type: 'cue', index: 3 }]);
  let bad;
  const kind = await new Promise((resolve) => (bad = new StudioLink({ http: { http, https }, address, pin: '1', onState() {}, onStatus: resolve })));
  assert.equal(kind, 'pin');
  good.stop();
  bad.stop();
  server.closeAllConnections();
  server.close();
});
