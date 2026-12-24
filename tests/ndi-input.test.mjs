import test from 'node:test';
import assert from 'node:assert/strict';
import { frameUrl, isNdiChoice, launcherRestarted, listNdiSources, ndiChoice, openFrameStream, readFrame } from '../ndi-input.js';

const frameResponse = (width, height, seq, bytes) =>
  new Response(bytes, {
    status: 200,
    headers: { 'X-Frame-Width': String(width), 'X-Frame-Height': String(height), 'X-Frame-Seq': String(seq) },
  });

test('NDI choices round-trip through the live video picker value', () => {
  assert.equal(ndiChoice('STUDIO (Cam 1)'), 'ndi:STUDIO (Cam 1)');
  assert.ok(isNdiChoice('ndi:STUDIO (Cam 1)'));
  for (const other of ['', 'screen', 'ndi:', 'abc123', null]) assert.equal(isNdiChoice(other), false);
});

test('frame URLs escape the source name and clamp the cursor', () => {
  assert.equal(frameUrl('A & B (x)', 12), '/api/video-in/frame?source=A%20%26%20B%20(x)&after=12');
  assert.equal(frameUrl('A', -3), '/api/video-in/frame?source=A&after=0');
  assert.equal(frameUrl('A', 1, true), '/api/video-in/frame?source=A&after=1&yuv=1');
});

test('readFrame returns pixels, null when nothing is newer, and rejects a bad size', async () => {
  const frame = await readFrame(frameResponse(2, 1, 5, new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255])));
  assert.deepEqual([frame.width, frame.height, frame.seq, frame.pixels.length], [2, 1, 5, 8]);
  const half = frameResponse(2, 1, 6, new Uint8Array(4));
  half.headers.set('X-Frame-Format', 'I422');
  assert.equal((await readFrame(half)).yuv, true);
  assert.equal(await readFrame(new Response(null, { status: 204 })), null);
  await assert.rejects(readFrame(frameResponse(2, 2, 1, new Uint8Array(8))), /did not match/);
  await assert.rejects(readFrame(new Response('no', { status: 403 })), /refused/);
});

test('listNdiSources is empty without the launcher and keeps only names', async () => {
  assert.deepEqual(await listNdiSources(async () => new Response('', { status: 404 })), []);
  assert.deepEqual(
    await listNdiSources(async () => {
      throw new TypeError('offline');
    }),
    [],
  );
  const ok = async () => Response.json({ available: true, sources: ['B', '', 3, 'A'] });
  assert.deepEqual(await listNdiSources(ok), ['B', 'A']);
});

const nothingNewer = (newest) =>
  new Response(null, { status: 204, headers: newest === undefined ? {} : { 'X-Frame-Seq': String(newest) } });

test('a restarted launcher is told apart from a source with nothing new', () => {
  assert.equal(launcherRestarted(nothingNewer(3), 900), true);
  assert.equal(launcherRestarted(nothingNewer(0), 900), true);
  assert.equal(launcherRestarted(nothingNewer(900), 900), false);
  assert.equal(launcherRestarted(nothingNewer(), 900), false); // An older launcher sends no number.
  assert.equal(launcherRestarted(frameResponse(1, 1, 3, new Uint8Array(4)), 900), false);
});

function fakeDocument() {
  const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
  const drawn = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ putImageData: (image) => drawn.push(image.data[0]) }),
    captureStream: () => ({ getVideoTracks: () => [track] }),
  };
  return { doc: { createElement: () => canvas }, track, drawn };
}

test('video input starts over after the launcher restarts and its frame numbers begin again', async (t) => {
  globalThis.ImageData ??= class { constructor(data) { this.data = data; } };
  const { doc, track, drawn } = fakeDocument();
  const asked = [];
  // Before the restart the launcher had reached frame 900; afterwards it is at 2.
  const answers = [
    () => frameResponse(1, 1, 900, new Uint8Array([10, 0, 0, 255])),
    () => nothingNewer(2),
    () => frameResponse(1, 1, 2, new Uint8Array([20, 0, 0, 255])),
  ];
  let finish;
  const done = new Promise((resolve) => (finish = resolve));
  const fetcher = async (url) => {
    asked.push(Number(new URL(url, 'http://x').searchParams.get('after')));
    const next = answers.shift();
    if (next) return next();
    track.stop();
    finish();
    return nothingNewer(2);
  };
  await openFrameStream((after) => frameUrl('A', after), 'the test source', { fetcher, doc });
  await done;
  assert.deepEqual(asked, [0, 900, 0, 2]);
  assert.deepEqual(drawn, [10, 20]);
});

test('a refused video input releases its stream', async () => {
  const { doc, track } = fakeDocument();
  await assert.rejects(
    openFrameStream((after) => frameUrl('A', after), 'the test source', { doc, fetcher: async () => new Response('no', { status: 403 }) }),
    /refused/,
  );
  assert.equal(track.readyState, 'ended');
});

test('a source that stops sending marks its track stalled, then resumed', async () => {
  globalThis.ImageData ??= class { constructor(data) { this.data = data; } };
  const { doc, track } = fakeDocument();
  const events = [];
  track.dispatchEvent = (e) => events.push(e.type);
  let n = 0,
    resume = false;
  const fetcher = async () => {
    n++;
    if (events.includes('eidolarium-resumed')) {
      track.stop();
      return nothingNewer(n);
    }
    if (n === 1 || resume) return frameResponse(1, 1, n, new Uint8Array([1, 0, 0, 255]));
    await new Promise((r) => setTimeout(r, 20));
    if (events.includes('eidolarium-stalled')) resume = true;
    return nothingNewer(1);
  };
  await openFrameStream((after) => frameUrl('A', after), 'the test source', { fetcher, doc });
  const until = Date.now() + 5000;
  while (track.readyState !== 'ended' && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(events, ['eidolarium-stalled', 'eidolarium-resumed']);
});
