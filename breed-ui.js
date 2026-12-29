// The window "Breed looks": nine children of a look, pick one and get nine of its
// own, or choose a partner and mix two (breed.js).
import { ENGINES, createArtworkPlayer, prepareArtwork } from './artwork.js';
import { PARTS, childOf, crossOf } from './breed.js';
import { DEFAULTS } from './project.js';

const W = 288,
  H = 162,
  CHILDREN = 9,
  WARM = 75; // frames a child has run before its picture is taken: simulations need time
const el = (tag, props = {}, ...children) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children.filter(Boolean));
  return n;
};
const button = (text, run, props = {}) => el('button', { type: 'button', className: 'secondary', textContent: text, onclick: run, ...props });
const pause = () => new Promise((r) => setTimeout(r, 0));
// Music that isn't there: a beat twice a second, so what listens can show it.
const pretend = (t) => {
  const beat = Math.exp(-((t * 2) % 1) * 5);
  return { bass: 0.2 + 0.5 * beat, mid: 0.35, treble: 0.25, level: 0.3 + 0.2 * beat, hit: beat > 0.8 ? 1 : 0 };
};

/**
 * look: { name, model }. studio: {
 *   keep(name, model, live) → Promise   puts a child among the scenes, on screen too when live
 *   edit(name, model)            opens it in the Workshop
 *   partners() → [{ name, model() → Promise }], notify(text) }
 */
export function openBreeder(look, studio) {
  const dialog = el('dialog', { id: 'breed-window', className: 'start-window breed-window' });
  dialog.setAttribute('aria-labelledby', 'breed-title');
  const engines = new Map(),
    past = [];
  let family = null, // { parent, partner, children: [{ model, canvas }] }
    seed = 1 + Math.floor(Math.random() * 1e6),
    partner = null,
    run = 0,
    moving = null,
    born = 0,
    closed = false;
  const engineOf = (id) => engines.get(id);
  const status = el('p', { className: 'library-status', id: 'breed-status' });
  status.setAttribute('role', 'status');
  const amount = el('input', { type: 'range', min: 0.05, max: 1, step: 0.05, value: 0.4, id: 'breed-amount' });
  const parts = Object.entries(PARTS).map(([key, name]) => [key, el('input', { type: 'checkbox', checked: true, name: key }), name]);
  const mates = el('select', { id: 'breed-partner' });
  mates.append(new Option('Nobody', ''));
  const others = studio.partners();
  others.forEach((o, i) => mates.append(new Option(o.name, i)));
  mates.onchange = async () => {
    try {
      partner = mates.value === '' ? null : { name: others[mates.value].name, model: await others[mates.value].model() };
      breed(family.parent);
    } catch (e) {
      status.textContent = e.message;
    }
  };
  const back = button('Back', () => {
      const last = past.pop();
      if (last) show(last);
    }),
    again = button('Nine others', () => breed(family.parent), { id: 'breed-again', className: 'primary' });
  const close = button('×', () => dialog.close(), { className: 'icon-button', title: 'Close' });
  close.setAttribute('aria-label', 'Close');
  const head = el('div', { className: 'breed-parent' }),
    grid = el('ul', { className: 'breed-grid', id: 'breed-list' });
  dialog.append(
    el('div', { className: 'rev-head' }, el('h2', { id: 'breed-title', textContent: 'Breed looks' }), close),
    el('p', { className: 'hint', textContent: 'Choose the child you like best and get nine of its own. Keep any of them as a scene.' }),
    el('div', { className: 'breed-tools' }, head, el('div', { className: 'breed-set' },
      el('label', {}, el('span', { textContent: 'How different' }), amount),
      el('fieldset', {}, el('legend', { textContent: 'What may change' }), ...parts.map(([, input, name]) => el('label', {}, input, name))),
      el('label', {}, el('span', { textContent: 'Mix with' }), mates),
      el('div', { className: 'library-acts' }, again, back))),
    status,
    grid,
  );
  document.body.append(dialog);

  // Runs one look on one canvas until `on` says no; the picture stays.
  async function draw(model, canvas, on, frames) {
    const ready = await prepareArtwork(structuredClone(model));
    if (!on()) return;
    const player = createArtworkPlayer(canvas, ready);
    try {
      for (let i = 0; on() && i < frames; i++) {
        player.renderAt(i / 30, DEFAULTS, pretend(i / 30));
        if (frames === Infinity) await new Promise((r) => requestAnimationFrame(r));
        else if (i % 12 === 11) await pause();
      }
    } finally {
      // What a player leaves behind is its last picture.
      player.dispose();
    }
  }
  const plays = (model, canvas, host) => {
    const start = () => {
      const token = (moving = {});
      draw(model, canvas, () => !closed && moving === token && host.isConnected, Infinity).catch(() => {});
    };
    const stop = () => (moving = null);
    host.onpointerenter = host.onfocusin = start;
    host.onpointerleave = host.onfocusout = stop;
  };
  const tile = () => {
    const c = el('canvas', { width: W, height: H });
    c.getContext('2d').fillRect(0, 0, W, H);
    return c;
  };
  function show(next) {
    family = next;
    const token = ++run;
    moving = null;
    back.disabled = !past.length;
    const mine = tile();
    head.replaceChildren(mine, el('strong', { textContent: next.parent.name }), next.partner ? el('span', { textContent: 'and ' + next.partner.name }) : '');
    grid.replaceChildren(
      ...next.children.map((child, i) => {
        child.name = next.parent.name.replace(/ · child [\d.]+$/, '') + ' · child ' + child.number;
        const pick = el('button', { type: 'button', className: 'breed-child', onclick: () => (past.push(family), past.length > 30 && past.shift(), breed(child)) }, child.canvas);
        pick.setAttribute('aria-label', 'Child ' + (i + 1) + ': breed from this one');
        plays(child.model, child.canvas, pick);
        const mate = button('Mix with it', () => {
          partner = child;
          mates.value = '';
          breed(family.parent);
        }, { title: 'The next nine are children of the parent and this one' });
        const keep = (live) => async () => {
          try {
            await studio.keep(child.name, structuredClone(child.model), live);
            status.textContent = live ? child.name + ' is on screen and among your scenes.' : 'Kept as ' + child.name + '.';
          } catch (e) {
            status.textContent = e.message;
          }
        };
        return el('li', {}, pick, el('div', { className: 'library-acts' }, button('Keep', keep(false)), button('Take live', keep(true)), mate, studio.edit && button('Edit', () => (dialog.close(), studio.edit(child.name, structuredClone(child.model))))));
      }),
    );
    (async () => {
      const on = () => !closed && run === token;
      await draw(next.parent.model, mine, on, WARM).catch(() => {});
      for (const [i, child] of next.children.entries()) {
        if (!on()) return;
        if (child.drawn) continue;
        status.textContent = 'Drawing child ' + (i + 1) + ' of ' + next.children.length + '…';
        await draw(child.model, child.canvas, on, WARM).then(() => (child.drawn = on()), (e) => (child.canvas.title = e.message));
      }
      if (on()) status.textContent = 'Point at a picture to see it move. Click it to breed from it.';
    })();
  }
  async function breed(parent) {
    const token = ++run,
      change = Object.fromEntries(parts.map(([key, input]) => [key, input.checked])),
      mate = partner;
    partner = null;
    mates.value = '';
    if (!Object.values(change).some(Boolean)) return (status.textContent = 'Tick something that may change.');
    status.textContent = 'Breeding…';
    try {
      for (const { engine } of [...parent.model.layers, ...(mate?.model.layers || [])]) if (!engines.has(engine)) engines.set(engine, await ENGINES[engine].load());
      const children = [];
      for (let tries = 0; children.length < CHILDREN && tries < CHILDREN * 3; tries++) {
        const model = mate ? await crossOf(parent.model, mate.model, engineOf, ++seed, amount.valueAsNumber * 0.4) : await childOf(parent.model, engineOf, ++seed, amount.valueAsNumber, change);
        try {
          await prepareArtwork(structuredClone(model), new Map(), { prepareResources: false });
          children.push({ model, number: ++born, canvas: tile() });
        } catch {
          /* Not viable: another one takes its place. */
        }
      }
      if (closed || run !== token) return;
      show({ parent, partner: mate, children });
    } catch (e) {
      status.textContent = e.message;
    }
  }
  dialog.addEventListener('close', () => {
    closed = true;
    dialog.remove();
  });
  dialog.showModal();
  breed({ name: look.name, model: structuredClone(look.model) });
  return dialog;
}
