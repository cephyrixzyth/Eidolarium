// The real sky over a place at a moment, as an engine of the Workshop: stars,
// constellations, planets, the moon, the Milky Way and shooting stars.
import { buildForm, clamp, element, targets, validateOptions } from './lab-form.js';
import { createDots, pack, turnHue } from './dot-painter.js';
import { PLANETS, altitude, angleBetween, century, direction, horizon, moonAt, planetAt, projector, shower, starColour, sunAt } from './sky-model.js';

const PLACES = {
  own: 'My own place', Amsterdam: [52.37, 4.9], Athens: [37.98, 23.73], Auckland: [-36.85, 174.76], Bangkok: [13.76, 100.5], Beijing: [39.9, 116.4], Berlin: [52.52, 13.4], Brussels: [50.85, 4.35], 'Buenos Aires': [-34.6, -58.38], Cairo: [30.04, 31.24],
  'Cape Town': [-33.92, 18.42], Chicago: [41.88, -87.63], Delhi: [28.61, 77.21], Denver: [39.74, -104.99], Dubai: [25.2, 55.27], Honolulu: [21.31, -157.86], Istanbul: [41.01, 28.98], Lagos: [6.52, 3.38], Lisbon: [38.72, -9.14], London: [51.51, -0.13],
  'Los Angeles': [34.05, -118.24], Madrid: [40.42, -3.7], Melbourne: [-37.81, 144.96], 'Mexico City': [19.43, -99.13], Miami: [25.76, -80.19], Moscow: [55.76, 37.62], Mumbai: [19.08, 72.88], Nairobi: [-1.29, 36.82], 'New York': [40.71, -74.01], Oslo: [59.91, 10.75],
  Paris: [48.86, 2.35], Quito: [-0.18, -78.47], Reykjavik: [64.15, -21.94], 'Rio de Janeiro': [-22.91, -43.17], Rome: [41.9, 12.5], Santiago: [-33.45, -70.67], Seoul: [37.57, 126.98], Singapore: [1.35, 103.82], Stockholm: [59.33, 18.07], Sydney: [-33.87, 151.21],
  Tokyo: [35.68, 139.69], Toronto: [43.65, -79.38], Tromsø: [69.65, 18.96], Warsaw: [52.23, 21.01], 'North Pole': [90, 0], 'South Pole': [-90, 0],
};
const limits = {
  lat: [-90, 90, 0.01], lon: [-180, 180, 0.01], speed: [0, 100, 0.01], toward: [0, 360, 1], height: [-10, 90, 1], field: [20, 160, 1], turn: [-180, 180, 1],
  faintest: [1, 6, 0.1], size: [0.3, 4, 0.01], twinkle: [0, 1, 0.01], lines: [0, 1, 0.01], names: [0, 1, 0.01], planets: [0, 1, 0.01], moon: [0, 6, 0.1], milky: [0, 1, 0.01], deep: [0, 1, 0.01], daylight: [0, 1, 0.01],
  trail: [0, 1, 0.01], falling: [0, 1, 0.01], response: [0, 2, 0.01], travel: [-1, 1, 0.01],
};
const NAMES = {
  lat: 'Degrees north (south is below 0)', lon: 'Degrees east (west is below 0)', speed: 'The sky runs, in hours a second', toward: 'Looking toward (0 north, 90 east)', height: 'Looking up by', field: 'Width of the view', turn: 'Turn the picture', travel: 'Looking around, turns a minute',
  faintest: 'Faintest stars', size: 'Size of the stars', twinkle: 'Twinkle', lines: 'Lines', names: 'Names', planets: 'Planets', moon: 'Moon, times its real size', milky: 'Milky Way', deep: 'Clusters and nebulae', daylight: 'Daylight and dusk', trail: 'Star trails', falling: 'Shooting stars', response: 'Audio',
};
const VIEWS = { look: 'Looking one way', dome: 'The whole sky, round (for a dome)' };
const WHEN = { now: 'Now, by the clock of this computer', date: 'A moment I choose' };
const FIGURES = { constellations: 'The 88 constellations', asterisms: 'Well-known figures (Plough, Summer Triangle)', both: 'Both' };
const TONGUES = { la: 'Latin', en: 'English' };
const GROUNDS = { none: 'Nothing', hills: 'Hills', trees: 'Trees', town: 'A town' };
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function skyDefaults() {
  return {
    place: 'Amsterdam', lat: 52.37, lon: 4.9, when: 'now', moment: '2026-08-12T23:00', speed: 0.05, view: 'look', toward: 180, height: 38, field: 100, turn: 0, travel: 0,
    faintest: 5.5, size: 1, twinkle: 0.4, figures: 'constellations', lines: 0.35, names: 0.5, tongue: 'la', planets: 1, moon: 2, milky: 0.6, deep: 0.5, daylight: 0, trail: 0, falling: 0.5, ground: 'hills', letters: true, response: 0.7,
  };
}
export function validateSky(value) {
  const s = validateOptions(value, skyDefaults(), limits, { place: Object.keys(PLACES), when: Object.keys(WHEN), view: Object.keys(VIEWS), figures: Object.keys(FIGURES), tongue: Object.keys(TONGUES), ground: Object.keys(GROUNDS) }, ['letters']);
  s.moment = value.moment ?? s.moment;
  if (typeof s.moment !== 'string' || !MOMENT.test(s.moment) || !Number.isFinite(Date.parse(s.moment))) throw new Error('Choose a day and a time.');
  return s;
}
let sky = null;
/** The catalogue, read once: stars as directions with brightness and colour. */
export function loadSky(read = () => fetch(new URL('./vendor/sky-0.7.35.json', import.meta.url)).then((r) => (r.ok ? r.json() : Promise.reject(new Error('The star catalogue is missing.'))))) {
  return (sky ||= read().then((data) => {
    const bytes = Uint8Array.from(atob(data.stars), (c) => c.charCodeAt(0)),
      s = new Int16Array(bytes.buffer),
      point = ([ra, dec]) => direction(ra, dec),
      path = (l) => Array.from({ length: l.length / 2 }, (_, i) => direction(l[2 * i], l[2 * i + 1]));
    const figure = (c) => ({ ...c, at: point(c.at), lines: c.lines.map(path) });
    return {
      stars: Array.from({ length: s.length / 4 }, (_, i) => ({ at: direction(s[4 * i] / 180, s[4 * i + 1] / 360), mag: s[4 * i + 2] / 100, rgb: starColour(s[4 * i + 3] / 1000), name: data.named[i] || '' })),
      constellations: data.constellations.map(figure),
      asterisms: data.asterisms.map(figure),
      deep: data.deep.map((d) => ({ ...d, at: point(d.at) })),
    };
  }).catch((e) => {
    sky = null;
    throw e;
  }));
}

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateSky, edit);
  const where = form.group('Where and when');
  const place = form.select(where, 'place', 'Place', Object.fromEntries(Object.keys(PLACES).map((k) => [k, k === 'own' ? PLACES.own : k])));
  place.onchange = () => {
    const p = PLACES[place.value];
    form.change({ place: place.value, ...(Array.isArray(p) && { lat: p[0], lon: p[1] }) });
  };
  for (const key of ['lat', 'lon']) {
    const input = form.range(where, key, NAMES[key], limits[key], '°');
    input.oninput = () => form.change({ [key]: input.valueAsNumber, place: 'own' });
  }
  if (navigator.geolocation) {
    const here = element('button', 'Where this computer is');
    here.type = 'button';
    here.onclick = () => navigator.geolocation.getCurrentPosition(({ coords }) => form.change({ place: 'own', lat: Math.round(coords.latitude * 100) / 100, lon: Math.round(coords.longitude * 100) / 100 }), () => (here.textContent = 'This computer does not say where it is'));
    where.append(here);
  }
  form.select(where, 'when', 'Moment', WHEN);
  const moment = element('input');
  moment.type = 'datetime-local';
  const momentRow = form.row(where, 'Day and time', moment);
  moment.onchange = () => moment.value && form.change({ moment: moment.value.slice(0, 16) });
  form.bindings.push((s) => {
    if (moment !== document.activeElement) moment.value = s.moment;
    momentRow.hidden = s.when !== 'date';
  });
  form.range(where, 'speed', NAMES.speed, limits.speed);
  const view = form.group('View');
  form.select(view, 'view', 'View', VIEWS);
  const looks = ['toward', 'height', 'field'].map((k) => form.range(view, k, NAMES[k], limits[k], '°').closest('label'));
  form.bindings.push((s) => looks.forEach((l) => (l.hidden = s.view === 'dome')));
  form.range(view, 'turn', NAMES.turn, limits.turn, '°');
  form.range(view, 'travel', NAMES.travel, limits.travel);
  form.select(view, 'ground', 'On the horizon', GROUNDS);
  form.check(view, 'letters', 'North, east, south and west');
  const stars = form.group('Stars');
  for (const key of ['faintest', 'size', 'twinkle', 'milky', 'deep', 'daylight', 'trail', 'falling', 'response']) form.range(stars, key, NAMES[key], limits[key]);
  const figures = form.group('Figures, planets and the moon');
  form.select(figures, 'figures', 'Figures', FIGURES);
  form.select(figures, 'tongue', 'Names in', TONGUES);
  for (const key of ['lines', 'names', 'planets', 'moon']) form.range(figures, key, NAMES[key], limits[key]);
  form.sync();
  return () => form.dispose();
}

const mixed = (seed) => () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};
// The band of the Milky Way: many faint lights along the galaxy's plane, thicker toward its middle.
function band() {
  const random = mixed(7),
    pole = direction(192.86, 27.13),
    middle = direction(266.4, -28.94),
    side = [pole[1] * middle[2] - pole[2] * middle[1], pole[2] * middle[0] - pole[0] * middle[2], pole[0] * middle[1] - pole[1] * middle[0]];
  const out = [];
  while (out.length < 3200) {
    const l = random() * 2 * Math.PI,
      near = (1 + Math.cos(l)) / 2; // 1 at the middle of the galaxy
    if (random() > 0.35 + 0.65 * near) continue;
    const wide = 0.05 + 0.09 * near,
      b = (random() + random() + random() - 1.5) * wide * 1.6;
    // The dark lane that splits it between the Swan and the Archer.
    if (near > 0.45 && Math.abs(b - 0.012 * Math.sin(5 * l)) < 0.018 + 0.012 * Math.sin(9 * l) && random() < 0.85) continue;
    const c = Math.cos(b);
    out.push({ at: [0, 1, 2].map((k) => c * (Math.cos(l) * middle[k] + Math.sin(l) * side[k]) + Math.sin(b) * pole[k]), size: 0.6 + random() * 1.6, warm: near, bright: 0.35 + 0.35 * near ** 1.5 });
  }
  return out;
}
// How bright a soft light is from its middle (0) to its edge (1).
const PROFILE = (d) => (d < 0.16 ? 1 - 0.31 * d : d < 0.4 ? 0.95 - 2.708 * (d - 0.16) : Math.max(0, 0.5 * (1 - d)));
const COMPASS = [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]];
const DEEP = { oc: '#cfe3ff', gc: '#ffe9b8', s: '#e9dcff', e: '#ffe3c8', g: '#e9dcff', en: '#ff9db0', sfr: '#ff9db0', pn: '#a8ffe6', snr: '#ffb3a0' };

function player(canvas, initial, data, options = {}) {
  const g = canvas.getContext('2d'),
    dots = createDots({ steady: !!options.offline }),
    cloud = document.createElement('canvas'),
    milky = band(),
    began = Date.now();
  let s = initial,
    last = null,
    ran = 0, // hours the sky has run
    looked = 0,
    trails = null,
    falling = [],
    hit = 0,
    still = null; // sun, moon and planets, worked out again only when they have moved
  const random = mixed(99);
  const base = () => (s.when === 'date' ? Date.parse(s.moment) : began);
  function restart() {
    last = null;
    ran = looked = 0;
    falling = [];
    trails?.getContext('2d').clearRect(0, 0, trails.width, trails.height);
  }
  function wanderers(ms) {
    if (!still || Math.abs(still.ms - ms) > 60000) {
      const t = century(ms);
      still = { ms, sun: sunAt(t), moon: moonAt(t), planets: Object.keys(PLANETS).map((name) => ({ name, ...PLANETS[name], at: planetAt(name, t) })) };
    }
    return still;
  }
  function render(t, controls, audio, animated = {}) {
    const v = { ...s };
    for (const [k, n] of Object.entries(animated)) if (limits[k] && Number.isFinite(n)) v[k] = clamp(n, limits[k][0], limits[k][1]);
    const heard = audio || {};
    if (last !== null && t < last) restart();
    const dt = last === null ? 0 : Math.min(options.offline ? 1 : 0.25, t - last);
    last = t;
    ran += dt * v.speed * (controls.motion / 0.4);
    looked += (dt * v.travel * 360) / 60;
    // By the clock, the sky also moves on with the time that passes.
    const ms = base() + ran * 3600000 + (s.when === 'now' ? t * 1000 : 0);
    const { width: w, height: h } = canvas,
      dome = v.view === 'dome',
      zoom = 0.65 + 0.7 * controls.scale,
      unit = (dome ? Math.min(w, h) * 0.49 : h / 2) * zoom,
      flat = horizon(ms, v),
      put = projector({ view: v.view, toward: v.toward + looked, height: v.height, field: v.field, turn: v.turn + (dome ? looked : 0) });
    const place = (at) => {
      const p = put(flat(at));
      return p && [w / 2 + p[0] * unit, h / 2 + p[1] * unit];
    };
    const seen = ([x, y], more = 0) => x > -more && y > -more && x < w + more && y < h + more;
    const light = Math.min(1.4, 0.35 + controls.intensity),
      small = h / 1080,
      { sun, moon, planets } = wanderers(ms),
      sunUp = altitude(flat(sun)),
      // 1 in full day, 0 once the sun is 18° down.
      day = v.daylight * clamp((sunUp + 18) / 24, 0, 1),
      dark = 1 - Math.min(1, day * 1.15);
    const tint = (rgb, a) => 'rgba(' + turnHue(rgb, controls.hue).map(Math.round).join() + ',' + clamp(a, 0, 1) + ')';
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, w, h);
    if (dome) {
      g.save();
      g.beginPath();
      g.arc(w / 2, h / 2, unit, 0, 2 * Math.PI);
      g.clip();
    }
    if (day > 0) {
      const top = [20 + 40 * day, 50 + 90 * day, 110 + 125 * day],
        low = clamp(1 - Math.abs(sunUp + 3) / 12, 0, 1),
        edge = [90 + 100 * day + 100 * low, 120 + 90 * day - 10 * low, 170 + 60 * day - 100 * low],
        fill = dome ? g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, unit) : g.createLinearGradient(0, 0, 0, h);
      fill.addColorStop(dome ? 0 : 0, tint(top, day));
      fill.addColorStop(1, tint(edge, day));
      g.fillStyle = fill;
      g.fillRect(0, 0, w, h);
    }
    // ── Milky Way ──
    if (v.milky && dark > 0.02) {
      // Added up in numbers on a coarse grid and laid over the sky once: some browsers
      // round lights as faint as these down to nothing when each is painted by itself.
      const cell = Math.max(1, h / 180),
        cw = Math.ceil(w / cell),
        ch = Math.ceil(h / cell),
        sum = new Float32Array(cw * ch * 3),
        grey = [turnHue([165, 173, 205], controls.hue), turnHue([208, 188, 170], controls.hue)];
      const strength = 0.16 * v.milky * light * dark * (1 + 0.6 * v.response * (heard.bass || 0)) * (dome ? 0.8 : 1);
      for (const m of milky) {
        const p = place(m.at),
          r = m.size * unit * 0.055 * (dome ? 0.8 : 90 / v.field);
        if (!p || !seen(p, r)) continue;
        const ink = grey[m.warm > 0.75 ? 1 : 0],
          [x, y, reach] = [p[0] / cell - 0.5, p[1] / cell - 0.5, r / cell];
        for (let j = Math.max(0, Math.ceil(y - reach)); j <= Math.min(ch - 1, y + reach); j++)
          for (let i = Math.max(0, Math.ceil(x - reach)); i <= Math.min(cw - 1, x + reach); i++) {
            const a = strength * m.bright * PROFILE(Math.hypot(i - x, j - y) / reach),
              k = (j * cw + i) * 3;
            for (let n = 0; n < 3; n++) sum[k + n] += a * ink[n];
          }
      }
      if (cloud.width !== cw || cloud.height !== ch) Object.assign(cloud, { width: cw, height: ch });
      const c = cloud.getContext('2d', { willReadFrequently: true }),
        picture = c.createImageData(cw, ch);
      for (let k = 0, o = 0; k < sum.length; k += 3, o += 4) {
        const most = Math.max(sum[k], sum[k + 1], sum[k + 2]);
        if (most < 0.5) continue;
        for (let n = 0; n < 3; n++) picture.data[o + n] = (255 * sum[k + n]) / most;
        picture.data[o + 3] = most;
      }
      c.putImageData(picture, 0, 0);
      g.globalCompositeOperation = 'lighter';
      g.imageSmoothingEnabled = true;
      g.globalAlpha = 1;
      g.drawImage(cloud, 0, 0, cw * cell, ch * cell);
    }
    // ── Figures ──
    const shown = [...(v.figures !== 'asterisms' ? data.constellations : []), ...(v.figures !== 'constellations' ? data.asterisms : [])];
    if (v.lines) {
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      g.lineWidth = Math.max(0.75, 1.6 * small);
      g.strokeStyle = tint([120, 170, 255], v.lines * light * (0.8 + 0.6 * v.response * (heard.mid || 0)));
      g.beginPath();
      for (const c of shown)
        for (const line of c.lines) {
          let before = null;
          for (const at of line) {
            const p = place(at);
            if (p && before && (seen(p, w) || seen(before, w)) && Math.hypot(p[0] - before[0], p[1] - before[1]) < w) {
              g.moveTo(...before);
              g.lineTo(...p);
            }
            before = p;
          }
        }
      g.stroke();
    }
    // ── Stars ──
    let to = g;
    if (v.trail) {
      trails ||= document.createElement('canvas');
      if (trails.width !== w || trails.height !== h) Object.assign(trails, { width: w, height: h });
      to = trails.getContext('2d', { willReadFrequently: !!options.offline });
      to.globalCompositeOperation = 'destination-out';
      to.globalAlpha = 1;
      // At full strength nothing fades: an endless exposure.
      if (v.trail < 1) {
        to.fillStyle = 'rgba(0,0,0,' + Math.max(0.004, 1 - Math.exp(-Math.max(dt, 1 / 120) / (0.05 + v.trail ** 3 * 40))) + ')';
        to.fillRect(0, 0, w, h);
      }
    }
    dots.begin('light');
    to.globalCompositeOperation = 'lighter';
    const beat = v.response * (heard.hit || 0);
    for (let i = 0; i < data.stars.length; i++) {
      const star = data.stars[i];
      if (star.mag > v.faintest) break;
      const p = place(star.at);
      if (!p || !seen(p, 20)) continue;
      const strong = 10 ** (-0.16 * star.mag),
        flicker = v.twinkle * (0.5 + 0.8 * v.response * (heard.treble || 0)) * Math.sin(t * (5 + (i % 7)) + i * 2.4) * Math.sin(t * (3.1 + (i % 5)) + i);
      to.globalAlpha = clamp((0.4 + 0.75 * strong) * light * dark * (1 + flicker), 0, 1);
      const r = (2.3 + 9 * strong) * small * v.size * (1 + 0.5 * beat * strong);
      dots.put(to, pack(...turnHue(star.rgb, controls.hue)), p[0], p[1], Math.max(1.1, r));
    }
    if (v.trail) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 1;
      g.drawImage(trails, 0, 0);
    }
    g.globalCompositeOperation = 'lighter';
    // ── Clusters and nebulae ──
    if (v.deep && dark > 0.05)
      for (const d of data.deep) {
        const p = place(d.at);
        if (!p || !seen(p, 30)) continue;
        const r = Math.max(5 * small, (d.size / 60 / v.field) * h * 0.5),
          rgb = [1, 3, 5].map((k) => parseInt((DEEP[d.type] || '#dfe6ff').slice(k, k + 2), 16)),
          fill = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], r * 1.6);
        fill.addColorStop(0, tint(rgb, 0.55 * v.deep * dark));
        fill.addColorStop(1, tint(rgb, 0));
        g.globalAlpha = 1;
        g.fillStyle = fill;
        g.beginPath();
        g.arc(p[0], p[1], r * 1.6, 0, 2 * Math.PI);
        g.fill();
      }
    // ── Sun, planets and moon ──
    const words = [];
    if (v.daylight) {
      const p = place(sun);
      if (p && seen(p, h)) {
        const r = 0.03 * h,
          fill = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], r * 5);
        fill.addColorStop(0, 'rgba(255,255,250,' + v.daylight + ')');
        fill.addColorStop(0.18, 'rgba(255,248,215,' + v.daylight + ')');
        fill.addColorStop(0.3, 'rgba(255,225,150,' + 0.35 * v.daylight + ')');
        fill.addColorStop(1, 'rgba(255,200,120,0)');
        g.globalAlpha = 1;
        g.fillStyle = fill;
        g.fillRect(p[0] - r * 5, p[1] - r * 5, r * 10, r * 10);
      }
    }
    if (v.planets)
      for (const planet of planets) {
        const p = place(planet.at);
        if (!p || !seen(p, 20) || planet.mag > v.faintest + 1.5) continue;
        const rgb = [1, 3, 5].map((k) => parseInt(planet.color.slice(k, k + 2), 16));
        g.globalAlpha = clamp(v.planets * light * Math.max(dark, planet.mag < -2 ? 0.4 : 0), 0, 1);
        dots.put(g, pack(...turnHue(rgb, controls.hue)), p[0], p[1], (4 + 6 * 10 ** (-0.13 * planet.mag)) * small * v.size);
        words.push([planet.name, p, 0.95, 1, rgb]);
      }
    if (v.moon) {
      const p = place(moon),
        r = Math.max(3, (0.26 / (dome ? 90 : v.field / 2)) * unit * v.moon * 2);
      if (p && seen(p, r * 4)) {
        const lit = (1 - Math.cos((angleBetween(moon, sun) * Math.PI) / 180)) / 2,
          // The bright side points at the sun.
          near = place([0, 1, 2].map((k) => moon[k] + 0.02 * (sun[k] - moon[k] * (moon[0] * sun[0] + moon[1] * sun[1] + moon[2] * sun[2])))),
          a = near ? Math.atan2(near[1] - p[1], near[0] - p[0]) : 0;
        g.save();
        g.translate(...p);
        g.rotate(a);
        const glow = g.createRadialGradient(0, 0, r * 0.9, 0, 0, r * 4);
        glow.addColorStop(0, tint([200, 210, 235], 0.4 * lit * light));
        glow.addColorStop(1, tint([200, 210, 235], 0));
        g.globalAlpha = 1;
        g.fillStyle = glow;
        g.fillRect(-r * 4, -r * 4, r * 8, r * 8);
        g.globalCompositeOperation = 'source-over';
        g.fillStyle = tint([34, 38, 48], 0.9 * (1 - day));
        g.beginPath();
        g.arc(0, 0, r, 0, 2 * Math.PI);
        g.fill();
        g.fillStyle = tint([244, 240, 226], Math.min(1, light));
        g.beginPath();
        g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
        g.ellipse(0, 0, r * Math.abs(1 - 2 * lit), r, 0, Math.PI / 2, -Math.PI / 2, lit < 0.5);
        g.fill();
        g.clip();
        g.fillStyle = tint([150, 150, 150], 0.35);
        for (const [x, y, q] of [[-0.35, -0.3, 0.3], [0.1, -0.35, 0.22], [0.35, -0.05, 0.2], [-0.45, 0.15, 0.28], [-0.1, 0.45, 0.16], [0.4, 0.3, 0.12]]) {
          g.beginPath();
          g.arc(x * r, y * r, q * r, 0, 2 * Math.PI);
          g.fill();
        }
        g.restore();
        words.push(['Moon', [p[0], p[1] + r], 0.8, 1, [230, 228, 220]]);
      }
    }
    // ── Shooting stars ──
    const showers = shower(ms);
    if (v.falling) {
      const often = v.falling * (0.12 + showers.rate / 200),
        loud = v.response * (heard.hit || 0) > 0.75 && hit <= 0.75;
      hit = v.response * (heard.hit || 0);
      if (falling.length < 12 && (random() < often * dt || (loud && random() < 0.5 * v.falling))) {
        // It flies away from where the shower comes from, or any way at all.
        const a = random() * 360,
          start = direction(a, (Math.asin(2 * random() - 1) * 180) / Math.PI),
          source = showers.from || direction(random() * 360, 60);
        const dot = start[0] * source[0] + start[1] * source[1] + start[2] * source[2],
          way = [0, 1, 2].map((k) => start[k] * dot - source[k]),
          n = Math.hypot(...way) || 1;
        falling.push({ start, way: way.map((c) => c / n), age: 0, lasts: 0.35 + random() * 0.7, far: 0.12 + random() * 0.3, bright: 0.4 + 0.6 * random() });
      }
      falling = falling.filter((f) => (f.age += dt) < f.lasts * 1.6);
      g.globalCompositeOperation = 'lighter';
      g.lineCap = 'round';
      for (const f of falling) {
        const k = f.age / f.lasts,
          head = Math.min(1, k),
          tail = clamp(k - 0.45, 0, 1),
          at = (q) => place([0, 1, 2].map((c) => f.start[c] + f.way[c] * f.far * q));
        const [a, b] = [at(tail), at(head)];
        if (!a || !b || (!seen(a, 50) && !seen(b, 50))) continue;
        const line = g.createLinearGradient(...a, ...b);
        line.addColorStop(0, tint([170, 200, 255], 0));
        line.addColorStop(1, tint([255, 255, 255], f.bright * light * dark * clamp(1.6 - k, 0, 1)));
        g.globalAlpha = 1;
        g.strokeStyle = line;
        g.lineWidth = 2.4 * small * v.size;
        g.beginPath();
        g.moveTo(...a);
        g.lineTo(...b);
        g.stroke();
      }
    }
    // ── Names ──
    g.globalCompositeOperation = 'source-over';
    g.textAlign = 'center';
    if (v.names) {
      for (const c of shown) {
        const p = place(c.at);
        if (p && seen(p)) words.push([(v.tongue === 'en' && c.en) || c.name, p, 0.6, 0.95, [140, 180, 245]]);
      }
      for (let i = 0; i < data.stars.length && data.stars[i].mag < 1.8; i++) {
        const p = data.stars[i].name && data.stars[i].mag <= v.faintest && place(data.stars[i].at);
        if (p && seen(p)) words.push([data.stars[i].name, p, 0.7, 0.8, [215, 220, 230]]);
      }
      if (v.deep) for (const d of data.deep) if (d.mag < 4.6) {
        const p = place(d.at);
        if (p && seen(p)) words.push([d.name, p, 0.5, 0.75, [220, 200, 235]]);
      }
      for (const [text, p, strong, size, rgb] of words) {
        g.font = (size > 0.9 ? '500 ' : '') + Math.round(19 * small * size) + 'px system-ui, sans-serif';
        g.globalAlpha = 1;
        g.fillStyle = tint(rgb, v.names * strong * Math.max(0.25, dark));
        g.fillText(text, p[0], p[1] + 24 * small);
      }
    }
    // ── The ground ──
    if (s.ground !== 'none' || (!dome && v.daylight)) ground(put, w, h, unit, dome, day);
    if (dome) g.restore();
    if (v.letters)
      for (const [letter, a] of COMPASS) {
        const p = put([Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180), dome ? 0.055 : -0.03]);
        if (!p) continue;
        g.font = '600 ' + Math.round((letter.length > 1 ? 18 : 28) * small) + 'px system-ui, sans-serif';
        g.globalAlpha = 1;
        g.fillStyle = tint([255, 180, 110], 0.85);
        g.fillText(letter, w / 2 + p[0] * unit, h / 2 + p[1] * unit + 10 * small);
      }
    g.globalAlpha = 1;
  }
  // How high the horizon stands, in shares of a right angle, all the way round.
  function rise(a) {
    const wave = Math.sin(a * 3 + 1) * 0.5 + Math.sin(a * 7 + 4) * 0.3 + Math.sin(a * 13) * 0.2;
    if (s.ground === 'hills') return 0.03 + 0.022 * wave;
    if (s.ground === 'trees') return 0.045 + 0.012 * wave + 0.022 * Math.abs(Math.sin(a * 95 + 3 * Math.sin(a * 21))) + 0.008 * Math.abs(Math.sin(a * 233));
    if (s.ground === 'town') {
      const k = Math.floor((a / Math.PI) * 60),
        n = Math.abs(Math.sin(k * 91.7) * 4373.1) % 1;
      return 0.02 + 0.06 * n * n + (n > 0.86 ? 0.04 : 0);
    }
    return 0;
  }
  function ground(put, w, h, unit, dome, day) {
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = 'rgb(' + [4, 6, 9].map((c, k) => Math.round(c + day * [38, 44, 34][k])).join() + ')';
    const steps = 720;
    if (dome) {
      g.beginPath();
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * 2 * Math.PI,
          up = rise(a) * (Math.PI / 2),
          p = put([Math.sin(a) * Math.cos(up), Math.cos(a) * Math.cos(up), Math.sin(up)]);
        g.lineTo(w / 2 + p[0] * unit, h / 2 + p[1] * unit);
      }
      g.arc(w / 2, h / 2, unit * 1.05, 0, 2 * Math.PI, true);
      g.fill('evenodd');
      return;
    }
    // Pieces from the horizon down, all in one path, so that no seams show.
    const DOWN = [0, 0.12, 0.35, 0.7, 1.1, 1.5];
    let before = null;
    g.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * 2 * Math.PI,
        up = rise(a) * (Math.PI / 2);
      const now = DOWN.map((d) => {
        const e = d ? -d : up,
          p = put([Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)]);
        return p && [w / 2 + p[0] * unit, h / 2 + p[1] * unit];
      });
      for (let k = 1; before && k < DOWN.length; k++) {
        const four = [before[k - 1], now[k - 1], now[k], before[k]];
        if (four.some((p) => !p)) continue;
        g.moveTo(...four[0]);
        for (const p of four.slice(1)) g.lineTo(...p);
        g.closePath();
      }
      before = now;
    }
    g.fill();
  }
  return {
    setSettings(next) {
      if (next.when !== s.when || next.moment !== s.moment) restart();
      s = next;
      still = null;
    },
    clearHistory() {
      restart();
      return true;
    },
    render,
    dispose() {
      dots.dispose();
      cloud.width = cloud.height = 1;
      if (trails) trails.width = trails.height = 1;
    },
  };
}

export const skyLab = {
  id: 'sky',
  title: 'The real sky',
  defaults: skyDefaults,
  validate: validateSky,
  motionTargets: targets(Object.fromEntries(['speed', 'toward', 'height', 'field', 'turn', 'travel', 'faintest', 'size', 'twinkle', 'lines', 'names', 'planets', 'moon', 'milky', 'deep', 'daylight', 'trail', 'falling', 'response', 'lat'].map((k) => [k, NAMES[k]])), limits, skyDefaults()),
  mountEditor: editor,
  prepare: () => loadSky(),
  createPlayer: player,
};
