// Scene parameters panel and per-parameter animation: an ISF scene's own inputs
// change the picture, survive a reload, can be animated, and a slider's menu
// animates a studio control. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

const shader = `/*{"ISFVSN":"2","CREDIT":"Test, MIT licence","INPUTS":[
{"NAME":"level","LABEL":"Level","TYPE":"float","MIN":0,"MAX":1,"DEFAULT":1},
{"NAME":"red","LABEL":"Red only","TYPE":"bool","DEFAULT":false},
{"NAME":"tint","LABEL":"Tint","TYPE":"color","DEFAULT":[0,1,0,1]},
{"NAME":"side","LABEL":"Side","TYPE":"long","VALUES":[0,1],"LABELS":["Whole","Half"],"DEFAULT":0},
{"NAME":"spot","LABEL":"Spot","TYPE":"point2D","DEFAULT":[0.5,0.5]}]}*/
void main(){ vec3 c = red ? vec3(1.,0.,0.) : tint.rgb; gl_FragColor = vec4(c*level*(side==1?step(.5,isf_FragNormCoord.x):1.),1.); }`;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    // A built-in scene offers an adjustable copy instead.
    await p.waitForSelector('#scene-params-copy');
    await p.setInputFiles('#preset-file', { name: 'Params.fs', mimeType: 'text/plain', buffer: Buffer.from(shader) });
    await p.waitForFunction(() => document.querySelectorAll('#scene-params-panel .sp-group').length === 2);
    const pixel = () =>
      p.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = c.height = 2;
        const x = c.getContext('2d');
        x.drawImage(document.getElementById('program'), 0, 0, 2, 2);
        return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3);
      });
    const until = async (test, what) => {
      for (let i = 0; i < 80; i++) {
        if (test(await pixel())) return;
        await p.waitForTimeout(100);
      }
      assert.fail(what + ': ' + (await pixel()));
    };
    await until(([r, g]) => g > 200 && r < 40, 'the shader is green');
    const set = (id, value) =>
      p.evaluate(
        ([i, v]) => {
          const n = document.getElementById(i);
          n.value = v;
          n.dispatchEvent(new Event('input', { bubbles: true }));
          n.dispatchEvent(new Event('change', { bubbles: true }));
        },
        [id, value],
      );
    await set('scene-param-1', '0.5');
    await until(([, g]) => g > 90 && g < 160, 'half level');
    await p.check('#scene-param-2');
    await until(([r, g]) => r > 90 && g < 40, 'red switch');
    await p.uncheck('#scene-param-2');
    await set('scene-param-3', '#0000ff');
    await until(([, g, b]) => b > 90 && g < 40, 'blue tint');
    await p.selectOption('#scene-param-4', { label: 'Half' });
    await until(([, , b]) => b < 20, 'left half is dark');
    await p.selectOption('#scene-param-4', { label: 'Whole' });
    await p.waitForTimeout(2600);
    const saved = await p.evaluate(() => Object.values(JSON.parse(localStorage.getItem('eidolarium.show.v1')).sceneParams)[0]);
    assert.equal(Object.keys(saved).length, 4);
    await p.reload();
    await waitForStudio(p);
    assert.equal(await p.inputValue('#scene-param-1'), '0.5');
    await until(([, g, b]) => b > 90 && b < 160 && g < 40, 'values return with the show');

    // Animate the level: the picture moves, the stored value stays.
    await p.locator('#scene-param-1').locator('xpath=ancestor::div[contains(@class,"sp-line")]//button').click();
    await p.waitForSelector('#animation-editor');
    await p.selectOption('#anim-unit', 's');
    await p.fill('#anim-duration', '1');
    await p.press('#anim-duration', 'Tab');
    await p.fill('#anim-from', '0');
    await p.press('#anim-from', 'Tab');
    await p.fill('#anim-to', '100');
    await p.press('#anim-to', 'Tab');
    await until(([, , b]) => b > 210, 'animated up');
    await until(([, , b]) => b < 60, 'animated down');
    await p.click('#anim-close');
    assert.equal(await p.inputValue('#scene-param-1'), '0.5');
    assert.equal(await p.locator('#animations .sp-anim').count(), 1);
    // Any studio slider: from its menu.
    await p.locator('#param-hue').click({ button: 'right' });
    await p.click('.pc-menu button:has-text("Animate…")');
    await p.selectOption('#anim-preset', 'cue-rise');
    assert.equal(await p.inputValue('#anim-start'), 'cue');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('#animations .sp-anim').count(), 2);
    assert.equal(await p.locator('#animations .sp-anim.running').count(), 1);
    await p.click('#animation-2-play');
    await p.waitForFunction(() => document.querySelectorAll('#animations .sp-anim.running').length === 2);
    await p.click('#animation-1-remove');
    await until(([, , b]) => b > 90 && b < 160, 'back to the set value');
    await p.focus('#scene-param-1');
    await p.keyboard.press('d');
    await until(([, , b]) => b > 210, 'D resets one parameter');
    await p.click('#scene-params-reset');
    await until(([, g]) => g > 200, "back to the scene's own values");

    // MilkDrop: the preset's own values.
    await p.setInputFiles('#preset-file', 'examples/chromatic-relay.milk');
    await p.waitForFunction(() => /MilkDrop preset/.test(document.querySelector('#scene-params-panel .sp-group summary')?.textContent || ''), null, { timeout: 20000 });
    await set('scene-param-1', '0.9');
    await p.waitForTimeout(500);
    assert.equal(await p.evaluate(() => document.getElementById('notice')?.textContent.includes('could not be drawn') || false), false);
    assert.deepEqual(errors, []);
    console.log('scene params smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
