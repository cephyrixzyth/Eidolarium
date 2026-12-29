// Shows the studio, the remote and the guest page in another language or in the
// words of another country. The page stays American English in the code; this swaps
// the words where they stand and keeps doing so when something new appears. The words
// are in words/<code>.json. A country's file only holds what differs from its
// language, so what it leaves out comes from there. What nobody translated can come
// from the browser's own translator or from a file somebody made.
import { setLocale } from './languages.js';

// Languages that come with Eidolarium, with their versions. The first is the one the others start from.
export const VERSIONS = {
  en: [['en-US', 'English (United States)'], ['en-GB', 'English (United Kingdom)']],
  es: [['es', 'Español (España)'], ['es-MX', 'Español (México)']],
  fr: [['fr', 'Français (France)'], ['fr-CA', 'Français (Canada)']],
  de: [['de', 'Deutsch (Deutschland)'], ['de-CH', 'Deutsch (Schweiz)']],
  pt: [['pt', 'Português (Portugal)'], ['pt-BR', 'Português (Brasil)']],
  it: [['it', 'Italiano']],
  nl: [['nl', 'Nederlands']],
  pl: [['pl', 'Polski']],
  ja: [['ja', '日本語']],
  ko: [['ko', '한국어']],
  zh: [['zh', '简体中文'], ['zh-Hant', '繁體中文']],
};
export const ENGLISH = 'en-US';
const HERE = Object.values(VERSIONS).flat();
const OTHERS = [['sv', 'Svenska'], ['da', 'Dansk'], ['no', 'Norsk'], ['fi', 'Suomi'], ['cs', 'Čeština'], ['hu', 'Magyar'], ['ro', 'Română'], ['el', 'Ελληνικά'], ['tr', 'Türkçe'], ['uk', 'Українська'], ['ru', 'Русский'], ['hi', 'हिन्दी'], ['id', 'Bahasa Indonesia'], ['vi', 'Tiếng Việt']];
export const LANGUAGES = [...HERE, ...OTHERS.map(([code, name]) => [code, name + ' (translated by the browser)'])];
/** For the settings: the language somebody picks, or the one an administrator chose for everyone. */
export const INTERFACE_LANGUAGES = [['default', 'Same as for everyone'], ...LANGUAGES];
const CODES = new Set(LANGUAGES.map(([code]) => code)),
  NAMES = new Set(LANGUAGES.map(([, name]) => name));
export const isLanguage = (code) => CODES.has(code);
export const isBuiltIn = (code) => HERE.some(([c]) => c === code);
/** The files a language is made of, nearest first: es-MX is es-MX, then es. Traditional Chinese has every word itself. */
export const wordFiles = (code) => (code === ENGLISH ? [] : code === 'en-GB' || code === 'zh-Hant' || !code.includes('-') ? [code] : [code, code.split('-')[0]]);
const isEnglish = (code) => code.startsWith('en');
// What the browser calls it, for dates, numbers, hyphens and screen readers.
const tagOf = (code) => ({ pt: 'pt-PT', zh: 'zh-Hans' })[code] || code;
const ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'alt'];
// Never touched: what people typed or named, and code.
const LEAVE = '[translate=no], textarea, script, style, code, pre, svg, [contenteditable=true]';
// Not sent to the browser's translator either: names of looks, cues, songs and people.
const NAMED = '[dir=auto], #cue-list, #gallery, #library-list, .preset-card, .guest-items, .stream-chat-log, .karaoke-queue, .karaoke-songs, #scene-name, #scene-family, .overlay-list, [data-own-words]';
const MOST = 6000; // words kept from the browser's translator

/** Looks words up. `books`: list of { English: words }, the first that knows it wins. */
export function createWords(books) {
  const look = (text) => {
    for (const book of books) if (Object.hasOwn(book, text)) return book[text];
    return null;
  };
  return (raw) => {
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!/\p{L}/u.test(text)) return null;
    let found = look(text);
    if (found === null && /\d/.test(text)) {
      // "12 songs" is the same words as "3 songs".
      const numbers = [],
        shape = text.replace(/\d+(?:[.,’\u00a0\u202f]\d+)*/g, (n) => (numbers.push(n), '#'));
      found = look(shape);
      if (found !== null) found = found.replace(/#/g, () => numbers.shift() ?? '');
    }
    if (found === null) {
      const end = /\s?[:…]$/.exec(text)?.[0];
      const plain = end && look(text.slice(0, -end.length));
      if (plain) found = plain + end;
    }
    if (found === null) return null;
    return raw.match(/^\s*/)[0] + found + raw.match(/\s*$/)[0];
  };
}
/** Turns the spelling and words of one country into those of another. `rules`: [from, to],
 *  whole words, the first that fits wins; * at an end stands for more letters. */
export function createRules(rules = []) {
  if (!rules.length) return (text) => text;
  const plain = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const bare = rules.map(([from, to]) => [from.replace(/^\*|\*$/g, ''), to.replace(/^\*|\*$/g, '')]);
  const parts = rules.map(([from], i) => {
    const open = from.startsWith('*') || !/^\p{L}/u.test(bare[i][0]) ? '' : '(?<!\\p{L})',
      shut = from.endsWith('*') || !/\p{L}$/u.test(bare[i][0]) ? '' : '(?!\\p{L})';
    return '(' + open + plain(bare[i][0]) + shut + ')';
  });
  const all = new RegExp(parts.join('|'), 'giu');
  return (text) =>
    text.replace(all, (found, ...groups) => {
      const to = bare[groups.findIndex((g, i) => i < bare.length && g !== undefined)][1];
      if (found.length > 1 && found === found.toUpperCase() && found !== found.toLowerCase()) return to.toUpperCase();
      return found[0] !== found[0].toLowerCase() ? to[0].toUpperCase() + to.slice(1) : to;
    });
}
const REGIONS = {
  en: (r) => (['GB', 'AU', 'NZ', 'IE', 'IN', 'ZA'].includes(r) ? 'en-GB' : ENGLISH),
  es: (r) => (r && r !== 'ES' ? 'es-MX' : 'es'),
  fr: (r) => (r === 'CA' ? 'fr-CA' : 'fr'),
  de: (r) => (r === 'CH' || r === 'LI' ? 'de-CH' : 'de'),
  pt: (r) => (r === 'BR' ? 'pt-BR' : 'pt'),
  zh: (r, parts) => (parts.includes('HANT') || (!parts.includes('HANS') && ['TW', 'HK', 'MO'].includes(r)) ? 'zh-Hant' : 'zh'),
};
/** The version of a language that comes closest to what a browser asks for, or ''. */
export function browserLanguage(list = globalThis.navigator?.languages || []) {
  for (const l of list) {
    const [language, ...more] = String(l).split('-'),
      parts = more.map((p) => p.toUpperCase()),
      code = language.toLowerCase();
    if (REGIONS[code]) return REGIONS[code](parts.find((p) => /^([A-Z]{2}|\d{3})$/.test(p)) || '', parts);
    if (isBuiltIn(code)) return code;
  }
  return '';
}
/** What to show: the person's own choice, then the administrator's, then American English. */
export function chooseLanguage(own, site, browser) {
  if (isLanguage(own)) return own;
  if (site === 'auto') return browserLanguage(browser) || ENGLISH;
  return isLanguage(site) ? site : ENGLISH;
}
// The administrator's choice. The last answer is kept, so that a page starts in it.
const SITE_KEY = 'eidolarium.language.site';
export function keptSiteLanguage() {
  try {
    return localStorage.getItem(SITE_KEY) || '';
  } catch {
    return '';
  }
}
export function keepSiteLanguage(code) {
  const site = code === 'auto' || isLanguage(code) ? code : '';
  try {
    site ? localStorage.setItem(SITE_KEY, site) : localStorage.removeItem(SITE_KEY);
  } catch {
    /* asked again next time */
  }
  return site;
}
/** Asks the server. `url` is where this page's server tells it. */
export async function askSiteLanguage(url = '/account/status') {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) return keptSiteLanguage();
    return keepSiteLanguage((await r.json()).language);
  } catch {
    return keptSiteLanguage();
  }
}
const files = new Map();
function wordFile(code) {
  if (!files.has(code)) {
    const got = fetch(new URL('./words/' + code + '.json', import.meta.url), { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error('its words could not be loaded.');
      return r.json();
    });
    got.catch(() => files.delete(code));
    files.set(code, got);
  }
  return files.get(code);
}
/** Looks words up in the files of a language, nearest first; each file's rules go over what comes from behind it. */
export function createFinder(list, own = [], base = null) {
  const mine = createWords(own);
  let find = base || (() => null);
  for (const file of [...list].reverse()) {
    const behind = find,
      here = createWords([file.words || {}]),
      rules = createRules(file.rules);
    find = (raw) => {
      const found = here(raw);
      if (found !== null) return found;
      const more = behind(raw);
      return more === null ? null : rules(more);
    };
  }
  // "Reset {} to its default" is every such text whose {} is known too.
  const shapes = [...new Set(list.flatMap((file) => Object.keys(file.words || {})))]
    .filter((k) => k.includes('{}'))
    .map((key) => ({ key, start: key.slice(0, key.indexOf('{}')), end: key.slice(key.indexOf('{}') + 2) }));
  const known = (raw) => mine(raw) ?? find(raw);
  return (raw) => {
    const found = known(raw);
    if (found !== null || !shapes.length) return found;
    const text = raw.replace(/\s+/g, ' ').trim();
    for (const { key, start, end } of shapes) {
      if (text.length <= start.length + end.length || !text.startsWith(start) || !text.endsWith(end)) continue;
      const inner = known(text.slice(start.length, text.length - end.length));
      if (inner !== null) return known(key).replace('{}', () => inner);
    }
    return null;
  };
}
const readBook = (key) => {
  try {
    const b = JSON.parse(localStorage.getItem(key) || '{}');
    return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
  } catch {
    return {};
  }
};
/** A file of words: { language, words: { English: words } }. Returns what is usable of it. */
export function readWordFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That is not a file of words.');
  }
  if (data?.format !== 'eidolarium-words' || !CODES.has(data.language) || !data.words || typeof data.words !== 'object') throw new Error('That is not a file of words.');
  const words = Object.fromEntries(Object.entries(data.words).filter(([k, v]) => k && k.length <= 2000 && typeof v === 'string' && v.trim() && v.length <= 4000).slice(0, 20000));
  return { language: data.language, words };
}

/** translator: createBrowserTranslator() for the rest, or null. */
export function createInterfaceLanguage({ root = document, translator = null, onState = () => {} } = {}) {
  const texts = new Map(), // text node -> { from, to }
    marks = new Map(); // element -> { title: { from, to }, … }
  let code = ENGLISH,
    find = () => null,
    own = {},
    learned = {},
    rest = false,
    observer = null,
    queue = new Set(),
    working = false,
    state = '',
    turn = 0;
  const unknown = new Set();
  // The browser's translator knows languages, not every country's version.
  const asked = () => (code === 'zh-Hant' ? code : code.split('-')[0]);
  function put(raw, element) {
    const text = raw.replace(/\s+/g, ' ').trim();
    if (NAMES.has(text) || (isEnglish(code) && element.closest(NAMED))) return null;
    const to = find(raw);
    if (to !== null) return to;
    if (/\p{L}{2}/u.test(text) && !element.closest(NAMED)) {
      unknown.add(text);
      if (rest) ask(text);
    }
    return null;
  }
  function doText(n) {
    const p = n.parentElement;
    if (!p || p.closest(LEAVE)) return;
    const was = texts.get(n),
      raw = was && n.data === was.to ? was.from : n.data;
    const to = put(raw, p);
    if (to === null || to === raw) {
      if (was && n.data === was.to) n.data = was.from;
      return void texts.delete(n);
    }
    // A choice without a value of its own is known by its words.
    if (p.localName === 'option' && !p.hasAttribute('value')) p.setAttribute('value', raw.trim());
    texts.set(n, { from: raw, to });
    if (n.data !== to) n.data = to;
  }
  function doMarks(e) {
    if (e.closest(LEAVE) && !e.matches('textarea')) return;
    const was = marks.get(e);
    for (const a of ATTRIBUTES) {
      const now = e.getAttribute(a);
      if (!now) continue;
      const kept = was?.[a],
        raw = kept && now === kept.to ? kept.from : now,
        to = put(raw, e);
      if (to === null || to === raw) {
        if (kept && now === kept.to) e.setAttribute(a, kept.from);
        if (kept) delete was[a];
        continue;
      }
      if (!marks.has(e)) marks.set(e, {});
      marks.get(e)[a] = { from: raw, to };
      if (now !== to) e.setAttribute(a, to);
    }
  }
  function doAll(node) {
    if (node.nodeType === 3) return doText(node);
    if (node.nodeType !== 1 && node.nodeType !== 9) return;
    if (node.nodeType === 1) doMarks(node);
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) n.nodeType === 3 ? doText(n) : doMarks(n);
  }
  function forget() {
    for (const n of texts.keys()) if (!n.isConnected) texts.delete(n);
    for (const e of marks.keys()) if (!e.isConnected) marks.delete(e);
  }
  let count = 0;
  function watch() {
    observer ||= new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doMarks(m.target);
        else for (const n of m.addedNodes) doAll(n);
      }
      if ((count += list.length) > 5000) {
        count = 0;
        forget();
      }
    });
    observer.observe(root === document ? document.body : root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  }
  // ---- The browser's translator, a few words at a time ----
  function ask(text) {
    if (text.length > 1200) return;
    queue.add(text);
    if (!working) work();
  }
  async function work() {
    working = true;
    const mine = turn;
    await new Promise((r) => setTimeout(r, 50));
    let fresh = 0;
    while (queue.size && mine === turn) {
      // What can be seen goes first.
      const text = queue.values().next().value;
      queue.delete(text);
      let to = '';
      try {
        to = await translator.translate(text, 'en', asked());
      } catch {
        /* this one stays English */
      }
      if (mine !== turn) break;
      if (!to) {
        const s = translator.status('en', asked());
        if (s.state !== 'ready') {
          queue.clear();
          state = s.error;
          onState();
          break;
        }
        continue;
      }
      learned[text] = to;
      if (++fresh % 40 === 0 || !queue.size) {
        doAll(root === document ? document.body : root);
        keep();
        onState();
      }
    }
    working = false;
    if (queue.size && mine !== turn) work();
  }
  function keep() {
    const all = Object.entries(learned);
    if (all.length > MOST) learned = Object.fromEntries(all.slice(-MOST));
    try {
      localStorage.setItem('eidolarium.words.' + asked(), JSON.stringify(learned));
    } catch {
      /* asked again next time */
    }
  }
  return {
    get code() {
      return code;
    },
    get state() {
      return { waiting: queue.size, known: Object.keys(learned).length, error: state, unknown: unknown.size };
    },
    /** Everything on this page in another language; `more` also asks the browser's translator. */
    async set(next, more = false) {
      const mine = ++turn;
      queue.clear();
      unknown.clear();
      state = '';
      next = isLanguage(next) ? next : ENGLISH;
      // The words first, so that the page never stands half changed when they do not come.
      const list = isBuiltIn(next) ? await Promise.all(wordFiles(next).map(wordFile)) : [];
      if (mine !== turn) return;
      code = next;
      observer?.disconnect();
      if (code === ENGLISH) {
        find = () => null;
        rest = false;
      } else {
        const chain = [...new Set([code, code.split('-')[0]])];
        own = Object.assign({}, ...chain.map((c) => readBook('eidolarium.words.own.' + c)).reverse());
        rest = Boolean(more && translator && !isEnglish(code));
        learned = rest ? readBook('eidolarium.words.' + asked()) : {};
        // Looked up through the variable, since `learned` grows and is replaced.
        const fixed = createFinder(list, [own], isEnglish(code) ? (raw) => raw : null),
          late = (raw) => createWords([learned])(raw);
        find = (raw) => fixed(raw) ?? (rest ? late(raw) : null);
      }
      setLocale(tagOf(code));
      document.documentElement.lang = tagOf(code);
      doAll(document.body);
      if (code !== ENGLISH) watch();
      onState();
    },
    /** Some words in the language of the page, or null. */
    say: (text) => find(text),
    /** Lets the browser fetch the language; needs a click. */
    async fetch() {
      await translator?.get('en', [asked()]);
      state = translator?.status('en', asked()).error || '';
      for (const text of unknown) ask(text);
      onState();
    },
    /** All words of this page for a person to correct, the unknown ones empty. */
    file() {
      const words = {};
      const put = (from) => (words[from.replace(/\s+/g, ' ').trim()] ||= find(from)?.trim() || '');
      for (const t of texts.values()) put(t.from);
      for (const m of marks.values()) for (const t of Object.values(m)) put(t.from);
      for (const t of unknown) put(t);
      return JSON.stringify({ format: 'eidolarium-words', language: code, words: { ...words, ...own } }, null, 1);
    },
    /** Takes a file of words into use. Returns its language. */
    add(text) {
      const { language, words } = readWordFile(text);
      localStorage.setItem('eidolarium.words.own.' + language, JSON.stringify({ ...readBook('eidolarium.words.own.' + language), ...words }));
      return { language, count: Object.keys(words).length };
    },
    dispose: () => observer?.disconnect(),
  };
}
/** For the guest page and the remote: the language of the phone if it is there, or else the administrator's. */
export async function speakPhone() {
  const own = browserLanguage(),
    code = own || chooseLanguage('', await askSiteLanguage('/api/language'));
  if (code !== ENGLISH) await createInterfaceLanguage().set(code);
}
