// The Nested timelines part of the Cue list page: put cues into one, open one to
// edit it like a cue list of its own, and see where each is used.
import { lengthOf, usesOf } from './nested-timelines.js';

const el = (tag, props = {}, ...children) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children.filter(Boolean));
  return n;
};
const button = (text, title, run, className = 'secondary') => {
  const b = el('button', { type: 'button', className, textContent: text, title });
  b.onclick = run;
  return b;
};
export const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

/**
 * host: where the panel goes; bar: the line above the cue list while one is open.
 * studio: { cues, root, timelines, open: id or null, locked,
 *   nest(from, to, name), montage(files, name), openTimeline(id), close(), rename(id, name), add(id), copy(id), remove(id) }
 */
export function mountNested(host, bar, studio) {
  const box = el('details', { id: 'nested-timelines', className: 'cue-nested flow-section' }, el('summary', { textContent: 'Nested timelines' }));
  const num = (label, id) => {
    const input = el('input', { id, type: 'number', min: 1, step: 1, value: 1 });
    return [el('label', {}, label + ' ', input), input];
  };
  const [fromLabel, from] = num('From cue', 'nest-from');
  const [toLabel, to] = num('to cue', 'nest-to');
  const name = el('input', { id: 'nest-name', type: 'text', maxLength: 72, placeholder: 'Chorus, intro…' });
  const make = button('Put them in a timeline', 'These cues become one cue that plays them inside. Undo brings them back.', () => {
    studio.nest(from.valueAsNumber - 1, to.valueAsNumber - 1, name.value.trim());
    name.value = '';
  });
  make.id = 'nest-make';
  const videos = el('input', { id: 'montage-files', type: 'file', accept: 'video/*', multiple: true, hidden: true });
  const montage = button('Make a montage from videos…', 'One piece per video, one after the other, on a timeline you can then cut and rearrange', () => videos.click());
  montage.id = 'montage-make';
  videos.onchange = async () => {
    const files = [...videos.files];
    videos.value = '';
    if (!files.length) return;
    montage.disabled = true;
    await studio.montage(files, name.value.trim());
    name.value = '';
    render();
  };
  const list = el('ul', { id: 'nested-list', className: 'nested-list' });
  const empty = el('p', { className: 'cue-note', textContent: 'A nested timeline is a set of cues that plays inside one cue. Use it for a part that comes back, such as a chorus, or to keep a long show easy to read.' });
  box.append(empty, el('div', { className: 'cue-settings' }, fromLabel, toLabel, el('label', {}, 'Name ', name), make, montage, videos), list);
  host.append(box);

  function render() {
    const cues = studio.cues(),
      timelines = studio.timelines(),
      open = studio.open(),
      locked = studio.locked();
    for (const input of [from, to]) {
      input.max = Math.max(1, cues.length);
      if (input.valueAsNumber > cues.length) input.value = Math.max(1, cues.length);
    }
    make.disabled = locked || !cues.length;
    montage.disabled = locked;
    empty.hidden = timelines.length > 0;
    list.replaceChildren(
      ...timelines.map((t) => {
        const uses = usesOf(t.id, studio.root(), timelines);
        const title = el('input', { type: 'text', maxLength: 72, value: t.name, disabled: locked });
        title.setAttribute('aria-label', 'Name of the timeline ' + t.name);
        title.onchange = () => studio.rename(t.id, title.value.trim() || t.name);
        const about = t.cues.length + (t.cues.length === 1 ? ' cue' : ' cues') + ' · ' + clock(lengthOf(t)) + ' · ' + (uses ? 'played by ' + uses + (uses === 1 ? ' cue' : ' cues') : 'not played yet');
        const act = (text, tip, run, off = false) => {
          const b = button(text, tip, run);
          b.setAttribute('aria-label', text + ' ' + t.name);
          b.disabled = off;
          return b;
        };
        const row = el(
          'li',
          {},
          title,
          el('small', { textContent: about }),
          act(t.id === open ? 'Close' : 'Open', 'Edit it like a cue list of its own', () => (t.id === open ? studio.close() : studio.openTimeline(t.id))),
          act('Add to the list', 'Adds a cue that plays this timeline', () => studio.add(t.id), locked || t.id === open),
          act('Copy', 'Makes a second timeline to change on its own', () => studio.copy(t.id), locked),
          act('Delete', uses ? 'Remove the cues that play it first' : 'Undo brings it back', () => studio.remove(t.id), locked || uses > 0 || t.id === open),
        );
        row.dataset.timeline = t.id;
        return row;
      }),
    );
    const now = timelines.find((t) => t.id === open);
    bar.hidden = !now;
    if (now)
      bar.replaceChildren(
        button('Back to the cue list', 'Close this timeline', () => studio.close()),
        el('strong', { textContent: now.name }),
        el('span', { textContent: 'You are in a nested timeline. Run sequence plays it on its own here.' }),
      );
  }
  return {
    render,
    /** Opens the panel with these cues filled in. */
    choose(a, b) {
      box.open = true;
      from.value = a + 1;
      to.value = b + 1;
      name.focus();
    },
  };
}
