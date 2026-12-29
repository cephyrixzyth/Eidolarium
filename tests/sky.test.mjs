import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { altitude, angleBetween, azimuth, century, direction, horizon, moonAt, moonPhase, planetAt, projector, shower, starColour, sunAt } from '../sky-model.js';
import { sunMinutes } from '../schedule.js';

const at = (s) => century(Date.parse(s));
test('the moon covered the sun over Texas in April 2024, and was full in January 2025', () => {
  assert.ok(angleBetween(sunAt(at('2024-04-08T18:21Z')), moonAt(at('2024-04-08T18:21Z'))) < 0.6);
  assert.ok(moonPhase(at('2024-04-08T18:21Z')).lit < 0.001);
  assert.ok(moonPhase(at('2025-01-13T22:27Z')).lit > 0.997);
  assert.equal(moonPhase(at('2025-01-07T00:00Z')).grows, true);
  assert.equal(moonPhase(at('2025-01-20T00:00Z')).grows, false);
});
test('Jupiter and Saturn met in December 2020, Mars stood opposite the sun in January 2025', () => {
  assert.ok(angleBetween(planetAt('Jupiter', at('2020-12-21T18:00Z')), planetAt('Saturn', at('2020-12-21T18:00Z'))) < 0.25);
  assert.ok(angleBetween(planetAt('Mars', at('2025-01-16T02:00Z')), sunAt(at('2025-01-16T02:00Z'))) > 174);
  assert.ok(angleBetween(planetAt('Venus', at('2025-01-10T00:00Z')), sunAt(at('2025-01-10T00:00Z'))) > 46.5, 'Venus at its farthest');
});
test('the pole star stands as high as the place is north, and the sun sets when it should', () => {
  const amsterdam = { lat: 52.37, lon: 4.9 };
  const pole = horizon(Date.parse('2026-05-01T21:00Z'), amsterdam)(direction(37.95, 89.264));
  assert.ok(Math.abs(altitude(pole) - 52.37) < 0.8 && Math.min(azimuth(pole), 360 - azimuth(pole)) < 1.3);
  const sets = sunMinutes(2026, 6, 21, amsterdam, 'sunset'),
    ms = Date.UTC(2026, 5, 21) + sets * 60000,
    sun = horizon(ms, amsterdam)(sunAt(century(ms)));
  assert.ok(Math.abs(altitude(sun) + 0.83) < 0.4, 'the sun is ' + altitude(sun));
  assert.ok(Math.abs(azimuth(sun) - 312) < 2);
});
test('the dome has north at the top and east on the left; a look south has the south in the middle', () => {
  const dome = projector({ view: 'dome', turn: 0 });
  const near = (p, q) => assert.ok(p.every((v, i) => Math.abs(v - q[i]) < 1e-9), p + ' ' + q);
  near(dome([0, 1, 0]), [0, -1]);
  near(dome([1, 0, 0]), [-1, 0]);
  near(dome([0, 0, 1]), [0, 0]);
  assert.equal(dome([0, 0, -1]), null);
  const south = projector({ view: 'look', toward: 180, height: 0, field: 90, turn: 0 });
  near(south([0, -1, 0]), [0, 0]);
  near(south([0, -Math.SQRT1_2, Math.SQRT1_2]), [0, -1]);
  assert.ok(south([-0.1, -0.99, 0])[0] > 0, 'west is on the right');
  assert.equal(south([0, 1, 0]), null);
});
test('shooting stars and the colours of stars', () => {
  assert.equal(shower(Date.parse('2026-08-12T22:00Z')).name, 'Perseids');
  assert.equal(shower(Date.parse('2026-12-14T00:00Z')).name, 'Geminids');
  assert.equal(shower(Date.parse('2026-03-10T00:00Z')).name, '');
  const [blue, red] = [starColour(-0.2), starColour(1.8)];
  assert.ok(blue[2] === 255 && blue[0] < 200 && red[0] === 255 && red[2] < 150);
});
test('the catalogue holds its stars where they belong', () => {
  const sky = JSON.parse(readFileSync(new URL('../vendor/sky-0.7.35.json', import.meta.url)));
  const b = Buffer.from(sky.stars, 'base64'),
    s = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  assert.equal(s.length / 4, 5044);
  assert.equal(sky.named[0], 'Sirius');
  assert.ok(angleBetween(direction(s[0] / 180, s[1] / 360), direction(101.287, -16.716)) < 0.01);
  assert.equal(s[2] / 100, -1.44);
  assert.equal(new Set(sky.constellations.map((c) => c.id)).size, 88);
});
