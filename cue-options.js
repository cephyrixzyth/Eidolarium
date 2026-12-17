// Per-cue timing panel: fade time and curve, transition, advance mode,
// pre-wait and operator notes. Folded away under a gear button on each row.
import { icon } from './icons.js';
import { ADVANCE, CURVES, TRANSITIONS } from './cue-timing.js';
import { GL_TRANSITION_NAMES } from './gl-transition-names.js';
import { MAX_SENDS, parseSendText, sendText } from './show-control.js';
import { pickCueTiming } from './clipboard.js';

let ids = 0;
function field(labelText, control) {
  const label = document.createElement('label');
  label.className = 'cue-opt';
  const span = document.createElement('span');
  span.textContent = labelText;
  label.append(span, control);
  return label;
}
function select(options, value) {
  const s = document.createElement('select');
  for (const [v, l] of options) s.append(new Option(l, v));
  s.value = value;
  return s;
}

const customised = (cue) =>
  cue.fade !== undefined || cue.curve || cue.transition || cue.advance || cue.preWait || cue.notes || cue.sends || cue.keepLook || cue.jump !== undefined;

export function cueOptionsEditor(cue, index, { showFade, onChange, count = () => 0, onSendTest = null, clipboard = null, onPaste = null }) {
  const panelId = 'cue-opts-' + ++ids;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button cue-opts-toggle';
  button.innerHTML = icon('gear');
  button.title = 'Cue ' + (index + 1) + ' timing, transition and notes';
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', panelId);
  const panel = document.createElement('div');
  panel.className = 'cue-opts';
  panel.id = panelId;
  panel.hidden = true;
  button.classList.toggle('set', !!customised(cue));
  button.onclick = () => {
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
  };

  const fade = document.createElement('input');
  fade.type = 'number';
  fade.min = 0;
  fade.max = 60;
  fade.step = 0.1;
  fade.placeholder = 'Show';
  fade.title = 'Empty uses the show crossfade (' + showFade() + ' s)';
  fade.value = cue.fade ?? '';
  fade.onchange = () => {
    const n = fade.value === '' ? undefined : Number(fade.value);
    if (n === undefined) delete cue.fade;
    else if (Number.isFinite(n) && n >= 0 && n <= 60) cue.fade = Math.round(n * 100) / 100;
    else fade.value = cue.fade ?? '';
    done();
  };
  const curve = select(CURVES, cue.curve || 'linear');
  const transition = select(TRANSITIONS, cue.transition || 'fade');
  // The 478 GL Transitions join the menu when it is first opened, so long cue lists stay light.
  const glGroup = document.createElement('optgroup');
  glGroup.label = 'GL Transitions (gl-transitions.com)';
  if (cue.transition?.startsWith('gl:')) {
    glGroup.append(new Option(cue.transition.slice(3), cue.transition));
    transition.append(glGroup);
    transition.value = cue.transition;
  }
  const fillGl = () => {
    if (glGroup.childElementCount > 1) return;
    const current = transition.value;
    glGroup.replaceChildren(
      ...GL_TRANSITION_NAMES.map(([name, description, author]) => {
        const o = new Option(name.replace(/([a-z])([A-Z])/g, '$1 $2'), 'gl:' + name);
        o.title = [description, author && 'by ' + author].filter(Boolean).join(' · ');
        return o;
      }),
    );
    if (!glGroup.parentNode) transition.append(glGroup);
    transition.value = current;
  };
  transition.addEventListener('pointerdown', fillGl);
  transition.addEventListener('focus', fillGl);
  transition.addEventListener('keydown', fillGl);
  const advance = select(ADVANCE, cue.advance || 'timer');
  const pre = document.createElement('input');
  pre.type = 'number';
  pre.min = 0;
  pre.max = 600;
  pre.step = 0.1;
  pre.value = cue.preWait || 0;
  const notes = document.createElement('textarea');
  notes.rows = 2;
  notes.maxLength = 500;
  notes.placeholder = 'Operator notes shown while this cue runs';
  notes.value = cue.notes || '';
  const pick = (el, key, def) => {
    el.onchange = () => {
      if (el.value === def) delete cue[key];
      else cue[key] = el.value;
      done();
    };
  };
  pick(curve, 'curve', 'linear');
  pick(transition, 'transition', 'fade');
  pick(advance, 'advance', 'timer');
  pre.onchange = () => {
    const n = Number(pre.value);
    if (Number.isFinite(n) && n > 0 && n <= 600) cue.preWait = Math.round(n * 100) / 100;
    else {
      delete cue.preWait;
      pre.value = 0;
    }
    done();
  };
  notes.onchange = () => {
    const t = notes.value.trim();
    if (t) cue.notes = t;
    else delete cue.notes;
    done();
  };
  function done() {
    button.classList.toggle('set', !!customised(cue));
    onChange();
  }
  const n = (el, unit) => {
    const wrap = document.createElement('span');
    wrap.className = 'cue-opt-unit';
    wrap.append(el, ' ' + unit);
    return wrap;
  };
  // Show control: where the show goes after this cue, trigger-only cues, and messages to send.
  const then = document.createElement('select');
  const fillThen = () => {
    const total = count();
    then.replaceChildren(new Option('The next cue', ''));
    for (let k = 0; k < total; k++) then.append(new Option('Jump to cue ' + (k + 1), String(k)));
    then.value = cue.jump !== undefined && cue.jump < total ? String(cue.jump) : '';
  };
  fillThen();
  then.addEventListener('pointerdown', fillThen);
  then.addEventListener('focus', fillThen);
  then.onchange = () => {
    if (then.value === '') delete cue.jump;
    else cue.jump = Number(then.value);
    done();
  };
  const keep = document.createElement('input');
  keep.type = 'checkbox';
  keep.checked = !!cue.keepLook;
  keep.onchange = () => {
    if (keep.checked) cue.keepLook = true;
    else delete cue.keepLook;
    done();
  };
  const sends = document.createElement('div');
  sends.className = 'cue-sends';
  const renderSends = () => {
    const list = cue.sends || [];
    const rows = list.map((s, k) => sendRow(sendText(s), k));
    if (list.length < MAX_SENDS) rows.push(sendRow('', list.length));
    sends.replaceChildren(...rows);
  };
  function sendRow(value, k) {
    const row = document.createElement('span');
    row.className = 'cue-send';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = value;
    input.maxLength = 300;
    input.spellcheck = false;
    input.placeholder = '/osc/address 1  ·  note 1 60 127  ·  https://…';
    input.setAttribute('aria-label', 'Cue ' + (index + 1) + ' send ' + (k + 1));
    input.onchange = () => {
      const list = [...(cue.sends || [])];
      try {
        const parsed = parseSendText(input.value);
        if (parsed) list[k] = parsed;
        else list.splice(k, 1);
        input.classList.remove('invalid');
        input.title = '';
      } catch (e) {
        input.classList.add('invalid');
        input.title = e.message;
        return;
      }
      if (list.length) cue.sends = list.filter(Boolean);
      else delete cue.sends;
      renderSends();
      done();
    };
    row.append(input);
    if (value && onSendTest) {
      const test = document.createElement('button');
      test.type = 'button';
      test.className = 'text-button';
      test.textContent = 'Test';
      test.title = 'Send it now';
      test.onclick = () => onSendTest(cue.sends?.[k]);
      row.append(test);
    }
    return row;
  }
  renderSends();
  panel.append(
    field('Fade time', n(fade, 's')),
    field('Fade curve', curve),
    field('Transition', transition),
    field('Moves on', advance),
    field('Pre-wait', n(pre, 's')),
    field('Notes', notes),
    field('Then', then),
    field('Trigger only', Object.assign(document.createElement('span'), { className: 'cue-opt-unit' })),
    field('Send on take', sends),
  );
  const trig = panel.querySelectorAll('.cue-opt-unit');
  trig[trig.length - 1].append(keep, ' Keep the current look (only send)');
  // Copy this cue's timing (length, fade, curve, transition, advance, pre-wait)
  // and paste it onto this cue or every cue.
  if (clipboard && onPaste) {
    const row = document.createElement('div');
    row.className = 'cue-copy';
    const mk = (text, title) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'text-button';
      b.textContent = text;
      b.title = title;
      row.append(b);
      return b;
    };
    const copy = mk('Copy timing', 'Copy this cue\'s length, fade, curve, transition, advance and pre-wait');
    const paste = mk('Paste timing', 'Give this cue the copied timing');
    const all = mk('Paste to all cues', 'Give every cue the copied timing');
    copy.dataset.copy = 'cue-timing';
    paste.dataset.paste = 'cue-timing';
    all.dataset.pasteAll = 'cue-timing';
    const sync = () => (paste.disabled = all.disabled = !clipboard.has('cue-timing'));
    sync();
    copy.onclick = () => {
      clipboard.copy('cue-timing', pickCueTiming(cue));
      sync();
      onPaste(null, 'Copied the timing of cue ' + (index + 1) + '.');
    };
    paste.onclick = () => onPaste([index]);
    all.onclick = () => onPaste('all');
    panel.append(row);
  }
  return { button, panel };
}
