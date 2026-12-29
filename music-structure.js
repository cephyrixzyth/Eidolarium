// Music structure: estimates of what the music is made of and where it is
// going, from the same log spectrum the scenes read. Pure logic, no DOM.
//
// - percussive and harmonic: a causal split of each frame. A band that stands
//   out against its own recent past is a hit; one that stands out against its
//   neighbours for a while is a held note.
// - drums, bassline and voice: estimates built from that split. They are not
//   separated stems: a synth lead in the vocal range counts as voice. Real
//   levels come from stem files (stems.js) when the show has them.
// - build, drop and section: how far a build-up has come, a pulse when the
//   bass comes back after one, and a pulse when the sound changes character.

export const STRUCTURE_KEYS = ['percussive', 'harmonic', 'drums', 'bassline', 'voice', 'guitar', 'piano', 'rest', 'build', 'drop', 'section'];
export const STRUCTURE_LABELS = {
  percussive: 'Percussive sound',
  harmonic: 'Held notes',
  drums: 'Drums (estimate or stem)',
  bassline: 'Bass line (estimate or stem)',
  voice: 'Voice and lead (estimate or stem)',
  // No estimate for these three: 0 until the track has stems.
  guitar: 'Guitar (stem only)',
  piano: 'Piano (stem only)',
  rest: 'Everything else (stem only)',
  build: 'Build-up',
  drop: 'Drop',
  section: 'Section change',
};

const STEP = 1 / 30; // analysis rate; frames in between reuse the last result
const HISTORY = 13; // about 0.4 s of frames for the harmonic median
const SPREAD = 4; // bands on each side for the percussive median
const LOW_HZ = 30,
  HIGH_HZ = 16000;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

const scratch = [];
function median(n) {
  // Insertion sort: n is at most 13 and nearly sorted between bands.
  for (let i = 1; i < n; i++) {
    const v = scratch[i];
    let j = i - 1;
    while (j >= 0 && scratch[j] > v) {
      scratch[j + 1] = scratch[j];
      j--;
    }
    scratch[j + 1] = v;
  }
  return scratch[n >> 1];
}

// The log band a frequency falls in (see logSpectrum in audio-analysis.js).
export const bandOf = (hz, bands = 64) => clamp(Math.floor((bands * Math.log(hz / LOW_HZ)) / Math.log(HIGH_HZ / LOW_HZ)), 0, bands - 1);

export function createMusicStructure() {
  let bands = 0,
    past = [], // rings of recent frames, one array per band
    cursor = 0,
    filled = 0,
    prev = null,
    held = null, // the loudest value of each band since the last step
    last = NaN,
    clock = 0;
  const out = Object.fromEntries(STRUCTURE_KEYS.map((k) => [k, 0]));
  out.fired = [];
  // Running averages of the low end, the high end and the rate of onsets.
  let avg, sinceDrop, sinceSection, lowGone, peakBuild, profile;
  function reset(n) {
    bands = n;
    past = Array.from({ length: n }, () => new Float32Array(HISTORY));
    prev = new Float32Array(n);
    held = new Uint8Array(n);
    cursor = 0;
    filled = 0;
    clock = 0;
    avg = { low: [0, 0, 0, 0], high: [0, 0], flux: [0, 0], level: [0, 0] };
    sinceDrop = 1e9;
    sinceSection = 0;
    lowGone = 0;
    peakBuild = 0;
    profile = { now: new Float32Array(8), before: new Float32Array(8) };
    for (const k of STRUCTURE_KEYS) out[k] = 0;
  }

  // One analysis step. `spectrum` is a byte log spectrum.
  function step(spectrum, dt) {
    clock += dt;
    const n = bands;
    const sum = { h: 0, p: 0, total: 0, drums: 0, bass: 0, voice: 0, low: 0, high: 0, flux: 0 };
    const count = { bass: 0, voice: 0, low: 0, high: 0 };
    const bassTop = bandOf(260, n),
      kickTop = bandOf(130, n),
      voiceFrom = bandOf(260, n) + 1,
      voiceTo = bandOf(3800, n),
      highFrom = bandOf(2500, n);
    for (let b = 0; b < n; b++) past[b][cursor] = spectrum[b] / 255;
    cursor = (cursor + 1) % HISTORY;
    filled = Math.min(HISTORY, filled + 1);
    for (let b = 0; b < n; b++) {
      const x = spectrum[b] / 255;
      for (let i = 0; i < filled; i++) scratch[i] = past[b][i];
      const h = median(filled);
      const from = Math.max(0, b - SPREAD),
        to = Math.min(n - 1, b + SPREAD);
      for (let i = from; i <= to; i++) scratch[i - from] = spectrum[i] / 255;
      const p = median(to - from + 1);
      // Soft masks. What rose above its own past is percussive even when it
      // is as narrow as a kick, so the rise joins the percussive side.
      const rise = Math.max(0, x - h);
      const P = p * p * 0.5 + rise * rise * 4,
        H = h * h;
      const maskP = P + H > 1e-6 ? P / (P + H) : 0;
      const e = x * x;
      const perc = e * maskP,
        harm = e - perc;
      sum.p += perc;
      sum.h += harm;
      sum.total += e;
      if (b <= bassTop) {
        sum.bass += harm;
        count.bass++;
      }
      if (b >= voiceFrom && b <= voiceTo) {
        sum.voice += harm;
        count.voice++;
      }
      if (b <= kickTop) {
        sum.low += e;
        count.low++;
      }
      if (b >= highFrom) {
        sum.high += e;
        count.high++;
      }
      sum.flux += Math.max(0, x - prev[b]);
      prev[b] = x;
    }
    const level = (v) => clamp(Math.sqrt(v) * 1.25);
    const ease = (key, target, up, down) => {
      const tau = target > out[key] ? up : down;
      out[key] += (target - out[key]) * (1 - Math.exp(-dt / tau));
    };
    ease('percussive', level(sum.p / n), 0.01, 0.12);
    ease('harmonic', level(sum.h / n), 0.12, 0.3);
    ease('drums', level((sum.p / n) * 1.6), 0.01, 0.15);
    ease('bassline', level(sum.bass / count.bass), 0.05, 0.2);
    ease('voice', level(sum.voice / count.voice), 0.06, 0.25);

    // Slow features. Each list holds averages from fast to slow.
    const follow = (list, x, taus) => taus.forEach((tau, i) => (list[i] += (x - list[i]) * (1 - Math.exp(-dt / Math.min(tau, Math.max(dt, clock))))));
    const low = sum.low / count.low,
      high = sum.high / count.high,
      flux = sum.flux / n;
    follow(avg.low, low, [0.12, 1, 4, 24]);
    follow(avg.high, high, [1.5, 10]);
    follow(avg.flux, flux, [1.5, 10]);
    follow(avg.level, sum.total / n, [1, 24]);
    const playing = avg.level[0] > 0.004;

    // Build-up: brighter and busier than the last ten seconds, while the low
    // end thins out. Two of the three together make a clear build.
    const over = (a, b, span) => (b > 1e-5 ? clamp((a / b - 1.05) / span) : 0);
    const brighter = over(avg.high[0], avg.high[1], 0.7);
    const busier = over(avg.flux[0], avg.flux[1], 0.7);
    const thinner = avg.low[3] > 0.01 ? clamp((1 - avg.low[1] / avg.low[3] - 0.25) / 0.5) : 0;
    const ready = clock > 6 && playing;
    const target = ready ? clamp(brighter * 0.45 + busier * 0.35 + thinner * 0.4) : 0;
    ease('build', target, 1.5, 1.2);
    peakBuild = Math.max(peakBuild - dt / 8, out.build);
    lowGone = playing && avg.low[3] > 0.01 && avg.low[1] < avg.low[3] * 0.55 ? lowGone + dt : Math.max(0, lowGone - dt * 3);

    out.fired = [];
    sinceDrop += dt;
    sinceSection += dt;
    out.drop *= Math.exp(-dt / 1.2);
    out.section *= Math.exp(-dt / 0.6);
    // Drop: the low end comes back hard after a build or a stretch without it.
    const back = avg.low[0] > avg.low[1] * 1.5 && avg.low[0] > avg.low[3] * 0.9 && avg.low[0] > 0.03;
    if (ready && sinceDrop > 6 && back && lowGone >= 1.2 && (peakBuild > 0.3 || lowGone >= 3)) {
      out.drop = 1;
      sinceDrop = 0;
      lowGone = 0;
      peakBuild = 0;
      out.build = 0;
      out.fired.push('drop');
    }

    // Section change: the balance of eight wide bands moves away from what it
    // has been for a while. The silence at the start or end does not count.
    let distance = 0,
      size = 0;
    const group = n / 8;
    for (let g = 0; g < 8; g++) {
      let e = 0;
      for (let b = Math.floor(g * group); b < Math.floor((g + 1) * group); b++) e += spectrum[b] / 255;
      e /= group;
      profile.now[g] += (e - profile.now[g]) * (1 - Math.exp(-dt / Math.min(2, Math.max(dt, clock))));
      profile.before[g] += (e - profile.before[g]) * (1 - Math.exp(-dt / Math.min(12, Math.max(dt, sinceSection))));
      distance += Math.abs(profile.now[g] - profile.before[g]);
      size += Math.max(profile.now[g], profile.before[g]);
    }
    const novelty = size > 0.1 ? distance / size : 0;
    const dropped = out.fired.length > 0;
    if (playing && clock > 8 && novelty > 0.12 && sinceSection > (dropped ? 2 : 8) && (dropped || novelty > 0.3)) {
      out.section = 1;
      sinceSection = 0;
      profile.before.set(profile.now);
      out.fired.push('section');
    }
  }

  // Call with the current log spectrum and time in seconds. Returns the same
  // object each time; `fired` names what happened in this call.
  return function structure(spectrum, t) {
    if (bands !== spectrum.length || t < last - 0.05 || t > last + 2) {
      reset(spectrum.length);
      last = t;
      return out;
    }
    if (Number.isNaN(last)) last = t;
    out.fired = [];
    for (let b = 0; b < bands; b++) if (spectrum[b] > held[b]) held[b] = spectrum[b];
    if (t - last < STEP * 0.9) return out;
    step(held, Math.min(0.2, t - last));
    held.fill(0);
    last = t;
    return out;
  };
}
