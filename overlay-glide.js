// Overlays that travel: a cue remembers where each overlay stands, and taking the
// cue lets them glide, grow and change colour from where they are to there.
const NUMBERS = { x: [0, 1], y: [0, 1], size: [0.01, 1], opacity: [0, 1], width: [0.02, 1], high: [0.05, 1], turned: [-180, 180] };
const PLAIN = { opacity: 1, turned: 0 }; // what an overlay has when it says nothing
const COLOURS = ['color', 'back'];
const COLOR = /^#[0-9a-f]{6}$/;
export const GLIDES = {
  smooth: 'Smooth',
  linear: 'Even',
  fast: 'Fast, then slowing down',
  over: 'A little too far, and back',
  spring: 'Springy',
  bounce: 'Bounces',
};
const EASE = {
  smooth: (t) => t * t * (3 - 2 * t),
  linear: (t) => t,
  fast: (t) => 1 - (1 - t) ** 4,
  over: (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  spring: (t) => (t >= 1 ? 1 : 1 - Math.exp(-6 * t) * Math.cos(14 * t)),
  bounce(t) {
    const n = 7.5625;
    if (t < 1 / 2.75) return n * t * t;
    if (t < 2 / 2.75) return n * (t - 1.5 / 2.75) ** 2 + 0.75;
    if (t < 2.5 / 2.75) return n * (t - 2.25 / 2.75) ** 2 + 0.9375;
    return n * (t - 2.625 / 2.75) ** 2 + 0.984375;
  },
};
/** Where the overlays stand now, as a cue keeps it. */
export const placesOf = (overlays) => Object.fromEntries(overlays.map((o) => [o.id, { on: o.on, ...Object.fromEntries([...Object.keys(NUMBERS), ...COLOURS].filter((k) => o[k] !== undefined && !(k === 'high' && o.kind === 'notes')).map((k) => [k, o[k]])) }]));
/** Checks what a cue keeps: { seconds, ease, places }, or null. */
export function cleanGlide(raw) {
  if (!raw || typeof raw !== 'object' || !raw.places || typeof raw.places !== 'object') return null;
  const places = {};
  for (const [id, p] of Object.entries(raw.places).slice(0, 24)) {
    if (!/^o[a-z0-9]{6,16}$/.test(id) || !p || typeof p !== 'object') continue;
    const out = { on: p.on === true };
    for (const [k, [low, high]] of Object.entries(NUMBERS)) if (Number.isFinite(p[k])) out[k] = Math.min(high, Math.max(low, p[k]));
    for (const k of COLOURS) if (COLOR.test(p[k])) out[k] = p[k];
    places[id] = out;
  }
  if (!Object.keys(places).length) return null;
  return { places, ...(Number.isFinite(raw.seconds) && { seconds: Math.min(60, Math.max(0, raw.seconds)) }), ...(Object.hasOwn(GLIDES, raw.ease) && raw.ease !== 'smooth' && { ease: raw.ease }) };
}
const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(Math.min(255, Math.max(0, parseInt(a.slice(i, i + 2), 16) + (parseInt(b.slice(i, i + 2), 16) - parseInt(a.slice(i, i + 2), 16)) * t))).toString(16).padStart(2, '0')).join('');

export function createGlide() {
  const going = new Map(); // id -> { from, start, seconds, ease }
  const at = (o, now) => {
    const g = going.get(o.id);
    if (!g) return o;
    const t = g.seconds ? (now - g.start) / 1000 / g.seconds : 1;
    if (t >= 1) {
      going.delete(o.id);
      return o;
    }
    const k = EASE[g.ease](Math.max(0, t)),
      out = { ...o };
    for (const key of Object.keys(NUMBERS)) {
      const to = key === 'high' && o.kind === 'notes' ? undefined : o[key] ?? PLAIN[key],
        from = g.from[key] ?? PLAIN[key];
      if (to !== undefined && from !== undefined && to !== from) out[key] = key === 'opacity' || key === 'size' ? Math.max(0.001, from + (to - from) * k) : from + (to - from) * k;
    }
    const to = o.color || '#ffffff';
    if (g.from.color !== to) out.color = mix(g.from.color, to, k);
    if (g.from.back && o.back) out.back = mix(g.from.back, o.back, k);
    return out;
  };
  return {
    /** The overlays with the places of a cue; those that are on already set off from where they are. */
    take(overlays, glide, seconds, now) {
      return overlays.map((o) => {
        const p = glide.places[o.id];
        if (!p) return o;
        const next = { ...o, ...p };
        for (const k of [...COLOURS, 'opacity', 'width', 'turned']) if (o[k] !== undefined && p[k] === undefined) delete next[k];
        if (o.on && p.on && seconds > 0) going.set(o.id, { from: { color: '#ffffff', ...at(o, now) }, start: now, seconds, ease: EASE[glide.ease] ? glide.ease : 'smooth' });
        else going.delete(o.id);
        return next;
      });
    },
    /** The overlays as they are at this moment. */
    now: (overlays, now) => (going.size ? overlays.map((o) => at(o, now)) : overlays),
    get moving() {
      return going.size > 0;
    },
    stop: () => going.clear(),
  };
}
