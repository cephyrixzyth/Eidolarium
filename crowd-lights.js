// The audience's phones as lights: what each phone shows at each beat. The phones
// (guest.js) and the studio (guests-ui.js) use the same code. Pure, except for the
// sender at the end.

export const PHONE_LOOKS = [
  ['steady', 'One colour'],
  ['pulse', 'Pulse with the beat'],
  ['flash', 'Flash on the beat'],
  ['halves', 'Groups swap colours'],
  ['wave', 'Wave through the room'],
  ['sparkle', 'Sparkle'],
  ['rainbow', 'Rainbow'],
];
export const PHONE_COLOURS = [
  ['own', 'The colours here'],
  ['picture', 'From the picture'],
  ['cover', 'From the cover art'],
];
export const MAX_BLOCKS = 12;
// More than three flashes a second can set off a seizure in some people.
const FLASHES_A_SECOND = 3;
const HEX = /^#[0-9a-f]{6}$/i;
const FIRST = ['#ff2d55', '#2d7dff'];

/** The design as it is saved with the show. */
export function validatePhoneLights(raw) {
  const v = raw && typeof raw === 'object' ? raw : {};
  const one = (list, x) => (list.some(([id]) => id === x) ? x : list[0][0]);
  const colours = (Array.isArray(v.colours) ? v.colours : []).filter((c) => HEX.test(c)).slice(0, 4);
  return {
    on: v.on === true,
    look: PHONE_LOOKS.some(([id]) => id === v.look) ? v.look : 'pulse',
    from: one(PHONE_COLOURS, v.from),
    colours: colours.length ? colours : [...FIRST],
    blocks: (Array.isArray(v.blocks) ? v.blocks : []).map((b) => String(b).replace(/\s+/g, ' ').trim().slice(0, 30)).filter(Boolean).slice(0, MAX_BLOCKS),
  };
}
export const usesPhoneLights = (d) => JSON.stringify(d) !== JSON.stringify(validatePhoneLights(null));

/** What a cue tells the phones: "off", "on", "hit", or a look with or without colours. Null when it is not known. */
export function phoneOrder(words) {
  const [first = '', ...rest] = String(words || '').trim().toLowerCase().split(/\s+/);
  if (first === 'hit') return !rest.length || (rest.length === 1 && HEX.test(rest[0])) ? { hit: rest[0] || '#ffffff' } : null;
  if ((first === 'on' || first === 'off') && !rest.length) return { set: { on: first === 'on' } };
  if (first === 'picture' || first === 'cover') return rest.length ? null : { set: { on: true, from: first } };
  const look = PHONE_LOOKS.find(([id]) => id === first);
  if (!look || rest.length > 4 || !rest.every((c) => HEX.test(c))) return null;
  return { set: { on: true, look: first, ...(rest.length && { colours: rest, from: 'own' }) } };
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mod = (x, n) => ((x % n) + n) % n;
const noise = (a, b) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Beats between two flashes, so that there are never too many in a second. */
export function flashEvery(bpm) {
  let every = 1;
  while (bpm / 60 / every > FLASHES_A_SECOND) every *= 2;
  return every;
}
/**
 * The colour of one phone, [r, g, b] from 0 to 255. `beats` counts from the start of a
 * bar; `place` is where the phone is in the room (0 to 1), `seed` its own number (0 to 1).
 */
export function phoneColour(design, { beats, bpm, perBar = 4, place = 0, seed = 0 }) {
  const list = design.colours.map(rgb),
    pick = (i) => list[mod(Math.floor(i), list.length)];
  const lit = (c, k) => c.map((v) => Math.round(v * Math.min(1, Math.max(0, k))));
  const bar = beats / perBar;
  switch (design.look) {
    case 'steady': {
      // The next colour comes in over the first half beat of a bar.
      const into = Math.min(1, mod(beats, perBar) * 2),
        [was, is] = [pick(bar - 1), pick(bar)];
      return is.map((v, i) => Math.round(was[i] + (v - was[i]) * into));
    }
    case 'pulse':
      return lit(pick(bar), 0.3 + 0.7 * (0.5 + 0.5 * Math.cos((mod(beats, flashEvery(bpm)) / flashEvery(bpm)) * Math.PI * 2)));
    case 'flash': {
      const every = flashEvery(bpm),
        turn = beats / every;
      return lit(pick(turn), Math.exp((-mod(turn, 1) * every * 60 * 4.5) / bpm));
    }
    case 'halves':
      return pick(Math.floor(Math.min(0.9999, place) * list.length) + Math.floor(beats / flashEvery(bpm)));
    case 'wave': {
      // Across the room in one bar, twice as slow when that would be a flicker.
      const turn = bar / flashEvery(bpm / perBar) - place;
      return lit(pick(turn), 0.06 + Math.exp(-(mod(turn, 1) ** 2) * 14) + Math.exp(-((1 - mod(turn, 1)) ** 2) * 60));
    }
    case 'sparkle': {
      const every = flashEvery(bpm),
        turn = beats / every,
        n = Math.floor(turn);
      return lit(pick(noise(seed, n + 0.5) * list.length), noise(n, seed) < 0.3 ? Math.exp((-mod(turn, 1) * every * 60 * 3) / bpm) : 0.03);
    }
    default: {
      const h = mod(place + bar / 4, 1) * 6;
      return [5, 3, 1].map((n) => Math.round(255 * (1 - Math.max(0, Math.min(1, Math.min(mod(n + h, 6), 4 - mod(n + h, 6)))))));
    }
  }
}
/** A hit lies over everything and dies away in about a second. */
export function withHit(colour, hit, age) {
  if (!hit || age < 0 || age > 1.2) return colour;
  const k = Math.exp(-age * 4) * (1 - age / 1.2),
    c = rgb(hit);
  return colour.map((v, i) => Math.round(v + (c[i] - v) * k));
}

/** Keeps the phones in step: tells the launcher about every change of design, tempo and light. */
export function createPhoneLights({ order, design, beat, level = () => 1, coloursOf = () => null, usable = () => true }) {
  let told = '',
    clock = null,
    asked = -Infinity,
    hitAt = -Infinity;
  // Colours taken from the picture change with every frame; the phones follow in steps.
  let found = null,
    foundAt = -Infinity;
  function colours(d, now) {
    if (d.from === 'own') return d.colours;
    if (now - foundAt > 800) {
      foundAt = now;
      found = coloursOf(d.from) || found;
    }
    return found || d.colours;
  }
  return {
    tick(now) {
      const d = design();
      if (!usable() || now - asked < 100) return;
      const b = beat(now);
      if (!b) return;
      const show = d.on ? { look: d.look, colours: colours(d, now), blocks: d.blocks, level: Math.round(level() * 20) / 20, perBar: b.perBar } : null;
      const key = JSON.stringify(show) + (d.on ? Math.round(b.bpm * 10) : '');
      const drift = clock && d.on ? Math.abs(clock.beats + ((now - clock.now) / 60000) * clock.bpm - b.beats) * (60000 / b.bpm) : 0;
      // Said again now and then, for a launcher that was started again.
      if (key === told && drift < 25 && !(d.on && now - asked > 10_000)) return;
      told = key;
      asked = now;
      clock = { now, beats: b.beats, bpm: b.bpm };
      order({ do: 'lights', show, beats: b.beats, bpm: b.bpm });
    },
    /** One flash on every phone. False when the last one was too short ago. */
    hit(colour, now) {
      if (!usable() || now - hitAt < 500) return false;
      hitAt = now;
      order({ do: 'hit', colour });
      return true;
    },
    /** The launcher was started again and knows nothing. */
    forget() {
      told = '';
    },
  };
}
