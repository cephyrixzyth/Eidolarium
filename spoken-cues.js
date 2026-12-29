// Spoken cues: a cue says a sentence aloud with a voice of this computer.
// The voice and its speed belong to the computer, not to the show.

const KEY = 'eidolarium.voice';
export const VOICE_LIMITS = { rate: [0.5, 2], pitch: [0, 2], volume: [0, 1] };
export function readVoice(storage = globalThis.localStorage) {
  let raw = {};
  try {
    raw = JSON.parse(storage?.getItem(KEY) || '{}') || {};
  } catch {}
  const out = { voice: typeof raw.voice === 'string' ? raw.voice.slice(0, 200) : '' };
  for (const [k, [low, high]] of Object.entries(VOICE_LIMITS)) out[k] = Number.isFinite(raw[k]) ? Math.min(high, Math.max(low, raw[k])) : 1;
  return out;
}
/** The voice to use: the chosen one, else one of the same language, else the first of the computer. */
export function pickVoice(voices, wanted, language = '') {
  return voices.find((v) => v.voiceURI === wanted) || voices.find((v) => v.lang?.toLowerCase().startsWith(language.toLowerCase().slice(0, 2)) && v.default) || voices.find((v) => v.default) || null;
}

export function createSpeaker({ speech = globalThis.speechSynthesis, Say = globalThis.SpeechSynthesisUtterance, notify = () => {} } = {}) {
  const settings = readVoice();
  return {
    settings,
    set(next) {
      Object.assign(settings, next);
      try {
        localStorage.setItem(KEY, JSON.stringify(settings));
      } catch {}
    },
    voices: () => speech?.getVoices() || [],
    /** Says it, after stopping what was still being said. Returns what is wrong, or ''. */
    say(text) {
      if (!speech || !Say) return 'this browser cannot speak.';
      speech.cancel();
      if (/^stop$/i.test(text.trim())) return '';
      if (!this.voices().length) return 'this computer has no voices for the browser. Add one in the settings of the system.';
      const u = new Say(text),
        voice = pickVoice(this.voices(), settings.voice, document.documentElement.lang || navigator.language);
      if (voice) (u.voice = voice), (u.lang = voice.lang);
      Object.assign(u, { rate: settings.rate, pitch: settings.pitch, volume: settings.volume });
      u.onerror = (e) => {
        if (!['canceled', 'interrupted'].includes(e.error)) notify('The spoken cue failed: ' + (e.error === 'not-allowed' ? 'click once in the studio first.' : e.error));
      };
      speech.speak(u);
      return '';
    },
    stop: () => speech?.cancel(),
  };
}

/** The row in the Cue sounds panel. */
export function speakerRow(speaker) {
  const row = document.createElement('div');
  row.className = 'cue-settings';
  row.id = 'cue-voice';
  const label = (text, control) => {
    const l = document.createElement('label');
    l.append(text + ' ', control);
    return l;
  };
  const voice = document.createElement('select');
  voice.setAttribute('aria-label', 'Voice of spoken cues');
  const fill = () => {
    const list = speaker.voices();
    voice.replaceChildren(new Option(list.length ? 'The voice of this computer' : 'No voices on this computer', ''), ...list.map((v) => new Option(v.name + ' (' + v.lang + ')', v.voiceURI)));
    if (speaker.settings.voice && !list.some((v) => v.voiceURI === speaker.settings.voice)) voice.append(new Option('Not on this computer', speaker.settings.voice));
    voice.value = speaker.settings.voice;
  };
  voice.onchange = () => speaker.set({ voice: voice.value });
  const slide = (key, name) => {
    const i = document.createElement('input');
    Object.assign(i, { type: 'range', min: VOICE_LIMITS[key][0], max: VOICE_LIMITS[key][1], step: 0.05, value: speaker.settings[key] });
    i.oninput = () => speaker.set({ [key]: i.valueAsNumber });
    return label(name, i);
  };
  const state = document.createElement('span'),
    test = document.createElement('button');
  state.setAttribute('role', 'status');
  Object.assign(test, { type: 'button', className: 'secondary', textContent: 'Try the voice' });
  test.onclick = () => (state.textContent = speaker.say('Five minutes to the show.'));
  row.append(label('Spoken cues with', voice), slide('rate', 'Speed'), slide('pitch', 'Pitch'), slide('volume', 'Level'), test, state);
  // Browsers bring their voices a moment after the page opens.
  globalThis.speechSynthesis?.addEventListener?.('voiceschanged', fill);
  fill();
  return row;
}
