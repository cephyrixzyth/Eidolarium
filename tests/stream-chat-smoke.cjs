// The chat of a stream takes part: a launcher of its own reads a pretend Twitch.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { waitForStudio } = require('./readiness.cjs');
const root = path.resolve(__dirname, '..'),
  port = Number(process.env.EIDOLARIUM_CHAT_PORT) || 4931,
  python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

let chat = null,
  sent = 0;
const twitch = net.createServer((socket) => {
  chat = socket;
  socket.on('error', () => {});
  socket.on('data', (d) => String(d).includes('JOIN #dome') && socket.write('@room-id=1 :tmi.twitch.tv ROOMSTATE #dome\r\n'));
});
const say = (name, text, more = '') => chat.write(`@badges=;color=#33ccff;display-name=${name};id=m${++sent};user-id=${name};mod=0${more} :${name}!a@b PRIVMSG #dome :${text}\r\n`);

async function test() {
  await new Promise((r) => twitch.listen(0, '127.0.0.1', r));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-chat-'));
  const start = `import sys, stream_chat, launch
stream_chat.TWITCH = ("127.0.0.1", ${twitch.address().port})
make = stream_chat.StreamChat.__init__
stream_chat.StreamChat.__init__ = lambda self, *a, **k: make(self, *a, **dict(k, tls=False))
sys.exit(launch.main())`;
  const server = spawn(python, ['-c', start, '--no-browser', '--port', String(port)], { cwd: root, env: { ...process.env, EIDOLARIUM_DATA: data } });
  let said = '';
  server.stderr.on('data', (d) => (said += d));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start: ' + said)), 15000);
    server.stdout.on('data', (d) => String(d).includes('ready') && (clearTimeout(timer), resolve()));
    server.on('exit', (code) => reject(new Error('server exited ' + code + ': ' + said)));
  });
  const browser = await chromium.launch({ executablePath: process.env.EIDOLARIUM_CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.goto('http://127.0.0.1:' + port + '/');
    await p.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify({ 'chat.enabled': true, 'chat.twitch': 'https://www.twitch.tv/Dome', 'chat.say': 'ask', 'interface.view': 'full' }));
    });
    await p.reload();
    await waitForStudio(p);
    const panel = p.locator('#guests-panel'),
      box = panel.locator('#stream-chat');
    await box.locator('summary').click();
    await box.locator('#stream-chat-status', { hasText: 'Twitch: the chat is being read.' }).waitFor({ timeout: 15000 });

    // A vote, by number and by name.
    for (const [name, does] of [['Sea', 'cue 1'], ['Fire', 'cue 2']]) {
      await panel.locator('#guests-add').click();
      const row = panel.locator('.guest-choice').last();
      await row.locator('input').first().fill(name);
      await row.locator('input').last().fill(does);
      await row.locator('input').last().blur();
    }
    await panel.locator('#guests-start').click();
    await panel.locator('#guests-result', { hasText: 'Fire: 0' }).waitFor();
    say('Ana', '2');
    say('Bo', 'fire');
    say('Cy', 'I like the sea');
    await panel.locator('#guests-result', { hasText: 'Fire: 2 (100 %)' }).waitFor();
    await panel.locator('#guests-start').click();
    await p.getByText('The audience chose Fire.').first().waitFor();

    // A word on the picture, after a look at it.
    say('Ana', '!say Hello from home');
    await panel.locator('#guests-waiting').getByRole('button', { name: /^Show message/ }).click();
    await panel.locator('#guests-shown', { hasText: 'Hello from home' }).waitFor();

    // A rule, tried by hand and then set off by the chat.
    await box.locator('#stream-chat-add').click();
    const rule = box.locator('.stream-chat-rule');
    const does = rule.getByRole('textbox', { name: 'What rule 1 does' });
    await does.fill('do {text}');
    await does.blur();
    assert.equal(await does.evaluate((n) => n.checkValidity()), false);
    await does.fill('scene {text}');
    await does.blur();
    await rule.getByRole('spinbutton', { name: 'Then rests for, s of rule 1' }).fill('0');
    await rule.getByRole('spinbutton', { name: 'Then rests for, s of rule 1' }).blur();
    say('Bo', '!look No such scene');
    await p.getByText('Stream chat: There is no scene called No such scene.').first().waitFor();
    // Points, with the reward that was used last.
    await box.locator('#stream-chat-add').click();
    const second = rule.nth(1);
    say('Cy', 'more', ';custom-reward-id=reward-1');
    await box.locator('#stream-chat-log', { hasText: 'spent points: more' }).waitFor();
    await second.getByRole('combobox', { name: 'When of rule 2' }).selectOption('reward');
    await second.getByRole('button', { name: 'Use the last one' }).click();
    assert.equal(await second.getByRole('textbox', { name: 'Reward (empty for any) of rule 2' }).inputValue(), 'reward-1');
    await second.getByRole('textbox', { name: 'What rule 2 does' }).fill('do Blackout');
    await second.getByRole('textbox', { name: 'What rule 2 does' }).blur();
    say('Cy', 'dark please', ';custom-reward-id=reward-1');
    await p.waitForFunction(() => document.querySelector('#blackout').getAttribute('aria-pressed') === 'true' || document.querySelector('#blackout').classList.contains('active'));
    await p.locator('#blackout').click();

    // The chat on the picture; a message a moderator removes leaves the list.
    await p.locator('#overlay-kind').selectOption('chat');
    await p.locator('#overlay-add').click();
    const look = () => p.locator('#program').evaluate((c) => {
      const d = c.getContext('2d').getImageData(0, c.height * 0.3, c.width * 0.3, c.height * 0.5).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0x33) < 12 && Math.abs(d[i + 1] - 0xcc) < 12 && Math.abs(d[i + 2] - 0xff) < 12) sum++;
      return sum;
    });
    const before = await look();
    await p.locator('#overlay-list .seq-head').last().getByRole('button', { name: 'on screen' }).click();
    await p.waitForTimeout(900);
    assert.ok((await look()) > before + 20, 'the names are drawn in their colour');
    if (process.env.SHOT) await p.locator('#program').screenshot({ path: process.env.SHOT }), await box.screenshot({ path: process.env.SHOT.replace('.png', '-ui.png') });
    chat.write('@target-msg-id=m' + sent + ' :tmi.twitch.tv CLEARMSG #dome :x\r\n');
    await box.locator('#stream-chat-log', { hasText: 'dark please' }).waitFor({ state: 'hidden' });

    // The rules are saved with the show.
    await p.waitForTimeout(800);
    await p.reload();
    await waitForStudio(p);
    await box.locator('summary').click();
    await rule.nth(1).waitFor();
    assert.equal(await rule.first().getByRole('textbox', { name: 'What rule 1 does' }).inputValue(), 'scene {text}');
    assert.deepEqual(errors, []);
    console.log('Stream chat smoke test passed.');
  } finally {
    await browser.close();
    server.removeAllListeners('exit');
    server.kill();
    chat?.destroy();
    twitch.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
