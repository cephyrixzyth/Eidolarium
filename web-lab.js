// Web pages as a layer: a site, a dashboard, a chat box or a page made for the
// show. The launcher opens the page in a browser without a window (web_page.py)
// and this module draws its newest picture.
import { buildForm, clamp, copy, element, targets, validateOptions, withMotion } from './lab-form.js';

export const PAGE_SIZES = {
  '1920x1080': 'Wide, 1920 × 1080', '1280x720': 'Wide, 1280 × 720', '3840x2160': 'Wide, 3840 × 2160', '1080x1920': 'Tall, 1080 × 1920',
  '1080x1080': 'Square, 1080 × 1080', '3840x1080': 'Extra wide, 3840 × 1080',
};
const FITS = { cover: 'Fill the layer', contain: 'Show the whole page', stretch: 'Stretch' };
const RATES = { 30: '30 pictures a second', 60: '60 pictures a second' };
export const webDefaults = {
  url: '', size: '1920x1080', zoom: 1, clear: false, css: '', rate: '30', refresh: 0, music: false,
  fit: 'cover', near: 1, panX: 0, panY: 0, scrolled: false, scroll: 0, bright: 1,
};
export const webLimits = {
  zoom: [0.25, 4, 0.05], refresh: [0, 1440, 1], near: [1, 8, 0.01], panX: [-1, 1, 0.01], panY: [-1, 1, 0.01], scroll: [0, 1, 0.001], bright: [0, 2, 0.01],
};
const motion = targets({ near: 'Close-up', panX: 'Close-up across', panY: 'Close-up up and down', scroll: 'Scrolled down', bright: 'Brightness' }, webLimits, webDefaults);

/** What was typed as a full address, or '' for nothing. Throws for anything that is not a web address. */
export function webAddress(text) {
  const typed = text.trim();
  if (!typed) return '';
  // "localhost:3000" and plain names on the network rarely have https.
  const near = /^(localhost|\d+\.\d+\.\d+\.\d+|[\w-]+\.local|\[[0-9a-f:]+\]|[\w-]+(?=:\d))(:|\/|$)/i.test(typed);
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : (near ? 'http://' : 'https://') + typed);
  } catch {
    throw new Error('That is not a web address.');
  }
  if (!/^https?:$/.test(url.protocol) || !url.hostname) throw new Error('Use an address that starts with http:// or https://.');
  if (url.href.length > 4000) throw new Error('That address is too long.');
  return url.href;
}
export function validateWeb(value) {
  const s = validateOptions(value, webDefaults, webLimits, { size: Object.keys(PAGE_SIZES), fit: Object.keys(FITS), rate: Object.keys(RATES) }, ['clear', 'music', 'scrolled']);
  for (const [key, most] of [['url', 4000], ['css', 20000]])
    if (typeof (s[key] = value[key] ?? webDefaults[key]) !== 'string' || s[key].length > most) throw new Error('Use shorter text for the page.');
  s.url = webAddress(s.url);
  return s;
}
/** The part of the settings that makes a page its own; layers that agree on it share one. */
export function pageOf(s) {
  const [width, height] = s.size.split('x').map(Number);
  return { url: s.url, width, height, zoom: s.zoom, clear: s.clear, css: s.css, fps: Number(s.rate), refresh: s.refresh };
}
/** Which part [x, y, w, h] of a picture goes where [x, y, w, h] on the layer. */
export function placePage(pw, ph, w, h, { fit, near, panX, panY }) {
  let sw = pw, sh = ph, to = [0, 0, w, h];
  if (fit === 'cover') {
    const k = Math.min(pw / w, ph / h);
    [sw, sh] = [w * k, h * k];
  } else if (fit === 'contain') {
    const k = Math.min(w / pw, h / ph);
    to = [(w - pw * k) / 2, (h - ph * k) / 2, pw * k, ph * k];
  }
  sw /= near;
  sh /= near;
  return [[((pw - sw) * (1 + panX)) / 2, ((ph - sh) * (1 - panY)) / 2, sw, sh], to];
}

// ---- Pictures from the launcher ----

const HEADERS = { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' };
const feeds = new Map(); // page as text -> feed
/** The live picture of a page, shared by everything that shows it. Call release() when done. */
export function openPage(page, fetcher = fetch) {
  const key = JSON.stringify(page);
  let feed = feeds.get(key);
  if (!feed) {
    feed = { users: 0, picture: null, error: '', changed: new Set(), acts: [], sending: false };
    feeds.set(key, feed);
    run(feed, page, fetcher);
  }
  feed.users++;
  let open = true;
  return {
    feed,
    act(event) {
      // Of these only the newest counts, so a slow launcher does not fall behind.
      const last = feed.acts.at(-1);
      if (['move', 'music', 'scroll'].includes(event.type) && last?.type === event.type) feed.acts.pop();
      feed.acts.push(event);
      if (!feed.sending) sendActs(feed, page, fetcher);
    },
    release() {
      if (!open) return;
      open = false;
      if (--feed.users) return;
      feeds.delete(key);
      feed.picture?.close();
      feed.picture = null;
    },
  };
}
// One at a time: sent together, the end of a click or the second letter can arrive first.
async function sendActs(feed, page, fetcher) {
  feed.sending = true;
  while (feed.acts.length) {
    const event = feed.acts.shift();
    await fetcher('/api/web-page/act', { method: 'POST', headers: HEADERS, body: JSON.stringify({ page, event }) }).catch(() => {});
  }
  feed.sending = false;
}
async function run(feed, page, fetcher) {
  let after = 0;
  const say = (error) => {
    if (error === feed.error) return;
    feed.error = error;
    for (const f of feed.changed) f();
  };
  // Started after openPage() has counted its first user.
  await null;
  while (feed.users) {
    let pause = 0;
    const began = performance.now();
    try {
      const res = await fetcher('/api/web-page/frame', { method: 'POST', headers: HEADERS, body: JSON.stringify({ page, after }), cache: 'no-store' });
      if ((res.headers.get('content-type') || '').startsWith('image/')) {
        const picture = await createImageBitmap(await res.blob());
        if (!feed.users) return picture.close();
        after = Number(res.headers.get('X-Frame-Seq'));
        feed.picture?.close();
        feed.picture = picture;
        feed.error = '';
        for (const f of feed.changed) f();
        // The launcher keeps the newest picture, so waiting here never misses the last change.
        const spare = 1000 / page.fps - (performance.now() - began) - 2;
        if (spare > 1) await new Promise((r) => setTimeout(r, spare));
        continue;
      }
      const answer = await res.json().catch(() => null);
      say(answer ? answer.error || '' : 'Web pages need the launcher on this computer.');
      if (!res.ok || !answer || answer.error) pause = 1000;
    } catch {
      say('The launcher does not answer.');
      pause = 1000;
    }
    if (pause) await new Promise((r) => setTimeout(r, pause));
  }
}

function player(canvas, initial) {
  const out = canvas.getContext('2d');
  let s = initial,
    key = '',
    view = null,
    scrolled = null,
    told = 0,
    beat = -1;
  function attach() {
    const page = pageOf(s),
      next = s.url ? JSON.stringify(page) : '';
    if (next === key) return;
    view?.release();
    key = next;
    view = next ? openPage(page) : null;
    scrolled = null;
  }
  attach();
  return {
    setSettings(next) {
      s = next;
      attach();
    },
    render(t, controls, audio, animated = {}) {
      out.clearRect(0, 0, canvas.width, canvas.height);
      const picture = view?.feed.picture;
      if (!picture) return;
      const v = withMotion(s, motion, animated),
        now = performance.now();
      if (now - told > 40) {
        if (s.scrolled && scrolled !== v.scroll) {
          scrolled = v.scroll;
          told = now;
          view.act({ type: 'scroll', y: v.scroll });
        }
        const count = Math.floor(audio?.beat || 0);
        if (s.music && (count !== beat || now - told > 80)) {
          beat = count;
          told = now;
          view.act({ type: 'music', sound: { level: audio?.level || 0, bass: audio?.bass || 0, mid: audio?.mid || 0, treble: audio?.treble || 0, hit: audio?.hit || 0, beat: audio?.beat || 0 } });
        }
      }
      const [from, to] = placePage(picture.width, picture.height, canvas.width, canvas.height, v);
      const bright = v.bright * (controls.intensity / 0.65),
        filters = [Math.abs(bright - 1) > 0.001 && 'brightness(' + bright + ')', controls.hue && 'hue-rotate(' + controls.hue * 360 + 'deg)'].filter(Boolean);
      if (filters.length) out.filter = filters.join(' ');
      out.drawImage(picture, ...from, ...to);
      out.filter = 'none';
    },
    dispose() {
      view?.release();
      view = null;
    },
  };
}

// ---- Editor ----

const PASSED_KEYS = ['Enter', 'Backspace', 'Delete', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];
// The page itself, to click, scroll and type in: for a sign-in, a cookie notice or a menu.
function livePage(form, box) {
  const pad = element('canvas'),
    say = element('small'),
    ctx = pad.getContext('2d');
  pad.className = 'web-page-pad';
  pad.tabIndex = 0;
  pad.setAttribute('role', 'application');
  pad.setAttribute('aria-label', 'The page: click, scroll and type here to use it. Tab leaves it.');
  const buttons = element('div'),
    reload = element('button', 'Load again'),
    back = element('button', 'Back');
  buttons.className = 'rf-actions';
  for (const b of [reload, back]) (b.type = 'button'), (b.className = 'secondary');
  buttons.append(reload, back);
  say.setAttribute('role', 'status');
  box.append(pad, say, buttons);
  let key = '',
    view = null;
  const draw = () => {
    const p = view?.feed.picture;
    if (p) {
      const w = 640, h = Math.round((640 * p.height) / p.width);
      if (pad.width !== w || pad.height !== h) Object.assign(pad, { width: w, height: h });
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(p, 0, 0, w, h);
    }
    say.textContent = view ? view.feed.error || (p ? 'Click, scroll and type in the picture to use the page.' : 'Opening the page…') : 'Type an address to begin.';
  };
  const close = () => {
    view?.feed.changed.delete(draw);
    view?.release();
    view = null;
  };
  form.bindings.push((s) => {
    const page = pageOf(s),
      next = s.url ? JSON.stringify(page) : '';
    if (next === key) return;
    close();
    key = next;
    pad.hidden = buttons.hidden = !next;
    if (next) {
      view = openPage(page);
      view.feed.changed.add(draw);
    }
    draw();
  });
  form.cleanups.push(close);
  const at = (e) => {
    const b = pad.getBoundingClientRect();
    return { x: clamp((e.clientX - b.left) / b.width, 0, 1), y: clamp((e.clientY - b.top) / b.height, 0, 1) };
  };
  const button = (e) => ['left', 'middle', 'right'][e.button] || 'left';
  let moved = 0;
  pad.onpointerdown = (e) => {
    pad.setPointerCapture(e.pointerId);
    view?.act({ type: 'down', button: button(e), clicks: Math.max(1, e.detail), ...at(e) });
  };
  pad.onpointerup = (e) => view?.act({ type: 'up', button: button(e), clicks: Math.max(1, e.detail), ...at(e) });
  pad.onpointermove = (e) => {
    if (performance.now() - moved < 40) return;
    moved = performance.now();
    view?.act({ type: 'move', button: e.buttons & 1 ? 'left' : 'none', ...at(e) });
  };
  pad.oncontextmenu = (e) => e.preventDefault();
  // Only once it was clicked, so the editor itself still scrolls past it.
  pad.addEventListener('wheel', (e) => {
    if (document.activeElement !== pad) return;
    e.preventDefault();
    view?.act({ type: 'wheel', dx: e.deltaX, dy: e.deltaY, ...at(e) });
  }, { passive: false });
  pad.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const event = PASSED_KEYS.includes(e.key) ? { type: 'key', key: e.key } : e.key.length === 1 ? { type: 'text', text: e.key } : null;
    if (!event) return;
    e.preventDefault();
    e.stopPropagation(); // or it would also be a shortcut of the studio
    view?.act(event);
  };
  pad.onpaste = (e) => {
    const text = e.clipboardData?.getData('text');
    if (text) view?.act({ type: 'text', text });
  };
  reload.onclick = () => view?.act({ type: 'reload' });
  back.onclick = () => view?.act({ type: 'back' });
}
function editor(host, initial, onEdit) {
  const form = buildForm(host, initial, validateWeb, onEdit);
  const text = (box, key, name, tag, extra) => {
    const input = Object.assign(element(tag), extra);
    input.dataset.param = key;
    form.row(box, name, input);
    input.onchange = () => form.change({ [key]: input.value });
    form.bindings.push((s) => {
      if (document.activeElement !== input || s[key] === '') input.value = s[key];
    });
    return input;
  };
  const range = (box, list) => list.forEach(([key, name, unit]) => form.range(box, key, name, webLimits[key], unit));
  const what = form.group('Page');
  const url = text(what, 'url', 'Address', 'input', { type: 'text', inputMode: 'url', placeholder: 'https://', maxLength: 4000, spellcheck: false, autocomplete: 'off' });
  url.addEventListener('keydown', (e) => e.key === 'Enter' && url.blur());
  livePage(form, what);
  form.select(what, 'size', 'Page size', PAGE_SIZES);
  range(what, [['zoom', 'Zoom', '×']]);
  const look = form.group('Look');
  form.check(look, 'clear', 'See-through where the page has no background');
  form.select(look, 'fit', 'In the layer', FITS);
  range(look, [['near', 'Close-up', '×'], ['panX', 'Close-up across'], ['panY', 'Close-up up and down'], ['bright', 'Brightness']]);
  const move = form.group('Movement');
  form.check(move, 'scrolled', 'Scroll the page from here');
  range(move, [['scroll', 'Scrolled down']]);
  form.check(move, 'music', 'Tell the page about the music');
  const more = form.group('More');
  form.select(more, 'rate', 'Smoothness', RATES);
  range(more, [['refresh', 'Load again every', ' min']]);
  text(more, 'css', 'Extra page style (CSS)', 'textarea', { rows: 3, maxLength: 20000, spellcheck: false, placeholder: '.header { display: none }' });
  form.sync();
  return () => form.dispose();
}
export const webLab = { id: 'web', title: 'Web page', defaults: () => copy(webDefaults), validate: validateWeb, motionTargets: motion, mountEditor: editor, createPlayer: player };
