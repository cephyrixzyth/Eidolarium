// Live data: numbers and words from outside (weather, air quality, the sun, the
// clock, JSON addresses, MQTT topics, OSC addresses, scripts). Each source has a
// name. Its number, mapped to 0..1, drives any control; its words fill {name} in
// overlays; scripts read both. Saved with the show. Fetching happens here,
// MQTT and OSC in the launcher (live_data.py).

import { SEES, SIGNS, THINGS, createCameraWatch, usesZone } from './camera-watch.js';
import { BODY, BODY_DEVICES, PEOPLE, createBodySignals } from './body-signals.js';
import { createSpeech } from './speech.js';
import { enableCamera } from './media-camera.js';

export const MAX_DATA = 24;
export const DATA_KINDS = [
  ['weather', 'Weather'],
  ['air', 'Air quality'],
  ['sun', 'Height of the sun'],
  ['clock', 'Time of day'],
  ['json', 'JSON from a web address'],
  ['mqtt', 'MQTT topic'],
  ['osc', 'OSC address'],
  ['camera', 'What the camera sees'],
  ['speech', 'What is said (captions)'],
  ['body', 'Heartbeat and brain waves'],
  ['script', 'Set by a script'],
  ['cheer', 'Cheering of the audience'],
  ['chat', 'How busy the stream’s chat is'],
];
export const WEATHER = [
  ['temperature_2m', 'Temperature, °C', -10, 35],
  ['wind_speed_10m', 'Wind, km/h', 0, 60],
  ['wind_direction_10m', 'Wind direction, °', 0, 360],
  ['precipitation', 'Rain, mm', 0, 5],
  ['cloud_cover', 'Cloud cover, %', 0, 100],
  ['relative_humidity_2m', 'Humidity, %', 0, 100],
];
export const AIR = [
  ['pm2_5', 'Fine dust (PM2.5), µg/m³', 0, 75],
  ['pm10', 'Dust (PM10), µg/m³', 0, 150],
  ['ozone', 'Ozone, µg/m³', 0, 200],
  ['nitrogen_dioxide', 'Nitrogen dioxide, µg/m³', 0, 200],
  ['european_aqi', 'European air quality index', 0, 100],
];
// Words overlays already use, and names a script could not write as data.name.
const RESERVED = new Set(['title', 'artist', 'album', 'scene', 'cue', 'show', 'bpm', 'time', 'constructor', 'prototype', '__proto__']);
export const NAME = /^[a-z][a-z0-9_]{0,23}$/;
const okName = (n) => typeof n === 'string' && NAME.test(n) && !RESERVED.has(n);
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Turns what someone typed into a usable name that is still free. */
export function freeName(text, taken = []) {
  const base = (String(text).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '') || 'data').slice(0, 20);
  let name = base;
  for (let i = 2; !okName(name) || taken.includes(name); i++) name = base + '_' + i;
  return name;
}

export function defaultSource(kind, taken = []) {
  const s = { name: freeName(kind === 'json' ? 'web' : kind, taken), kind, min: 0, max: 1 };
  if (kind === 'weather') Object.assign(s, { field: WEATHER[0][0], min: WEATHER[0][2], max: WEATHER[0][3] });
  if (kind === 'air') Object.assign(s, { field: AIR[0][0], min: AIR[0][2], max: AIR[0][3] });
  if (kind === 'sun') Object.assign(s, { min: 0, max: 60 });
  if (kind === 'camera') Object.assign(s, { see: SEES[0][0], min: SEES[0][2], max: SEES[0][3] });
  if (kind === 'body') Object.assign(s, { name: freeName('heart', taken), field: BODY[0][0], min: BODY[0][2], max: BODY[0][3], who: 1 });
  if (kind === 'clock') Object.assign(s, { min: 0, max: 24 });
  if (kind === 'chat') Object.assign(s, { min: 0, max: 60, smooth: 1 });
  if (kind === 'cheer') Object.assign(s, { min: 0, max: 40, smooth: 0.5 });
  return validateSources([s])[0];
}

export function validateSources(raw) {
  const names = new Set();
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_DATA).flatMap((s) => {
    if (!s || typeof s !== 'object' || !okName(s.name) || names.has(s.name) || !DATA_KINDS.some(([k]) => k === s.kind)) return [];
    names.add(s.name);
    const out = { name: s.name, kind: s.kind, min: num(s.min, -1e9, 1e9, 0), max: num(s.max, -1e9, 1e9, 1) };
    if (num(s.smooth, 0, 60, 0)) out.smooth = num(s.smooth, 0, 60, 0);
    const list = s.kind === 'weather' ? WEATHER : s.kind === 'air' ? AIR : s.kind === 'body' ? BODY : null;
    if (list) out.field = list.some(([f]) => f === s.field) ? s.field : list[0][0];
    if (['weather', 'air', 'sun'].includes(s.kind)) Object.assign(out, { lat: num(s.lat, -90, 90, null), lon: num(s.lon, -180, 180, null) });
    if (s.kind === 'json') {
      out.url = typeof s.url === 'string' && /^https?:\/\/[^\s]+$/.test(s.url.trim()) ? s.url.trim().slice(0, 500) : '';
      out.every = Math.round(num(s.every, 1, 86400, 10));
    }
    if (s.kind === 'json' || s.kind === 'mqtt') out.path = typeof s.path === 'string' ? s.path.trim().slice(0, 200) : '';
    if (s.kind === 'mqtt') out.topic = typeof s.topic === 'string' ? s.topic.trim().slice(0, 250) : '';
    if (s.kind === 'camera') {
      out.see = SEES.some(([v]) => v === s.see) ? s.see : SEES[0][0];
      if (s.mirror === true) out.mirror = true;
      if (usesZone(out.see)) {
        const z = Array.isArray(s.zone) && s.zone.length === 4 ? s.zone.map((v) => num(v, 0, 1, 0)) : [0, 0, 1, 1];
        out.zone = [z[0], z[1], Math.max(0.02, Math.min(z[2], 1 - z[0])), Math.max(0.02, Math.min(z[3], 1 - z[1]))];
      }
      if (out.see === 'sign') out.want = SIGNS.some(([v]) => v === s.want) ? s.want : '';
      if (out.see === 'things') out.want = THINGS.includes(s.want) ? s.want : THINGS[0];
      if (out.see === 'qr' || out.see === 'text') out.want = typeof s.want === 'string' ? s.want.slice(0, 400) : '';
    }
    if (s.kind === 'body') {
      out.who = Math.round(num(s.who, 1, PEOPLE, 1));
      if (s.tempo === true && out.field === 'rate') out.tempo = true;
    }
    if (s.kind === 'speech') out.lang = typeof s.lang === 'string' && /^([a-z]{2,3}(-[A-Za-z0-9]{2,8})?)?$/.test(s.lang.trim()) ? s.lang.trim() : '';
    if (s.kind === 'osc') out.address = typeof s.address === 'string' && /^\/[\x21-\x7e]{1,119}$/.test(s.address) ? s.address : '';
    return [out];
  });
}

/** Finds a value inside JSON: "main.temp", "list[0].name", "['odd key'].x". Blank is the whole. */
export function pick(value, path) {
  for (const m of String(path || '').matchAll(/\[(?:'([^']*)'|"([^"]*)"|(-?\d+))\]|([^.[\]]+)/g)) {
    if (value === null || typeof value !== 'object') return undefined;
    const key = m[1] ?? m[2] ?? m[3] ?? m[4];
    value = Array.isArray(value) && /^-?\d+$/.test(key) ? value.at(Number(key)) : Object.hasOwn(value, key) ? value[key] : undefined;
  }
  return value;
}

/** A value as a number, or null. On/off words count as 1 and 0. */
export function asNumber(v) {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (/^(on|true|open|yes|home|detected)$/i.test(t)) return 1;
  if (/^(off|false|closed|no|away|clear)$/i.test(t)) return 0;
  const n = t ? parseFloat(t.replace(/^(-?\d+),(\d+)$/, '$1.$2')) : NaN;
  return Number.isFinite(n) ? n : null;
}
export function asText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(Math.round(v * 100) / 100);
  return (typeof v === 'object' ? JSON.stringify(v) : String(v)).slice(0, 400);
}
/** 0..1 between min and max; min may be the larger one, to turn it round. */
export const toUnit = (v, s) => (v === null ? 0 : s.min === s.max ? (v >= s.max ? 1 : 0) : Math.min(1, Math.max(0, (v - s.min) / (s.max - s.min))));

/** Height of the sun above the horizon in degrees. */
export function sunHeight(date, { lat, lon }) {
  const rad = Math.PI / 180,
    days = date.getTime() / 86400000 - 10957.5;
  const anomaly = (357.529 + 0.98560028 * days) * rad,
    long = (280.459 + 0.98564736 * days + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * rad,
    tilt = 23.439 * rad;
  const rise = Math.asin(Math.sin(tilt) * Math.sin(long)),
    across = Math.atan2(Math.cos(tilt) * Math.sin(long), Math.cos(long)),
    hour = ((280.46061837 + 360.98564736629 * days + lon) * rad) - across;
  return Math.asin(Math.sin(lat * rad) * Math.sin(rise) + Math.cos(lat * rad) * Math.cos(rise) * Math.cos(hour)) / rad;
}

export function addressOf(s) {
  if (s.kind === 'json') return s.url;
  if (s.lat === null || s.lon === null) return '';
  const at = 'latitude=' + s.lat.toFixed(2) + '&longitude=' + s.lon.toFixed(2) + '&current=';
  if (s.kind === 'weather') return 'https://api.open-meteo.com/v1/forecast?' + at + WEATHER.map(([f]) => f).join(',');
  if (s.kind === 'air') return 'https://air-quality-api.open-meteo.com/v1/air-quality?' + at + AIR.map(([f]) => f).join(',');
  return '';
}
export const watchList = (sources) => ({
  topics: [...new Set(sources.filter((s) => s.kind === 'mqtt' && s.topic).map((s) => s.topic))],
  osc: [...new Set(sources.filter((s) => s.kind === 'osc' && s.address).map((s) => s.address))],
});

/** Keeps the sources running. getSources() is the show's list; onValue(name, raw, count) hears every arrival. */
export function createLiveData({ getSources, onValue = () => {}, fetchImpl = (...a) => globalThis.fetch(...a), now = () => Date.now(), watch = createCameraWatch(), listener = createSpeech().source('data'), body = createBodySignals(), setTempo = () => {} }) {
  const values = new Map(); // name: { raw, number, unit, error, at, count, of }
  const pages = new Map(); // address: { at, busy, body, error, every }
  const heard = new Map(); // "mqtt:topic": [value, count]
  let last = now(),
    paced = 0,
    pacedAt = -Infinity;
  const entry = (s) => {
    // Renaming or pointing a source elsewhere starts it afresh.
    const of = JSON.stringify([s.kind, s.field, s.lat, s.lon, s.url, s.path, s.topic, s.address, s.see, s.want, s.who]);
    let e = values.get(s.name);
    if (!e || e.of !== of) values.set(s.name, (e = { raw: undefined, number: null, unit: 0, error: '', count: 0, of, smoothed: null }));
    return e;
  };
  function arrive(s, raw, { always = false } = {}) {
    const e = entry(s);
    if (raw === undefined) {
      e.error = 'Nothing found at “' + s.path + '”.';
      return;
    }
    e.error = '';
    const changed = asText(raw) !== asText(e.raw);
    e.raw = raw;
    e.number = asNumber(raw);
    if (changed || always) {
      e.count++;
      onValue(s.name, raw, e.count);
    }
  }
  function read(address, every, at) {
    let page = pages.get(address);
    if (!page) pages.set(address, (page = { at: -Infinity, body: undefined, error: '', busy: false, seen: 0 }));
    page.used = at;
    if (!page.busy && at - page.at >= every * 1000) {
      page.busy = true;
      page.at = at;
      // Without credentials: a show never sends your sign-ins to an address in it.
      fetchImpl(address, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout?.(10000) })
        .then(async (r) => {
          if (!r.ok) throw new Error('The address answered with error ' + r.status + '.');
          const text = await r.text();
          if (text.length > 2_000_000) throw new Error('The answer is too long.');
          try {
            page.body = JSON.parse(text);
          } catch {
            page.body = text;
          }
          page.error = '';
          page.seen++;
        })
        .catch((e) => (page.error = e.name === 'TypeError' ? 'No answer. The address may be wrong, or its site does not let web pages read it (CORS).' : e.name === 'TimeoutError' ? 'No answer within 10 seconds.' : e.message))
        .finally(() => (page.busy = false));
    }
    return page;
  }
  function tick() {
    const at = now(),
      dt = Math.max(0, Math.min(1, (at - last) / 1000));
    last = at;
    const sources = getSources();
    watch.tick(sources.filter((s) => s.kind === 'camera'), at);
    listener.tick(sources.find((s) => s.kind === 'speech')?.lang ?? null);
    if (sources.some((s) => s.kind === 'body')) body.tick();
    for (const s of sources) {
      const e = entry(s);
      if (s.kind === 'clock') {
        const d = new Date(at);
        const hours = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
        e.raw = e.number = hours;
      } else if (s.kind === 'sun') {
        if (s.lat === null || s.lon === null) e.error = 'Enter where you are.';
        else if (!(at - e.at < 5000)) {
          e.at = at;
          arrive(s, sunHeight(new Date(at), s));
        }
      } else if (['json', 'weather', 'air'].includes(s.kind)) {
        const address = addressOf(s);
        if (!address) {
          e.error = s.kind === 'json' ? 'Enter a web address.' : 'Enter where you are.';
        } else {
          const page = read(address, s.kind === 'json' ? s.every : 900, at);
          if (page.seen !== e.page && page.body !== undefined) {
            e.page = page.seen;
            arrive(s, pick(page.body, s.kind === 'json' ? s.path : 'current.' + s.field));
          }
          if (page.error) e.error = page.error;
        }
      } else if (s.kind === 'body') {
        const got = body.read(s);
        e.error = body.problem(s);
        if (got?.count !== undefined) {
          // Beats and blinks count up, so scripts hear each one; the number falls after it.
          if (e.raw === undefined || got.count !== e.heard) arrive(s, (e.heard = got.count), { always: got.count > 0 });
          e.number = got.level;
        } else if (got === undefined) e.number = null;
        else {
          arrive(s, Math.round(got));
          e.number = got;
          if (s.tempo && got >= 40 && Math.round(got) !== paced && !(at - pacedAt < 2000)) {
            paced = Math.round(got);
            pacedAt = at;
            setTempo(paced);
          }
        }
      } else if (s.kind === 'camera' || s.kind === 'speech') {
        const from = s.kind === 'camera' ? watch : listener,
          value = from.read(s);
        if (value !== undefined) arrive(s, value);
        else if (e.raw === undefined) e.number = null;
        e.error = from.problem(s);
      } else if (s.kind === 'mqtt' || s.kind === 'osc' || s.kind === 'cheer' || s.kind === 'chat') {
        const got = heard.get(s.kind + ':' + (s.kind === 'mqtt' ? s.topic : s.kind === 'osc' ? s.address : ''));
        if (got && got[1] !== e.heard) {
          e.heard = got[1];
          let value = got[0];
          if (s.path && typeof value === 'string')
            try {
              value = JSON.parse(value);
            } catch {}
          arrive(s, s.path ? pick(value, s.path) : Array.isArray(value) ? value[0] : value, { always: true });
        }
      }
      const unit = toUnit(e.number, s);
      e.smoothed = s.smooth && e.smoothed !== null && e.number !== null ? e.smoothed + (unit - e.smoothed) * (1 - Math.exp((-3 * dt) / s.smooth)) : e.number === null ? null : unit;
      e.unit = e.smoothed ?? 0;
    }
    for (const name of values.keys()) if (!sources.some((s) => s.name === name)) values.delete(name);
    for (const [address, page] of pages) if (at - page.used > 60000) pages.delete(address);
  }
  return {
    tick,
    body,
    /** Values from the launcher: { "mqtt:topic": [value, count] }. */
    receive(changed) {
      for (const [k, v] of Object.entries(changed)) if (Array.isArray(v)) heard.set(k, v);
    },
    /** A script sets its own source. */
    put(name, value) {
      const s = getSources().find((x) => x.name === name && x.kind === 'script');
      if (s) arrive(s, value);
      return !!s;
    },
    get: (name) => values.get(name),
    /** 0..1 of every source, for links to controls. */
    units: () => Object.fromEntries([...values].map(([k, e]) => [k, e.unit])),
    texts: () => Object.fromEntries([...values].filter(([, e]) => e.raw !== undefined).map(([k, e]) => [k, asText(e.raw)])),
    /** The values themselves, for scripts. */
    raws: () => Object.fromEntries([...values].filter(([, e]) => e.raw !== undefined).map(([k, e]) => [k, e.raw])),
    refresh() {
      pages.clear();
    },
  };
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);

/** The panel on the Live stage. */
export function mountLiveData({ host, live, getSources, change, notify = () => {}, bridgeStatus = () => ({}), place = () => null }) {
  let editing = null;
  const kind = el('select', { id: 'data-kind', ariaLabel: 'Kind of live data' });
  kind.append(...DATA_KINDS.map(([v, l]) => new Option(l, v)));
  const add = el('button', { type: 'button', className: 'secondary', id: 'data-add', textContent: 'Add' });
  const list = el('div', { className: 'seq-tracks', id: 'data-list' });
  const panel = el('section', { className: 'panel seq-panel', id: 'data-panel' },
    el('div', { className: 'panel-title' }, el('h2', { textContent: 'Live data' }), el('div', { className: 'seq-tools' }, kind, add)),
    el('p', { className: 'notes-empty', textContent: 'Weather, sensors and web data. Write {name} in an overlay to show a value, or pick it under Drive a control from in MIDI and key mapping.' }),
    list);
  host.append(panel);
  const set = (name, patch, redraw = true) => {
    const next = validateSources(getSources().map((s) => (s.name === name ? { ...s, ...patch } : s)));
    if (next.length !== getSources().length) return notify('Use a name of small letters, digits and _, that no other source has.');
    if (patch.name && editing === name) editing = patch.name;
    change(next);
    if (redraw) render();
  };
  add.onclick = () => {
    const all = getSources();
    if (all.length >= MAX_DATA) return notify('A show holds ' + MAX_DATA + ' live data sources.');
    const s = { ...defaultSource(kind.value, all.map((x) => x.name)) };
    if ('lat' in s) Object.assign(s, all.find((x) => x.lat != null && 'lat' in x) ? (({ lat, lon }) => ({ lat, lon }))(all.find((x) => x.lat != null)) : place() || {});
    editing = s.name;
    change(validateSources([...all, s]));
    render();
  };
  function editor(s) {
    const text = (key, label, props = {}) => {
      const i = el('input', { type: 'text', value: s[key] ?? '', ...props });
      i.onchange = () => set(s.name, { [key]: i.value.trim() });
      return field(label, i);
    };
    const number = (key, label, props = {}) => {
      const i = el('input', { type: 'number', step: 'any', value: s[key] ?? '', ...props });
      i.onchange = () => i.value !== '' && i.checkValidity() && set(s.name, { [key]: i.valueAsNumber }, false);
      return field(label, i);
    };
    const box = el('div', { className: 'overlay-edit' }, text('name', 'Name', { maxLength: 24 }));
    const list = s.kind === 'weather' ? WEATHER : s.kind === 'air' ? AIR : s.kind === 'body' ? BODY : null;
    if (list) {
      const what = el('select');
      what.append(...list.map(([v, l]) => new Option(l, v)));
      what.value = s.field;
      what.onchange = () => {
        const [, , min, max] = list.find(([v]) => v === what.value);
        set(s.name, { field: what.value, min, max });
      };
      box.append(field('Reading', what));
    }
    if (s.kind === 'body') bodyFields(s, box);
    if ('lat' in s) box.append(number('lat', 'Latitude', { min: -90, max: 90 }), number('lon', 'Longitude', { min: -180, max: 180 }));
    if (s.kind === 'json') box.append(text('url', 'Web address', { placeholder: 'https://…', maxLength: 500 }), number('every', 'Read every, seconds', { min: 1, max: 86400, step: 1 }));
    if (s.kind === 'mqtt') box.append(text('topic', 'Topic (+ and # allowed)', { maxLength: 250, placeholder: 'home/door' }));
    if (s.kind === 'osc') box.append(text('address', 'OSC address', { maxLength: 120, placeholder: '/sensor/1' }));
    if ('path' in s) box.append(text('path', 'Value inside JSON', { maxLength: 200, placeholder: 'e.g. main.temp or list[0].name' }));
    box.append(number('min', s.kind === 'clock' ? 'Control at its lowest at, hours' : 'Control at its lowest at'), number('max', s.kind === 'clock' ? 'Control at its highest at, hours' : 'Control at its highest at'), number('smooth', 'Smooth over, seconds', { min: 0, max: 60, value: s.smooth || 0 }));
    if (s.kind === 'camera') {
      const choice = (label, options, value, pick) => {
        const m = el('select');
        m.append(...options.map(([v, l]) => new Option(l, v)));
        m.value = value;
        m.onchange = () => pick(m.value);
        return field(label, m);
      };
      box.append(choice('Watch for', SEES.map(([v, l]) => [v, l]), s.see, (see) => set(s.name, { see, want: undefined, min: SEES.find(([v]) => v === see)[2], max: SEES.find(([v]) => v === see)[3] })));
      if (s.see === 'sign') box.append(choice('Which sign', SIGNS, s.want, (want) => set(s.name, { want })));
      if (s.see === 'things') box.append(choice('Which things', THINGS.map((t) => [t, t[0].toUpperCase() + t.slice(1)]), s.want, (want) => set(s.name, { want })));
      if (s.see === 'qr') box.append(text('want', 'Only this text (blank for any)', { maxLength: 400 }));
      if (s.see === 'text') box.append(text('want', 'Only on when it says (blank for the text)', { maxLength: 400 }));
      if (s.zone)
        ['Zone left, %', 'Zone top, %', 'Zone width, %', 'Zone height, %'].forEach((label, k) => {
          const i = el('input', { type: 'number', min: 0, max: 100, step: 1, value: Math.round(s.zone[k] * 100) });
          i.onchange = () => i.value !== '' && i.checkValidity() && set(s.name, { zone: getSources().find((x) => x.name === s.name).zone.map((v, j) => (j === k ? i.valueAsNumber / 100 : v)) }, false);
          box.append(field(label, i));
        });
      const mirror = el('input', { type: 'checkbox', checked: !!s.mirror }),
        on = el('button', { type: 'button', className: 'secondary', textContent: 'Turn on the camera' });
      mirror.onchange = () => set(s.name, { mirror: mirror.checked }, false);
      on.onclick = () => enableCamera().catch((e) => notify(e.message));
      box.append(field('Mirror (camera faces you)', mirror), on);
    }
    if (s.kind === 'speech') box.append(text('lang', 'Language', { placeholder: 'e.g. en-GB or nl-NL', maxLength: 12 }), el('p', { className: 'notes-empty', textContent: 'Uses the microphone and the speech recognition of the browser. Chrome sends the sound to Google for this, unless Recognise on this computer is on in Settings. Put {' + s.name + '} in a text overlay for live captions.' }));
    if (s.kind === 'weather' || s.kind === 'air') box.append(el('p', { className: 'notes-empty', textContent: 'From Open-Meteo.com, read every 15 minutes. The place, rounded to about 1 km, is sent there. Free for non-commercial use; a commercial show needs their paid plan.' }));
    return box;
  }
  function bodyFields(s, box) {
    const who = el('select', { id: 'body-who' }),
      kind = el('select', { id: 'body-device' }),
      go = el('button', { type: 'button', className: 'secondary', id: 'body-connect', textContent: 'Connect' }),
      on = el('span', { className: 'cx-toolbar' });
    who.append(...Array.from({ length: PEOPLE }, (_, i) => new Option('Person ' + (i + 1), i + 1)));
    who.value = s.who;
    who.onchange = () => set(s.name, { who: Number(who.value) });
    kind.append(...BODY_DEVICES.map(([v, l]) => new Option(l, v)));
    if (BODY.findIndex(([f]) => f === s.field) > 2) kind.value = 'muse';
    go.onclick = async () => {
      try {
        if (!live.body.supported(kind.value)) return notify(kind.value === 'finger' ? 'The camera needs a secure page.' : 'This device needs Chrome or Edge on a computer, on a secure page.');
        await live.body.connect(kind.value, s.who);
      } catch (e) {
        // Closing the browser's list is no error.
        if (e.name !== 'NotFoundError') notify('The device could not be connected: ' + e.message);
      }
      show();
    };
    const show = () =>
      on.replaceChildren(
        ...live.body.devices.map((d) => {
          const b = el('button', { type: 'button', className: 'text-button', textContent: 'Disconnect ' + d.name + ' (person ' + d.who + ')' });
          b.onclick = () => void live.body.disconnect(d.key).then(show);
          return b;
        }),
      );
    show();
    box.append(field('Whose', who), field('Device', kind), go, on);
    if (s.field === 'rate') {
      const tempo = el('input', { type: 'checkbox', id: 'body-tempo', checked: !!s.tempo });
      tempo.onchange = () => set(s.name, { tempo: tempo.checked }, false);
      box.append(field('The heart sets the tempo', tempo));
    }
    box.append(el('p', { className: 'notes-empty', textContent: 'For show, not for health. Readings stay on this computer and are not saved. Ask people before you show their heart or brain.' }));
  }
  const rows = new Map();
  function render() {
    rows.clear();
    list.replaceChildren(...getSources().map((s) => {
      const open = editing === s.name;
      const value = el('span', { className: 'data-value' }),
        meter = el('meter', { min: 0, max: 1, ariaHidden: 'true' }),
        edit = el('button', { type: 'button', className: 'text-button', textContent: open ? 'Close' : 'Edit' }),
        remove = el('button', { type: 'button', className: 'icon-button', textContent: '×', title: 'Remove ' + s.name, ariaLabel: 'Remove ' + s.name });
      edit.setAttribute('aria-expanded', String(open));
      edit.onclick = () => ((editing = open ? null : s.name), render());
      remove.onclick = () => (change(getSources().filter((x) => x.name !== s.name)), render());
      const row = el('div', { className: 'data-row' }, el('code', { textContent: '{' + s.name + '}' }), value, meter, edit, remove);
      row.dataset.name = s.name;
      rows.set(s.name, { value, meter, kind: s.kind });
      return el('div', {}, row, ...(open ? [editor(s)] : []));
    }));
    add.disabled = getSources().length >= MAX_DATA;
    paint(Infinity);
  }
  let lastPaint = 0;
  function paint(stamp) {
    if (!rows.size || (stamp !== Infinity && (stamp - lastPaint < 200 || panel.closest('.layout-collapsed, .layout-hidden')))) return;
    if (stamp !== Infinity) lastPaint = stamp;
    for (const [name, r] of rows) {
      const e = live.get(name);
      const b = bridgeStatus();
      const wait = r.kind === 'mqtt' ? (b.mqtt === 'connected' ? 'Waiting for a message' : b.error || 'Set the broker in Settings, Live data (MQTT)') : r.kind === 'osc' ? 'Waiting for a message. OSC input must be on in Settings.' : r.kind === 'chat' ? 'Turn on Stream chat in Settings.' : r.kind === 'cheer' ? 'Waiting for a cheer. Turn it on under Settings, Guest page.' : r.kind === 'script' ? "Waiting for put('" + name + "', …) in a script" : 'Waiting';
      const words = e?.error || (e?.raw === undefined ? wait : asText(r.kind === 'clock' ? Math.floor(e.number) + ':' + String(Math.floor((e.number % 1) * 60)).padStart(2, '0') : e.raw));
      if (r.value.textContent !== words) r.value.textContent = r.value.title = words;
      r.meter.value = e?.unit || 0;
    }
  }
  render();
  return { render, paint };
}
