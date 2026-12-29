// Stem files for the playing track. A producer's drums, bass and vocals
// exports (or the output of a separation tool) are reduced to level curves
// when they are added and then follow the track's play position, so nothing
// has to be separated or kept in sync while the show runs. The audio itself
// is not kept or played.

export const STEMS = [
  ['drums', 'Drums'],
  ['bassline', 'Bass'],
  ['voice', 'Vocals'],
  ['guitar', 'Guitar'],
  ['piano', 'Piano'],
  ['rest', 'Everything else'],
];
export const STEM_RATE = 50; // level values per second

const NAMES = {
  drums: /drum|perc|beat|kick/i,
  bassline: /bass/i,
  voice: /vocal|voice|vox|acap|sing/i,
  guitar: /guitar/i,
  piano: /piano|keys/i,
  rest: /other|rest|instrumental|synth|melody/i,
};
// Which stem a file name says it is, or ''. The last match wins, so
// "Drum and Bass Anthem - vocals.wav" is the vocals.
export function stemOf(name) {
  const base = String(name).replace(/\.[^.]+$/, '');
  let best = '',
    at = -1;
  for (const [stem, pattern] of Object.entries(NAMES)) {
    const all = [...base.matchAll(new RegExp(pattern, 'gi'))];
    const index = all.length ? all.at(-1).index : -1;
    if (index > at) {
      at = index;
      best = stem;
    }
  }
  return best;
}

// Loudness over time, 0..1, scaled so the loud parts of the stem reach 1.
// `channels` are Float32Arrays.
export function stemLevels(channels, sampleRate, rate = STEM_RATE) {
  const meter = createLevelMeter(sampleRate, rate);
  if (channels.length) meter.add(channels);
  return meter.finish();
}

// The same for sound that comes in stretches: add([left, right]) in order.
export function createLevelMeter(sampleRate, rate = STEM_RATE) {
  const hop = sampleRate / rate,
    out = [];
  let at = 0,
    sum = 0,
    count = 0,
    end = Math.floor(hop);
  const close = () => {
    out.push(Math.sqrt(sum / Math.max(1, count)));
    sum = count = 0;
    end = Math.floor((out.length + 1) * hop);
  };
  return {
    add(channels) {
      const n = channels[0].length;
      for (let k = 0; k < n; k++, at++) {
        if (at >= end) close();
        for (const data of channels) sum += data[k] * data[k];
        count += channels.length;
      }
    },
    finish() {
      if (count) close();
      return scaled(Float32Array.from(out));
    },
  };
}
function scaled(out) {
  const sorted = Float32Array.from(out).sort();
  const loud = sorted[Math.floor(sorted.length * 0.98)] || 0;
  if (loud > 1e-4) for (let i = 0; i < out.length; i++) out[i] = Math.min(1, out[i] / loud);
  else out.fill(0);
  return out;
}

export function levelAt(levels, seconds, rate = STEM_RATE) {
  const x = seconds * rate - 0.5;
  if (!levels?.length || x < -0.5 || x > levels.length) return 0;
  const i = Math.min(levels.length - 1, Math.max(0, Math.floor(x)));
  const next = Math.min(levels.length - 1, i + 1);
  return levels[i] + (levels[next] - levels[i]) * Math.min(1, Math.max(0, x - i));
}

// Holds the level curves of the stems added for one track.
export function createStems() {
  let stems = new Map();
  return {
    async add(file, decode) {
      const stem = stemOf(file.name);
      if (!stem) return '';
      const buffer = await decode(await file.arrayBuffer());
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
      stems.set(stem, { name: file.name, levels: stemLevels(channels, buffer.sampleRate) });
      return stem;
    },
    /** Level curves that were made elsewhere, by stem. */
    put(levels, name) {
      for (const [stem, curve] of Object.entries(levels)) if (STEMS.some(([s]) => s === stem)) stems.set(stem, { name, levels: curve });
    },
    clear() {
      stems = new Map();
    },
    get names() {
      return [...stems].map(([stem, { name }]) => ({ stem, name }));
    },
    // Writes the levels at a track position over the estimates in `signal`.
    apply(signal, seconds) {
      for (const [stem, { levels }] of stems) signal[stem] = levelAt(levels, seconds);
      return stems.size > 0;
    },
  };
}
