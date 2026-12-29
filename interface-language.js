// Shows the studio, the remote and the guest page in another language. The English
// page stays as it is in the code; this swaps the words where they stand and keeps
// doing so when something new appears. What is not in interface-words.js can come
// from the browser's own translator or from a file somebody made.
const HERE = ['de', 'nl', 'fr', 'es', 'pt'];
export const OTHERS = ['it', 'pl', 'sv', 'da', 'no', 'fi', 'cs', 'hu', 'ro', 'el', 'tr', 'uk', 'ru', 'hi', 'id', 'vi', 'ja', 'ko', 'zh', 'zh-Hant'];
const NAMES = { de: 'Deutsch', nl: 'Nederlands', fr: 'Français', es: 'Español', pt: 'Português', it: 'Italiano', pl: 'Polski', sv: 'Svenska', da: 'Dansk', no: 'Norsk', fi: 'Suomi', cs: 'Čeština', hu: 'Magyar', ro: 'Română', el: 'Ελληνικά', tr: 'Türkçe', uk: 'Українська', ru: 'Русский', hi: 'हिन्दी', id: 'Bahasa Indonesia', vi: 'Tiếng Việt', ja: '日本語', ko: '한국어', zh: '简体中文', 'zh-Hant': '繁體中文' };
export const INTERFACE_LANGUAGES = [['en', 'English'], ...HERE.map((c) => [c, NAMES[c]]), ...OTHERS.map((c) => [c, NAMES[c] + ' (translated by the browser)'])];
export const isBuiltIn = (code) => HERE.includes(code);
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
        shape = text.replace(/\d+(?:[.,]\d+)*/g, (n) => (numbers.push(n), '#'));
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
/** The first language of a browser that the built-in words are in, or ''. */
export function browserLanguage(list = globalThis.navigator?.languages || []) {
  for (const l of list) {
    const code = String(l).toLowerCase().split('-')[0];
    if (code === 'en') return '';
    if (HERE.includes(code)) return code;
  }
  return '';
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
  if (data?.format !== 'eidolarium-words' || !NAMES[data.language] || !data.words || typeof data.words !== 'object') throw new Error('That is not a file of words.');
  const words = Object.fromEntries(Object.entries(data.words).filter(([k, v]) => k && k.length <= 2000 && typeof v === 'string' && v.trim() && v.length <= 4000).slice(0, 20000));
  return { language: data.language, words };
}

/** translator: createBrowserTranslator() for the rest, or null. */
export function createInterfaceLanguage({ root = document, translator = null, onState = () => {} } = {}) {
  const texts = new Map(), // text node -> { from, to }
    marks = new Map(); // element -> { title: { from, to }, … }
  let code = 'en',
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
  function put(raw, element) {
    const to = find(raw);
    if (to !== null) return to;
    const text = raw.replace(/\s+/g, ' ').trim();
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
        to = await translator.translate(text, 'en', code);
      } catch {
        /* this one stays English */
      }
      if (mine !== turn) break;
      if (!to) {
        const s = translator.status('en', code);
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
      localStorage.setItem('eidolarium.words.' + code, JSON.stringify(learned));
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
      code = NAMES[next] ? next : 'en';
      observer?.disconnect();
      if (code === 'en') {
        find = () => null;
        rest = false;
      } else {
        const { wordsOf } = await import('./interface-words.js');
        if (mine !== turn) return;
        own = readBook('eidolarium.words.own.' + code);
        learned = more ? readBook('eidolarium.words.' + code) : {};
        rest = Boolean(more && translator);
        // Looked up through the variable, since `learned` grows and is replaced.
        const fixed = createWords([own, wordsOf(code)]),
          late = (raw) => createWords([learned])(raw);
        find = (raw) => fixed(raw) ?? (rest ? late(raw) : null);
      }
      document.documentElement.lang = code;
      doAll(document.body);
      if (code !== 'en') watch();
      onState();
    },
    /** Lets the browser fetch the language; needs a click. */
    async fetch() {
      await translator?.get('en', [code]);
      state = translator?.status('en', code).error || '';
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
/** For the guest page and the remote: the language of the phone, if it is there. */
export function speakPhone() {
  const code = browserLanguage();
  if (code) void createInterfaceLanguage().set(code);
}
