// Aids around the shader text: errors you can click, values changed in place,
// word completion, helper functions, code that types itself for a live-coding
// set, and the colour under the pointer in the preview.
import { SNIPPETS, helperPlace, snippetText } from './shader-snippets.js';
import { codeView } from './code-view.js';
import { codeShare, takeText } from './code-share.js';
import { signedInName } from './account-client.js';
import { SPEED, createTypingRecorder, typingLength } from './typing-replay.js';
import { CHAIN_WORDS, isChain } from './chain-code.js';

const WORDS = (
  'float int bool vec2 vec3 vec4 mat2 mat3 mat4 const return for if else while break continue void struct ' +
  'abs acos all any asin atan ceil clamp cos cross degrees distance dot exp exp2 floor fract inversesqrt length log log2 max min mix mod normalize not pow radians reflect refract round sign sin smoothstep sqrt step tan tanh texelFetch texture textureSize dFdx dFdy fwidth ' +
  'TIME TIMEDELTA RENDERSIZE FRAMEINDEX PASSINDEX DATE isf_FragNormCoord gl_FragColor IMG_PIXEL IMG_NORM_PIXEL IMG_THIS_NORM_PIXEL IMG_SIZE ' +
  'eidolariumAudio eidolariumBeat eidolariumControls eidolariumSpectrum eidolariumSpectrumHistory'
).split(' ');
export const TYPE_DELAY = 350;
const TYPE_MS = 28; // Between two letters of code that types itself.

/** [{ line, text }] from a WebGL compiler log; line is 0 when it names none. */
export function problems(log) {
  const text = String(log || '').replace(/\0/g, '').trim();
  if (!text) return [];
  const found = [...text.matchAll(/^(?:ERROR|WARNING):\s*\d+:(\d+):\s*(.+)$/gm)].filter((m) => !m[0].startsWith('WARNING')).map((m) => ({ line: Number(m[1]), text: m[2] }));
  return found.length ? found.slice(0, 8) : [{ line: 0, text }];
}
/** Start and end of a line (from 1) in the text. */
export function lineRange(source, line) {
  const lines = source.split('\n');
  const n = Math.min(Math.max(1, line), lines.length);
  const start = lines.slice(0, n - 1).reduce((sum, l) => sum + l.length + 1, 0);
  return [start, start + lines[n - 1].length];
}
const NUMBER = /(?<![\w.])(?:\d+\.\d*|\.\d+|\d+)(?:e[+-]?\d+)?(?![\w.])/gi;
/** The number at the caret: { start, end, text, value, step } or null. */
export function numberAt(source, at) {
  const from = source.lastIndexOf('\n', at - 1) + 1,
    to = source.indexOf('\n', at) < 0 ? source.length : source.indexOf('\n', at);
  for (const m of source.slice(from, to).matchAll(NUMBER)) {
    const start = from + m.index,
      end = start + m[0].length;
    if (at < start || at > end) continue;
    const decimals = /^\d*\.(\d*)$/.exec(m[0])?.[1].length ?? 0;
    return { start, end, text: m[0], value: Number(m[0]), step: 10 ** -decimals, decimals, whole: !/[.e]/i.test(m[0]) };
  }
  return null;
}
/** The number moved by `steps` of its last digit, still written as a float or a whole number. */
export function nudged(n, steps) {
  const v = Math.max(0, n.value + steps * n.step);
  return n.whole ? String(Math.round(v)) : /e/i.test(n.text) ? n.text : v.toFixed(Math.max(1, n.decimals));
}
/** A vec3 or vec4 of plain numbers from 0 to 1 around the caret, as a colour. */
export function colorAt(source, at) {
  const from = source.lastIndexOf('\n', at - 1) + 1,
    to = source.indexOf('\n', at) < 0 ? source.length : source.indexOf('\n', at);
  const n = '\\s*(\\d*\\.?\\d+|\\d+\\.)\\s*';
  for (const m of source.slice(from, to).matchAll(new RegExp('\\bvec[34]\\(' + n + ',' + n + ',' + n + '(?=[,)])', 'g'))) {
    const start = from + m.index,
      end = start + m[0].length,
      rgb = [m[1], m[2], m[3]].map(Number);
    if (at < start || at > end + 1 || rgb.some((v) => v > 1)) continue;
    return { start: start + 5, end, hex: '#' + rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('') };
  }
  return null;
}
export const hexToGlsl = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(', ');
/** Words that finish the one being typed: { start, list }. */
export function completions(source, at, limit = 8) {
  const word = /[A-Za-z_]\w*$/.exec(source.slice(0, at))?.[0] || '';
  const start = at - word.length;
  if (word.length < 2 || /[\w]/.test(source[at] || '') || source[start - 1] === '.') return { start: at, list: [] };
  const own = new Set(source.slice(0, start).concat(' ', source.slice(at)).match(/[A-Za-z_]\w{2,}/g) || []);
  const low = word.toLowerCase();
  const list = [...new Set([...own, ...(isChain(source) ? CHAIN_WORDS : WORDS)])].filter((w) => w !== word && w.toLowerCase().startsWith(low));
  return { start, list: list.sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, limit) };
}

// typing, setTyping: the recorded typing kept with the layer (typing-replay.js).
export function mountShaderEditor(area, { apply, canvas, typing: recorded, setTyping }) {
  const doc = area.ownerDocument;
  const node = (tag, props = {}, ...kids) => {
    const el = Object.assign(doc.createElement(tag), props);
    el.append(...kids);
    return el;
  };
  const button = (text, title) => node('button', { type: 'button', className: 'secondary', textContent: text, title: title || '' });
  const live = node('input', { type: 'checkbox' }),
    auto = node('input', { type: 'checkbox' }),
    choice = node('select'),
    insert = button('Insert'),
    number = node('input', { type: 'number', step: 'any' }),
    slider = node('input', { type: 'range' }),
    color = node('input', { type: 'color' }),
    words = node('span', { className: 'sh-words' }),
    list = node('div', { className: 'sh-problems' }),
    pixel = node('output', { className: 'sh-pixel' });
  live.dataset.s = 'live';
  auto.dataset.s = 'types';
  choice.dataset.s = 'snippet';
  insert.dataset.s = 'insert';
  choice.append(...SNIPPETS.map((s) => new Option(s.name, s.id)));
  list.setAttribute('role', 'alert');
  slider.setAttribute('aria-label', 'Value at the caret, slider');
  const numberLabel = node('label', { title: 'Alt+Up and Alt+Down also change it' }, 'Value at the caret', number),
    colorLabel = node('label', {}, 'Colour at the caret', color);
  const row = node('div', { className: 'sh-tools' }, node('label', {}, live, ' Apply while typing'), node('label', {}, 'Helper ', choice), insert, node('label', { title: 'Types it out letter by letter, for code shown to the audience' }, auto, ' Type it out'));
  const values = node('div', { className: 'sh-tools sh-values' }, numberLabel, slider, colorLabel, words, pixel);
  (area.closest('label') || area).before(row);
  (area.closest('label') || area).after(values, list);

  // While a show is edited together (live-ui.js) this text can be one that others type in too.
  const together = node('select', { title: 'Everybody who picks the same text types in it at the same time' }),
    togetherLabel = node('label', { hidden: true }, 'Write together ', together);
  together.dataset.s = 'together';
  row.append(togetherLabel);

  // Recording the typing, to play it back with the scene.
  const record = button('Record typing', 'Keeps every change with its timing, to play back with the scene'),
    replay = node('input', { type: 'checkbox' }),
    loops = node('input', { type: 'checkbox' }),
    brisk = node('input', { type: 'checkbox' }),
    speed = node('input', { type: 'number', min: SPEED[0], max: SPEED[1], step: 0.25 }),
    forget = button('Remove recording'),
    length = node('output'),
    replayTools = node('span', { className: 'sh-tools' }, node('label', {}, replay, ' Replay with the scene'), node('label', {}, loops, ' Repeat'), node('label', { title: 'No pause lasts longer than a second and a half' }, brisk, ' Shorten pauses'), node('label', {}, 'Speed ', speed), forget);
  for (const [name, el] of Object.entries({ record, replay, 'replay-loop': loops, 'replay-brisk': brisk, 'replay-speed': speed, forget, 'replay-length': length })) el.dataset.s = name;
  length.setAttribute('role', 'status');
  const typingRow = node('div', { className: 'sh-tools' }, record, replayTools, length);
  if (setTyping) row.after(typingRow);
  let recorder = null;
  function showTyping(note = '') {
    const kept = recorded?.();
    record.textContent = recorder ? 'Stop recording' : 'Record typing';
    record.setAttribute('aria-pressed', String(!!recorder));
    replayTools.hidden = !kept || !!recorder;
    if (kept) {
      replay.checked = kept.play;
      loops.checked = kept.loop;
      brisk.checked = kept.brisk;
      speed.value = kept.speed;
    }
    length.textContent = note || (recorder ? 'Recording. Type, and apply as you go.' : kept ? 'Lasts ' + typingLength(kept).toFixed(1) + ' s on the scene’s clock.' : '');
  }
  function stopRecording() {
    const made = recorder.finish();
    recorder = null;
    if (!made.steps.length) return showTyping('Nothing was typed.');
    setTyping({ ...made, play: true });
    showTyping();
  }
  record.addEventListener('click', () => {
    if (recorder) return stopRecording();
    if (recorded()?.play) setTyping({ ...recorded(), play: false });
    recorder = createTypingRecorder(area.value, () => performance.now());
    showTyping();
    area.focus();
  });
  for (const el of [replay, loops, brisk, speed])
    el.addEventListener('change', () => {
      const pace = Math.min(SPEED[1], Math.max(SPEED[0], Number(speed.value) || 1));
      setTyping({ ...recorded(), play: replay.checked, loop: loops.checked, brisk: brisk.checked, speed: pace });
      showTyping();
    });
  forget.addEventListener('click', () => {
    setTyping(null);
    showTyping();
  });
  // Called after a text was applied. An edit by hand is there to be seen, so it
  // turns a running replay off.
  function applied() {
    if (recorder) {
      recorder.note(area.value, area.selectionStart);
      recorder.applied();
      if (recorder.full) stopRecording();
    } else if (recorded?.()?.play) {
      setTyping({ ...recorded(), play: false });
      showTyping('Replay is off, so you can see your edit.');
    }
  }
  let text = '', // the name of the shared text, or '' for this studio's own
    agreed = '';
  function fillTogether() {
    if (text && codeShare.text(text) === undefined) text = '';
    togetherLabel.hidden = !codeShare.active;
    const names = codeShare.names();
    together.replaceChildren(new Option('Off', ''), ...names.map((n) => new Option(n + '’s text', 'on:' + n)), ...(codeShare.edit ? [new Option('Share this text', 'new')] : []));
    together.value = text ? 'on:' + text : '';
  }
  function hearOthers() {
    fillTogether();
    if (!text) return;
    const was = area.value;
    agreed = takeText(area, agreed, codeShare.text(text));
    if (area.value !== was) soon();
  }
  function tellOthers() {
    if (!text || area.value === agreed) return;
    agreed = area.value;
    codeShare.write(text, agreed);
  }
  together.addEventListener('change', () => {
    const pick = together.value;
    if (pick === 'new') {
      text = codeShare.freeName(signedInName() || 'Shared');
      agreed = area.value;
      codeShare.write(text, agreed);
    } else if (pick) {
      text = pick.slice(3);
      agreed = codeShare.text(text) ?? '';
      if (area.value !== agreed) replace(0, area.value.length, agreed);
      applyNow();
    } else text = '';
    fillTogether();
  });
  const unshare = codeShare.subscribe(hearOthers);

  let timer = 0,
    typing = 0,
    released = false;
  const show = () => {
    codeView.text = area.value;
    codeView.caret = area.selectionStart;
    codeView.at = performance.now();
    codeView.owner = area;
    recorder?.note(area.value, area.selectionStart);
  };
  // Through the browser's own editing, so Ctrl+Z in the text still works.
  function replace(start, end, text, { select = false } = {}) {
    const focused = doc.activeElement;
    area.focus({ preventScroll: true });
    area.setSelectionRange(start, end);
    if (!doc.execCommand?.('insertText', false, text)) area.setRangeText(text, start, end, 'end');
    if (select) area.setSelectionRange(start, start + text.length);
    if (focused && focused !== area && focused !== doc.body) focused.focus({ preventScroll: true });
  }
  const applyNow = () => {
    clearTimeout(timer);
    tellOthers();
    apply(area.value);
  };
  const soon = () => {
    tellOthers();
    show();
    if (!live.checked) return;
    clearTimeout(timer);
    timer = setTimeout(applyNow, TYPE_DELAY);
  };
  function look() {
    if (released) return;
    show();
    const n = numberAt(area.value, area.selectionStart),
      c = colorAt(area.value, area.selectionStart);
    numberLabel.hidden = slider.hidden = !n;
    colorLabel.hidden = !c;
    if (n && doc.activeElement !== number && doc.activeElement !== slider) {
      number.value = n.value;
      slider.min = 0;
      slider.max = n.value ? Number((n.value * 2).toPrecision(6)) : 1;
      slider.step = n.whole ? 1 : Math.min(n.step, Number(slider.max) / 100);
      slider.value = n.value;
    }
    if (c && doc.activeElement !== color) color.value = c.hex;
    const { list: found } = doc.activeElement === area && area.selectionStart === area.selectionEnd ? completions(area.value, area.selectionStart) : { list: [] };
    words.replaceChildren(
      ...found.map((w) => {
        const b = button(w, 'Ctrl+Space takes the first');
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', () => complete(w));
        return b;
      }),
    );
  }
  function complete(word) {
    const at = area.selectionStart;
    replace(completions(area.value, at).start, at, word);
    look();
  }
  function setNumber(value) {
    const n = numberAt(area.value, area.selectionStart);
    if (!n || !Number.isFinite(value)) return;
    const decimals = Math.min(6, Math.max(n.decimals, String(value).split('.')[1]?.length || 0, 1));
    replace(n.start, n.end, n.whole ? String(Math.max(0, Math.round(value))) : Math.max(0, value).toFixed(decimals));
    area.setSelectionRange(n.start, n.start);
    applyNow();
  }
  area.addEventListener('input', () => {
    soon();
    look();
  });
  for (const type of ['keyup', 'click', 'focus']) area.addEventListener(type, look);
  area.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const n = numberAt(area.value, area.selectionStart);
      if (!n) return;
      e.preventDefault();
      replace(n.start, n.end, nudged(n, (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)));
      area.setSelectionRange(n.start, n.start);
      applyNow();
    } else if (e.ctrlKey && e.code === 'Space') {
      const { list: found } = completions(area.value, area.selectionStart);
      if (found.length) e.preventDefault(), complete(found[0]);
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      applyNow();
    }
  });
  number.addEventListener('change', () => setNumber(Number(number.value)));
  slider.addEventListener('input', () => {
    number.value = slider.value;
    setNumber(Number(slider.value));
  });
  color.addEventListener('input', () => {
    const c = colorAt(area.value, area.selectionStart);
    if (!c) return;
    replace(c.start, c.end, hexToGlsl(color.value));
    area.setSelectionRange(c.start, c.start);
    applyNow();
  });
  const stopTyping = () => {
    clearInterval(typing);
    typing = 0;
    insert.textContent = 'Insert';
  };
  insert.addEventListener('click', () => {
    if (typing) return stopTyping();
    if (isChain(area.value)) return problem('The helpers are for shader source, not for chained code.');
    const code = snippetText(choice.value, area.value);
    if (!code) return problem(SNIPPETS.find((s) => s.id === choice.value).name + ' is already in this shader.');
    const at = helperPlace(area.value);
    const text = code + '\n';
    if (!auto.checked) {
      replace(at, at, text, { select: true });
      applyNow();
      return;
    }
    // A few letters at a time; each step is short enough to follow on a screen.
    let n = 0,
      steps = 0;
    const began = performance.now();
    insert.textContent = 'Stop';
    typing = setInterval(() => {
      // Kept to the clock: where drawing holds the page up, several letters come at once.
      const from = n;
      do {
        n += text[n] === ' ' ? /^ +/.exec(text.slice(n))[0].length : 1;
        steps++;
      } while (n < text.length && steps < (performance.now() - began) / TYPE_MS);
      replace(at + from, at + from, text.slice(from, n));
      area.setSelectionRange(at + n, at + n);
      show();
      if (n >= text.length) {
        stopTyping();
        applyNow();
      }
    }, TYPE_MS);
  });
  function problem(message) {
    if (released) return;
    list.replaceChildren(
      ...problems(message).map(({ line, text }) => {
        if (!line) return node('p', { textContent: text });
        const b = button('Line ' + line + ': ' + text, 'Go to this line');
        b.addEventListener('click', () => {
          area.focus();
          area.setSelectionRange(...lineRange(area.value, line));
          area.scrollTop = Math.max(0, (line - 4) * (area.scrollHeight / Math.max(1, area.value.split('\n').length)));
        });
        return b;
      }),
    );
  }
  const onMove = (e) => {
    const box = canvas.getBoundingClientRect(),
      x = Math.floor(((e.clientX - box.left) / box.width) * canvas.width),
      y = Math.floor(((e.clientY - box.top) / box.height) * canvas.height);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
    // A one-pixel copy: reading the preview itself back would slow it down.
    const one = (onMove.canvas ??= Object.assign(doc.createElement('canvas'), { width: 1, height: 1 }));
    const ctx = one.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(canvas, x, y, 1, 1, 0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    const f = (v) => (v / 255).toFixed(3);
    pixel.textContent = 'Pixel ' + x + ', ' + (canvas.height - 1 - y) + ': ' + [r, g, b].map(f).join(' ');
  };
  const onLeave = () => (pixel.textContent = '');
  canvas?.addEventListener('pointermove', onMove);
  canvas?.addEventListener('pointerleave', onLeave);
  look();
  fillTogether();
  showTyping();
  return {
    problem,
    applied,
    release() {
      if (recorder) stopRecording();
      released = true;
      unshare();
      clearTimeout(timer);
      stopTyping();
      canvas?.removeEventListener('pointermove', onMove);
      canvas?.removeEventListener('pointerleave', onLeave);
    },
  };
}
