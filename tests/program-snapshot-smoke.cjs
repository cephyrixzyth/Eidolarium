// A script or the MCP server can ask the open studio for a still of the program.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

// Width and height from the JPEG frame header.
function jpegSize(buf) {
  assert.equal(buf.readUInt16BE(0), 0xffd8, 'starts like a JPEG');
  for (let i = 2; i + 9 < buf.length; ) {
    const marker = buf.readUInt16BE(i);
    if (marker >= 0xffc0 && marker <= 0xffc3) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  throw new Error('No JPEG frame header');
}

function mcpSnapshot(width) {
  return new Promise((resolve, reject) => {
    const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const proc = spawn(python, ['-I', path.join(__dirname, '..', 'eidolarium_mcp.py')], { env: { ...process.env, EIDOLARIUM_URL: url } });
    let out = '';
    proc.stdout.on('data', (d) => {
      out += d;
      const answer = out
        .split('\n')
        .slice(0, -1)
        .map((l) => JSON.parse(l))
        .find((m) => m.id === 2);
      if (answer) {
        proc.stdin.end();
        resolve(answer.result);
      }
    });
    proc.on('error', reject);
    const send = (m) => proc.stdin.write(JSON.stringify(m) + '\n');
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } } });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_program_snapshot', arguments: { width } } });
    setTimeout(() => reject(new Error('MCP server did not answer: ' + out.slice(0, 400))), 15000).unref();
  });
}

async function test() {
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.waitForFunction(() => document.querySelector('#program')?.width > 0);
    const ratio = await p.evaluate(() => {
      const c = document.querySelector('#program');
      return c.height / c.width;
    });

    const res = await fetch(url + 'api/snapshot.jpg?width=640');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/jpeg');
    const size = jpegSize(Buffer.from(await res.arrayBuffer()));
    assert.equal(size.width, 640);
    assert.ok(Math.abs(size.height - Math.round(640 * ratio)) <= 1, 'keeps the program shape');
    assert.equal((await fetch(url + 'api/snapshot.jpg?width=20')).status, 400);

    const result = await mcpSnapshot(320);
    assert.equal(result.isError, false);
    assert.equal(result.content[0].type, 'image');
    assert.equal(jpegSize(Buffer.from(result.content[0].data, 'base64')).width, 320);

    await p.close();
    assert.equal((await fetch(url + 'api/snapshot.jpg?width=320')).status, 503);
    assert.deepEqual(errors, []);
    console.log('program-snapshot-smoke: ok');
  } finally {
    await browser.close();
  }
}

test().catch((e) => {
  console.error(e);
  process.exit(1);
});
