// AI video: asks a video model for a clip by hand, from words, from a start and an
// end picture, or from a clip (to enlarge or restyle it). The launcher does the
// waiting (ai_video.py), so a clip goes on while this page is reloaded. The panel
// is at the bottom; the rest is pure.
export const FROM = [
  ['words', 'Words only'],
  ['pictures', 'A start picture'],
  ['clip', 'A clip, to enlarge or restyle'],
];
export const CAMERAS = [
  ['', 'As the model likes', ''],
  ['still', 'Locked off', 'static camera, locked-off shot'],
  ['in', 'Push in', 'slow camera push in'],
  ['out', 'Pull out', 'slow camera pull back'],
  ['left', 'Pan left', 'smooth camera pan to the left'],
  ['right', 'Pan right', 'smooth camera pan to the right'],
  ['up', 'Rise', 'camera rises like a crane shot'],
  ['down', 'Sink', 'camera sinks slowly downwards'],
  ['orbit', 'Circle round', 'camera orbits around the subject'],
  ['fly', 'Fly through', 'fast forward fly-through, first-person drone shot'],
  ['roll', 'Roll', 'camera slowly rolls around its axis'],
  ['loop', 'Loop', 'seamless loop, the last frame matches the first'],
];
export const SHAPES = [
  ['output', 'As the show’s picture'],
  ['16:9', 'Wide, 16:9'],
  ['9:16', 'Tall, 9:16'],
  ['1:1', 'Square'],
  ['4:3', '4:3'],
  ['21:9', 'Extra wide, 21:9'],
];
export const wishDefaults = { prompt: '', avoid: '', from: 'words', camera: '', seconds: 5, shape: 'output', extra: '' };
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const oneOf = (list, v, d) => (list.some(([k]) => k === v) ? v : d);
export function validateWish(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    prompt: str(r.prompt, 3000),
    avoid: str(r.avoid, 1000),
    from: oneOf(FROM, r.from, 'words'),
    camera: oneOf(CAMERAS, r.camera, ''),
    seconds: Number.isFinite(r.seconds) ? Math.min(60, Math.max(1, r.seconds)) : 5,
    shape: oneOf(SHAPES, r.shape, 'output'),
    extra: str(r.extra, 4000),
  };
}
/** Width and height for a shape whose short side has `lines` pixels, in steps video models take. */
export function clipSize(shape, lines, output = [16, 9]) {
  const [a, b] = shape === 'output' ? output : shape.split(':').map(Number),
    ratio = Math.min(4, Math.max(0.25, a / b)),
    step = (v) => Math.round(v / 16) * 16;
  return ratio >= 1 ? [step(lines * ratio), step(lines)] : [step(lines), step(lines / ratio)];
}
/** The request for the launcher. files: { start, end, video } as base64. Throws in plain words. */
export function videoRequest(wish, { kind, url, key, models, lines, workflows, output }, files) {
  const [width, height] = clipSize(wish.shape, lines, output),
    camera = CAMERAS.find(([k]) => k === wish.camera)[2],
    prompt = [wish.prompt.trim(), wish.from !== 'clip' && camera].filter(Boolean).join(', ');
  let extra = {};
  if (wish.extra.trim()) {
    try {
      extra = JSON.parse(wish.extra);
    } catch {
      extra = null;
    }
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) throw new Error('More options must look like {"name": value}.');
  }
  if (wish.from === 'words' && !wish.prompt.trim()) throw new Error('Type what the clip should show.');
  if (wish.from === 'pictures' && !files.start) throw new Error('Choose a start picture first.');
  if (wish.from === 'clip' && !files.video) throw new Error('Choose a clip to work from.');
  const request = { kind, prompt, avoid: wish.avoid.trim(), seconds: wish.seconds, width, height, extra, label: wish.prompt.trim().slice(0, 120) || FROM.find(([k]) => k === wish.from)[1] };
  if (kind === 'comfyui') {
    const flow = workflows[wish.from]?.flow;
    if (!flow) throw new Error('Open a ComfyUI workflow for this first.');
    Object.assign(request, { url, workflow: flow });
  } else {
    if (!models[wish.from]) throw new Error('Enter a model for “' + FROM.find(([k]) => k === wish.from)[1] + '” under Settings, AI video.');
    Object.assign(request, { key, model: models[wish.from] });
  }
  if (key) request.key = key;
  if (wish.from === 'pictures') Object.assign(request, { start: files.start, ...(files.end && { end: files.end }) });
  if (wish.from === 'clip') request.video = files.video;
  return request;
}
/** A workflow file as { name, flow }, or an error that says how to save it. */
export function readWorkflow(name, text) {
  let flow = null;
  try {
    flow = JSON.parse(text);
  } catch {}
  if (flow?.nodes && flow?.links) throw new Error('That is a workflow for editing. In ComfyUI choose Export (API) and open that file.');
  if (!flow || typeof flow !== 'object' || !Object.keys(flow).length || !Object.values(flow).every((n) => n && typeof n === 'object' && typeof n.class_type === 'string')) throw new Error('That is not a ComfyUI workflow in API format.');
  return { name: name.slice(0, 100), flow };
}
const STATES = { sending: 'Sending', waiting: 'Waiting for its turn', making: 'Being made', fetching: 'Fetching the clip', done: 'Ready', failed: 'Failed', stopped: 'Stopped' };
export const running = (job) => !['done', 'failed', 'stopped'].includes(job.state);
export function jobText(job) {
  const time = Math.floor(job.seconds / 60) + ':' + String(job.seconds % 60).padStart(2, '0');
  return STATES[job.state] + (job.note ? ' (' + job.note + ')' : '') + (job.error ? ': ' + job.error : ' · ' + time);
}
export async function base64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

// ── Panel ─────────────────────────────────────────────────────────────────
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);
const button = (text, onclick, className = 'secondary') => el('button', { type: 'button', className, textContent: text, onclick });
const MOST_CLIP = 60 * 1024 * 1024;

/**
 * server(): the choices from Settings (see videoRequest), with price. post(path, body) and
 * get(path) reach the launcher. grab(): the program as a Blob. clips(): [{ name, blob() }].
 */
export function mountAiVideo({ host, server, ready, post, get, grab, clips, toClip, save, notify, storage = localStorage, wishKey, flowKey }) {
  const load = (key) => {
    try {
      return JSON.parse(storage.getItem(key));
    } catch {
      return null;
    }
  };
  let wish = validateWish(load(wishKey)),
    workflows = load(flowKey) || {},
    jobs = [],
    spent = 0,
    timer = 0,
    clip = '';
  const pictures = { start: null, end: null }; // Blob each
  const urls = new Map(); // job id or picture -> object URL
  const keep = (key, value) => {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch {
      notify('This browser has no room left to keep the AI video settings.');
    }
  };
  const set = (patch) => keep(wishKey, (wish = validateWish({ ...wish, ...patch })));

  const make = button('Make a clip', start, 'primary'),
    status = el('p', { className: 'notes-empty' }),
    form = el('div', { className: 'overlay-edit' }),
    list = el('div', { className: 'overlay-edit ai-video-jobs', id: 'ai-video-jobs' });
  make.id = 'ai-video-make';
  status.setAttribute('role', 'status');
  host.append(
    el('section', { className: 'panel seq-panel', id: 'ai-video-panel' },
      el('div', { className: 'panel-title' }, el('h2', { textContent: 'AI video' }), el('div', { className: 'seq-tools' }, make)),
      el('p', { className: 'notes-empty', textContent: 'Clips from the video model set under Settings, AI video. A clip takes minutes and may cost money, so nothing here starts by itself.' }),
      form, status, list),
  );

  async function start() {
    const why = ready();
    if (why) return notify(why);
    make.disabled = true;
    try {
      const files = {};
      if (wish.from === 'pictures') for (const k of ['start', 'end']) if (pictures[k]) files[k] = await base64(pictures[k]);
      if (wish.from === 'clip') {
        const blob = await clips().find((c) => c.name === clip)?.blob();
        if (blob?.size > MOST_CLIP) throw new Error('Choose a clip under 60 MB.');
        if (blob) files.video = await base64(blob);
      }
      const chosen = server();
      const r = await post('/api/ai-video/start', videoRequest(wish, { ...chosen, workflows }, files));
      const answer = await r.json().catch(() => null);
      if (!r.ok) throw new Error(answer?.error || 'The launcher answered ' + r.status + '. Restart it if it is older than the studio.');
      spent += chosen.price;
      jobs.push(answer);
      sync();
      watch();
    } catch (e) {
      notify('AI video: ' + e.message);
    } finally {
      make.disabled = false;
    }
  }
  function watch() {
    clearTimeout(timer);
    timer = setTimeout(refresh, 2500);
  }
  async function refresh() {
    try {
      const r = await get('/api/ai-video/jobs');
      if (!r.ok) return;
      const next = (await r.json()).jobs;
      for (const j of next) {
        const was = jobs.find((x) => x.id === j.id);
        if (was && running(was) && j.state === 'done') notify('AI video: “' + j.label.slice(0, 60) + '” is ready.');
        if (was && running(was) && j.state === 'failed') notify('AI video: ' + j.error);
      }
      jobs = next;
      sync();
    } catch {}
    if (jobs.some(running)) watch();
  }
  const fetchClip = async (job) => {
    const r = await get('/api/ai-video/file?id=' + job.id);
    if (!r.ok) throw new Error('That clip is no longer on the launcher.');
    const blob = await r.blob(),
      name = (job.label.replace(/[^\p{L}\p{N} ]+/gu, ' ').trim().slice(0, 60) || 'AI video') + (blob.type.includes('webm') ? '.webm' : '.mp4');
    return new File([blob], name, { type: blob.type });
  };
  const act = (b, work) => async () => {
    b.disabled = true;
    await work().catch((e) => notify(e.message));
    b.disabled = false;
  };
  const rows = new Map(); // job id -> { row, text, state }
  function sync() {
    const { price } = server();
    status.textContent = [price > 0 && 'About ' + price.toFixed(2) + ' for each clip', spent > 0 && 'about ' + spent.toFixed(2) + ' spent since the page opened'].filter(Boolean).join(', ');
    for (const [id, r] of rows)
      if (!jobs.some((j) => j.id === id)) {
        r.row.remove();
        rows.delete(id);
        URL.revokeObjectURL(urls.get(id));
        urls.delete(id);
      }
    for (const job of jobs) {
      let r = rows.get(job.id);
      if (!r || r.state !== job.state) {
        const text = el('small');
        const row = el('div', { className: 'ai-video-job' }, el('strong', { textContent: job.label }), text);
        const add = (label, work) => {
          const b = button(label);
          b.ariaLabel = label + ': ' + job.label;
          b.onclick = act(b, work);
          row.append(b);
        };
        if (job.state === 'done') {
          add('Show', async () => {
            if (urls.has(job.id)) return;
            urls.set(job.id, URL.createObjectURL(await fetchClip(job)));
            row.append(el('div', { className: 'ai-video-show' }, el('video', { src: urls.get(job.id), controls: true, loop: true, muted: true, autoplay: true, playsInline: true })));
          });
          add('To a clip slot', async () => toClip(await fetchClip(job)));
          add('Save file', async () => save(await fetchClip(job)));
        }
        add(running(job) ? 'Stop' : 'Remove', async () => {
          await post('/api/ai-video/remove', { id: job.id });
          await refresh();
        });
        if (r) r.row.replaceWith(row);
        else list.prepend(row);
        rows.set(job.id, (r = { row, text, state: job.state }));
      }
      r.text.textContent = jobText(job);
    }
  }

  const choice = (label, options, value, use) => {
    const s = el('select');
    s.append(...options.map(([v, l]) => new Option(l, v)));
    s.value = value;
    s.onchange = () => use(s.value);
    return field(label, s);
  };
  const text = (label, key, max, rows = 0, placeholder = '') => {
    const i = el(rows ? 'textarea' : 'input', { value: wish[key], maxLength: max, placeholder, ...(rows && { rows }) });
    i.oninput = () => set({ [key]: i.value });
    const box = field(label, i);
    if (rows) box.classList.add('ai-video-text');
    return box;
  };
  function picture(key, label) {
    const box = el('fieldset', { className: 'ai-video-picture' }, el('legend', { textContent: label }));
    const use = (blob) => {
      URL.revokeObjectURL(urls.get(key));
      urls.delete(key);
      pictures[key] = blob;
      if (blob) urls.set(key, URL.createObjectURL(blob));
      render();
    };
    if (pictures[key]) box.append(el('img', { src: urls.get(key), alt: label }));
    const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', ariaLabel: label + ' from a file' });
    file.onchange = () => file.files[0] && use(file.files[0]);
    const now = button('Use the screen now');
    now.ariaLabel = label + ': use the screen now';
    now.onclick = act(now, async () => use(await grab()));
    box.append(now, file);
    if (pictures[key]) box.append(button('Clear', () => use(null), 'text-button'));
    return box;
  }
  function flowRow() {
    const mine = workflows[wish.from];
    const file = el('input', { type: 'file', accept: '.json,application/json' });
    file.onchange = async () => {
      const f = file.files[0];
      if (!f) return;
      try {
        if (f.size > 2 << 20) throw new Error('That is not a ComfyUI workflow in API format.');
        workflows = { ...workflows, [wish.from]: readWorkflow(f.name, await f.text()) };
        keep(flowKey, workflows);
        render();
      } catch (e) {
        notify(e.message);
      }
    };
    return field('ComfyUI workflow' + (mine ? ': ' + mine.name : ', saved with Export (API)'), file);
  }
  function clipRow() {
    const s = el('select');
    // Filled again when it is used: the clip slots change all the time.
    const fill = () => {
      const names = clips().map((c) => c.name);
      if (!names.includes(clip)) clip = names[0] || '';
      if (s.options.length === Math.max(1, names.length) && names.every((n, i) => s.options[i].value === n)) return;
      s.replaceChildren(...(names.length ? names.map((n) => new Option(n, n)) : [new Option('Put a clip in a clip slot first', '')]));
      s.value = clip;
    };
    fill();
    s.onpointerenter = s.onfocus = fill;
    s.onchange = () => (clip = s.value);
    s.ariaLabel = 'Clip to work from';
    return field('Clip to work from', s);
  }
  function render() {
    const { kind } = server();
    form.replaceChildren(
      choice('Make it from', FROM, wish.from, (from) => (set({ from }), render())),
      ...(kind === 'comfyui' ? [flowRow()] : []),
      ...(wish.from === 'pictures' ? [picture('start', 'Start picture'), picture('end', 'End picture, if you want one')] : []),
      ...(wish.from === 'clip' ? [clipRow()] : []),
      text(wish.from === 'clip' ? 'How it should look, if the model asks' : 'What happens in it', 'prompt', 3000, 3),
      text('Avoid', 'avoid', 1000),
      ...(wish.from === 'clip' ? [] : [
        choice('Camera', CAMERAS, wish.camera, (camera) => set({ camera })),
        (() => {
          const i = el('input', { type: 'number', min: 1, max: 60, step: 1, value: wish.seconds });
          i.onchange = () => i.value !== '' && i.checkValidity() && set({ seconds: i.valueAsNumber });
          return field('Length, s', i);
        })(),
        choice('Shape', SHAPES, wish.shape, (shape) => set({ shape })),
      ]),
      text('More options for the model', 'extra', 4000, 2, '{"resolution": "1080p"}'),
    );
    sync();
  }
  render();
  return { render, refresh };
}
