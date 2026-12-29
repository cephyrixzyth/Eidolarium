// Hearing what is said, through the speech recognition of the browser. One recogniser
// serves everything that listens: live data, the teleprompter and captions. On a
// recent Chrome or Edge the sound can stay on this computer.
const PROBLEMS = {
  'not-allowed': 'The microphone is not allowed for this page.',
  network: 'The browser could not reach its speech service.',
  'language-not-supported': 'This language is not supported.',
  'audio-capture': 'No microphone was found.',
};
const MISSING = 'This browser has no speech recognition. Chrome and Edge have it.';

export function createSpeech({
  Recogniser = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition,
  local = () => false,
  language = () => '',
  fallback = () => globalThis.navigator?.language || 'en-US',
  later = (fn, ms) => setTimeout(fn, ms),
} = {}) {
  const wanted = new Map(), // who listens -> the language, '' for the usual one
    hearers = new Set();
  let rec = null,
    running = '', // the language and place of the recogniser at work
    text,
    error = '',
    note = '',
    wait = 0;
  function stop() {
    const old = rec;
    rec = null;
    running = '';
    text = undefined;
    error = note = '';
    old?.abort?.();
  }
  /** Whether the language is on this computer. Fetches it once when it can be. */
  async function ready(lang, mine) {
    if (typeof Recogniser.available !== 'function') throw new Error('This browser cannot recognize speech on this computer. Update Chrome or Edge, or turn that setting off.');
    const ask = { langs: [lang], processLocally: true };
    const is = await Recogniser.available(ask);
    if (is === 'available') return;
    if (is === 'unavailable') throw new Error('This browser has no ' + lang + ' for use on this computer. Try the language with its country, such as en-US.');
    if (mine === rec) note = 'The browser is fetching ' + lang + ' for use on this computer.';
    if (!(await Recogniser.install(ask))) throw new Error('The browser could not fetch ' + lang + '.');
  }
  async function start(lang, here, key) {
    running = key;
    const mine = (rec = new Recogniser());
    Object.assign(rec, { continuous: true, interimResults: true, lang });
    rec.onresult = (e) => {
      error = '';
      wait = 0;
      const results = [...e.results];
      text = results.slice(-2).map((r) => r[0].transcript.trim()).join(' ').slice(-400);
      const from = Number.isInteger(e.resultIndex) ? e.resultIndex : results.length - 1;
      // What is certain is told once; the rest is told anew until it is.
      const news = { sure: results.slice(from).filter((r) => r.isFinal).map((r) => r[0].transcript.trim()), guess: results.slice(from).filter((r) => !r.isFinal).map((r) => r[0].transcript.trim()).join(' '), text, lang };
      for (const f of hearers) f(news);
    };
    rec.onerror = (e) => {
      error = PROBLEMS[e.error] || '';
      if (error) wait = Math.min(30000, (wait || 1000) * 2);
    };
    // It stops by itself after a silence.
    rec.onend = () => mine === rec && later(() => mine === rec && start(lang, here, key), wait || 200);
    try {
      if (here) {
        rec.processLocally = true;
        await ready(lang, mine);
        if (mine !== rec) return;
        note = '';
      }
      rec.start();
    } catch (e) {
      if (mine !== rec) return;
      error = e.message;
      note = '';
      later(() => mine === rec && start(lang, here, key), (wait = Math.min(60000, (wait || 5000) * 2)));
    }
  }
  function settle() {
    if (!wanted.size || !Recogniser) return void (rec && stop());
    const lang = [...wanted.values()].find(Boolean) || language() || fallback(),
      here = !!local(),
      key = lang + (here ? ' here' : '');
    if (rec && key === running) return;
    if (rec) stop();
    start(lang, here, key);
  }
  const api = {
    /** Asks for speech, in a language or '' for the usual one; null when it is no longer needed. */
    want(who, lang) {
      if (lang === null) {
        if (!wanted.delete(who)) return;
      } else {
        if (wanted.get(who) === lang) return settle();
        wanted.set(who, lang);
      }
      settle();
    },
    hear(fn) {
      hearers.add(fn);
      return () => hearers.delete(fn);
    },
    refresh: settle,
    read: () => text,
    get language() {
      return running.replace(/ here$/, '');
    },
    problem: () => (Recogniser ? error || note : MISSING),
    /** The same thing for live-data.js. */
    source: (who) => ({ tick: (lang) => (lang === null ? wanted.has(who) && api.want(who, null) : api.want(who, lang)), read: () => text, problem: () => api.problem() }),
  };
  return api;
}
