// Particle life and the swarm: creatures move and answer the hand, and the swarm
// forms its shapes, words and pictures. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL('guide.html', base).href);
    const seen = await page.evaluate(async () => {
      const { lifeLab } = await import('./life-lab.js');
      const { swarmLab } = await import('./swarm-lab.js');
      const { newLayer } = await import('./artwork.js');
      const { DEFAULTS } = await import('./project.js');
      const W = 320,
        H = 180,
        quiet = { bass: 0, hit: 0, level: 0 };
      const make = (lab, more, prepared = null) => {
        const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
        c.getContext('2d', { willReadFrequently: true });
        return { c, player: lab.createPlayer(c, lab.validate(more), prepared, {}) };
      };
      // How much light falls into a part of the picture, given as shares.
      const light = (c, x = 0, y = 0, w = 1, h = 1) => {
        const d = c.getContext('2d').getImageData(x * W, y * H, w * W, h * H).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) n += ((d[i] + d[i + 1] + d[i + 2]) * d[i + 3]) / 255 / 765;
        return n / (d.length / 4);
      };
      const out = { layers: [(await newLayer('life')).engine, (await newLayer('swarm')).engine] };
      {
        const { c, player } = make(lifeLab, { trail: 0 });
        const run = (from, to, more) => {
          for (let i = from; i < to; i++) player.render(i / 30, DEFAULTS, quiet, more);
        };
        run(0, 60);
        out.life = light(c);
        out.before = light(c, 0.7, 0.3, 0.2, 0.4);
        run(60, 150, { hand: 1, handX: 0.8, handY: 0.5 });
        out.drawn = light(c, 0.7, 0.3, 0.2, 0.4);
        run(150, 210, { hand: -1, handX: 0.8, handY: 0.5 });
        out.driven = light(c, 0.7, 0.3, 0.2, 0.4);
        player.dispose();
      }
      const swarm = { clock: 'control', breath: 0, twinkle: 0, response: 0, trail: 0, look: 'disc', zoom: 1, palette: [{ at: 0, color: '#ffffff' }, { at: 1, color: '#ffffff' }] };
      {
        const { c, player } = make(swarmLab, { ...swarm, shapes: 'ground\nring\nIII' });
        const at = (step) => player.render(step, DEFAULTS, quiet, { step });
        at(0);
        out.ground = [light(c, 0, 0.8, 1, 0.2), light(c, 0, 0, 1, 0.7)];
        at(1);
        out.ring = [light(c, 0.2, 0, 0.6, 1), light(c, 0.4, 0.3, 0.2, 0.4)];
        at(2);
        out.word = [light(c, 0.2, 0.3, 0.6, 0.4), light(c, 0, 0, 1, 0.2)];
        player.render(3, DEFAULTS, quiet, { step: 2, hand: 1, handX: 0.5, handY: 0.5 });
        out.pushed = light(c, 0.45, 0.4, 0.1, 0.2);
        player.dispose();
      }
      {
        // A picture with a black background: red on the left, green on the right.
        const p = Object.assign(document.createElement('canvas'), { width: 80, height: 40 }),
          g = p.getContext('2d');
        g.fillRect(0, 0, 80, 40);
        g.fillStyle = '#f00';
        g.fillRect(4, 4, 28, 32);
        g.fillStyle = '#0f0';
        g.fillRect(48, 4, 28, 32);
        const settings = { ...swarm, shapes: 'picture', colouring: 'own', count: 2000, picture: { name: 'Two', data: p.toDataURL('image/png'), width: 80, height: 40 } };
        const { c, player } = make(swarmLab, settings, await swarmLab.prepare(swarmLab.validate(settings)));
        player.render(0, DEFAULTS, quiet);
        const mean = (x) => {
          const d = c.getContext('2d').getImageData(x * W, H / 2 - 10, 20, 20).data,
            sum = [0, 0, 0];
          for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += (d[i + k] * d[i + 3]) / 255;
          return sum.map((v) => Math.round(v / 400));
        };
        out.picture = [mean(0.3), mean(0.47), mean(0.65)];
        player.dispose();
      }
      {
        // The editors: one number of the table makes it the user's own; a shape is added to the list.
        const host = document.body.appendChild(document.createElement('div'));
        let life, swarmed;
        const closeLife = lifeLab.mountEditor(host, lifeLab.defaults(), (s) => (life = s));
        const cell = host.querySelector('table input');
        cell.value = '0.5';
        cell.dispatchEvent(new Event('change'));
        out.table = [life.rules, life.own[0], life.own[1] !== 0];
        closeLife();
        const closeSwarm = swarmLab.mountEditor(host, swarmLab.defaults(), (s) => (swarmed = s));
        const add = host.querySelector('[aria-label="Add a shape"]');
        add.value = 'moon';
        add.dispatchEvent(new Event('change'));
        out.added = swarmed.shapes.split('\n').at(-1);
        closeSwarm();
        host.remove();
      }
      return out;
    });
    assert.deepEqual(seen.layers, ['life', 'swarm']);
    assert.ok(seen.life > 0.01, 'life is drawn: ' + seen.life);
    assert.ok(seen.drawn > seen.before * 1.3, 'the hand draws in: ' + [seen.before, seen.drawn]);
    assert.ok(seen.driven < seen.drawn * 0.6, 'the hand drives away: ' + [seen.drawn, seen.driven]);
    assert.ok(seen.ground[0] > 0.05 && seen.ground[1] < 0.001, 'on the ground: ' + seen.ground);
    assert.ok(seen.ring[0] > 0.05 && seen.ring[1] < 0.001, 'the ring is empty inside: ' + seen.ring);
    assert.ok(seen.word[0] > 0.05 && seen.word[1] < 0.001, 'the word: ' + seen.word);
    assert.ok(seen.pushed < 0.01, 'the hand pushes away: ' + seen.pushed);
    const [left, middle, right] = seen.picture;
    assert.ok(left[0] > 100 && left[1] < 20 && right[1] > 100 && right[0] < 20 && middle[0] + middle[1] < 20, 'the picture: ' + JSON.stringify(seen.picture));
    assert.deepEqual(seen.table, ['own', 0.5, true]);
    assert.equal(seen.added, 'moon');
    assert.deepEqual(errors, []);
    console.log('Particle life and swarm smoke passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
