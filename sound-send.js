// Sends the music heard here to WLED controllers, in WLED's own audio sync
// format (the launcher packs it, light_devices.py). 40 packets a second.
const EVERY_MS = 25;

/** WLED's 16 bands from the 64-band log spectrum (0..255), as 0..1. */
export function sixteenBands(log) {
  const size = log.length / 16;
  return Array.from({ length: 16 }, (_, b) => {
    let top = 0;
    for (let i = Math.floor(b * size); i < Math.floor((b + 1) * size); i++) top = Math.max(top, log[i]);
    return Math.round((top / 255) * 1000) / 1000;
  });
}

/** The loudest frequency in Hz, from a byte spectrum. */
export function peakHz(spectrum, sampleRate) {
  let at = 0;
  for (let i = 1; i < spectrum.length; i++) if (spectrum[i] > spectrum[at]) at = i;
  return spectrum[at] ? Math.round((at * sampleRate) / 2 / spectrum.length) : 0;
}

export function createSoundSender({ settings, bridge }) {
  let last = -1e9,
    busy = false,
    beat = false;
  return {
    tick(a, now) {
      if (!settings.get('dmx.wledSound')) return;
      // A hit between two packets is not lost.
      beat = beat || a.kick > 0.9;
      const { available, lead } = bridge.status();
      if (!available || !lead || busy || now - last < EVERY_MS - 2) return;
      last = now;
      busy = true;
      const body = JSON.stringify({ level: Math.min(1, a.level || 0), bands: sixteenBands(a.logSpectrum), peak: beat, hz: peakHz(a.spectrum, a.sampleRate || 44100) });
      beat = false;
      bridge.post('/api/wled-sound', body).catch(() => {}).finally(() => (busy = false));
    },
  };
}
