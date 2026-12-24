// With sign-in on, the phone remote asks for a name and password, not the PIN.
// Starts its own launcher with sign-in on and a throwaway accounts file.
//   node tests/remote-signin-smoke.cjs
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const { spawn, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const python = ['python3', 'python', 'py'].find((cmd) => spawnSync(cmd, ['--version'], { timeout: 3000 }).status === 0);
const port = 21000 + Math.floor(Math.random() * 11000); // Below the ports Linux hands out by itself.
const remotePort = port + 1;
const url = `http://127.0.0.1:${port}/`;

async function test() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-remote-'));
  const server = spawn(python, ['launch.py', '--no-browser', '--accounts', '--port', String(port)], {
    cwd: root,
    env: { ...process.env, EIDOLARIUM_DATA: data, EIDOLARIUM_ADMIN_USER: 'admin', EIDOLARIUM_ADMIN_PASSWORD: 'admin password' },
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    server.stdout.on('data', (d) => String(d).includes('ready') && (clearTimeout(timer), resolve()));
    let said = '';
    server.stderr.on('data', (d) => (said += d));
    server.on('exit', (code) => reject(new Error('server exited ' + code + '\n' + said)));
  });
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'],
  });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.waitForURL(/login\.html/);
    await p.fill('#username', 'admin');
    await p.fill('#password', 'admin password');
    await p.click('#submit');
    await p.waitForURL((u) => !u.pathname.endsWith('login.html'));
    await waitForStudio(p);
    await p.goto(url + '#settings');
    await p.locator('#settings-bridge-status .cx-status[data-tone="ok"]').waitFor();
    await p.fill('#setting-bridge-remotePort', String(remotePort));
    await p.press('#setting-bridge-remotePort', 'Tab');
    await p.check('#setting-bridge-remoteEnabled');
    await p.locator('.cx-pin', { hasText: 'Sign in with an Eidolarium name and password' }).waitFor();
    const pin = await p.evaluate(async () => (await (await fetch('/api/info')).json()).pin);
    assert.equal(pin, null, 'the PIN is not shown when it is not used');

    const r = await browser.newPage({ viewport: { width: 390, height: 844 } });
    r.on('pageerror', (e) => errors.push('remote: ' + e.message));
    await r.goto(`http://127.0.0.1:${remotePort}/`);
    await r.locator('#username').waitFor();
    assert.equal(await r.isVisible('#pin'), false);
    assert.match(await r.textContent('#login-hint'), /name and password/);
    await r.fill('#username', 'admin');
    await r.fill('#password', 'wrong password');
    await r.click('#login button');
    await r.locator('#login-error', { hasText: 'Wrong name or password' }).waitFor();
    await r.fill('#password', 'admin password');
    await r.click('#login button');
    await r.locator('#app').waitFor();
    await r.waitForFunction(() => document.getElementById('scene').textContent !== '—');
    assert.equal(await r.inputValue('#password'), '');

    // Commands from the signed-in phone reach the studio.
    const before = await p.textContent('#scene-name');
    await r.click('[data-act="nextScene"]');
    await p.waitForFunction((b) => document.getElementById('scene-name').textContent !== b, before);

    // A reload signs in again with the saved token.
    await r.reload();
    await r.locator('#app').waitFor();
    assert.equal(await r.textContent('#logout'), 'Sign out');

    // Signing out ends the session on the server too.
    const token = await r.evaluate(() => localStorage.getItem('eidolarium-remote-token'));
    await r.click('#logout');
    await r.locator('#login').waitFor();
    await r.waitForFunction(
      async (t) => (await fetch('/api/state', { headers: { 'X-Eidolarium-Token': t } })).status === 401,
      token,
    );
    assert.equal(await r.evaluate(() => localStorage.getItem('eidolarium-remote-token')), null);
    assert.deepEqual(errors, []);
    console.log('remote-signin-smoke: ok');
  } finally {
    await browser.close();
    server.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
}

test().catch((e) => {
  console.error(e);
  process.exit(1);
});
