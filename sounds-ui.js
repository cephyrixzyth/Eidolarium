// The Sounds panel: music written as code, pictures you can hear, and sound from
// a shader, with one level and one output (sounds.js).
import { NOTES, PICTURE_MODES, SCALES, SWEEPS, pointAt } from './picture-sound.js';
import { MAX_SAMPLES, MAX_TUNES, createPicturePlayer, createShaderPlayer, createTonePlayer, sampleId, validateSounds } from './sounds.js';
import { SHADER_SOUND } from './shader-sound.js';
import { EXAMPLES } from './tone-code.js';
import { DRUMS, WAVES } from './tone-synth.js';
import { createSoundOut } from './sound-out.js';
import { wavFile } from './wav-file.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);
const button = (id, textContent, className = 'secondary') => el('button', { type: 'button', id, textContent, className });
const pick = (id, options) => {
  const s = el('select', { id });
  s.append(...options.map(([v, l]) => new Option(l, v)));
  return s;
};

export function mountSounds({ host, get, change, notify, settings, program, beat, notes, onNote = () => {}, onCode = () => {}, listen, storeSound, soundBlob, storePicture, pictureBlob, download, outputs }) {
  const out = createSoundOut({ notify });
  const samples = new Map(); // hash -> AudioBuffer, or null while it loads
  const sample = (id) => {
    const s = get().samples.find((x) => x.id === id);
    if (!s) return null;
    if (!samples.has(s.hash)) {
      samples.set(s.hash, null);
      soundBlob(s)
        .then((b) => (b ? b.arrayBuffer() : Promise.reject(new Error('missing'))))
        .then((b) => out.context.decodeAudioData(b))
        .then((b) => samples.set(s.hash, b))
        .catch(() => notify('The sound “' + s.name + '” is not on this computer. Add the file again under Sounds.'));
    }
    return samples.get(s.hash);
  };
  const clock = () => {
    const b = get().follow && beat(performance.now());
    return b ? { cycle: b.beats / 4, cps: b.bpm / 240 } : null;
  };
  const music = createTonePlayer({ out, sample, clock, onNote });
  const shader = createShaderPlayer({ out });
  let still = null, // the picture file, drawn
    stillHash = '',
    live = null, // the picture before the line is drawn over it
    held = null; // the key pressed on the panel
  const picture = createPicturePlayer({
    out,
    beats: (now) => beat(now)?.beats ?? 0,
    keys: (now) => [...(held === null ? [] : [held]), ...notes(now).map((n) => n - 60)].slice(-4),
    read(g, size, opts) {
      if (opts.from === 'file') {
        if (stillHash !== opts.hash) {
          stillHash = opts.hash;
          still = null;
          pictureBlob(opts.hash).then((b) => (b ? createImageBitmap(b) : Promise.reject(new Error()))).then((b) => stillHash === opts.hash && (still = b), () => notify('The picture “' + opts.name + '” is not on this computer. Choose it again under Sounds.'));
        }
        if (!still) return false;
        g.drawImage(still, 0, 0, size, size);
        return true;
      }
      const c = live || program();
      if (!c?.width) return false;
      g.drawImage(c, 0, 0, size, size);
      return true;
    },
  });

  // ── What the panel holds ──
  let tune = 0;
  const level = el('input', { type: 'range', id: 'sounds-level', min: 0, max: 1.5, step: 0.01, value: settings.get('sounds.level') }),
    device = pick('sounds-device', [['', 'Default audio output']]),
    hear = button('sounds-hear', 'Let the visuals listen');
  hear.title = 'Makes these sounds the audio input, so the picture moves to them';
  const tunes = pick('sounds-tune', []),
    tuneName = el('input', { type: 'text', id: 'sounds-tune-name', maxLength: 40 }),
    code = el('textarea', { id: 'sounds-code', rows: 9, spellcheck: false, className: 'sounds-code' }),
    playMusic = button('sounds-music', 'Play'),
    addTune = button('sounds-tune-add', 'New'),
    dropTune = button('sounds-tune-drop', 'Delete', 'text-button'),
    example = pick('sounds-example', [['', 'An example…'], ...EXAMPLES.map(([n], i) => [i, n])]),
    follow = el('input', { type: 'checkbox', id: 'sounds-follow' }),
    says = el('p', { className: 'notes-empty', id: 'sounds-says' }),
    cycles = el('input', { type: 'number', id: 'sounds-cycles', min: 1, max: 256, value: 8 }),
    saveMusic = button('sounds-music-save', 'Save as a sound file', 'text-button'),
    files = el('input', { type: 'file', accept: 'audio/*', multiple: true, hidden: true, id: 'sounds-files' }),
    addFile = button('sounds-file-add', 'Add sound files…', 'text-button'),
    fileList = el('ul', { className: 'ear-songs', id: 'sounds-samples' });
  code.setAttribute('aria-label', 'Music as code');
  says.setAttribute('role', 'status');
  const say = (text, wrong = false) => {
    says.textContent = text;
    says.classList.toggle('sounds-wrong', wrong);
  };
  const P = {}; // the fields of the picture
  const put = (patch) => change(validateSounds({ ...get(), ...patch }));
  const putPicture = (patch) => (put({ picture: { ...get().picture, ...patch } }), renderPictureFields());
  const choice = (key, label, options) => {
    P[key] = pick('sounds-p-' + key, options);
    P[key].onchange = () => putPicture({ [key]: typeof get().picture[key] === 'number' ? Number(P[key].value) : P[key].value });
    return field(label, P[key]);
  };
  const number = (key, label, min, max, step, scale = 1) => {
    P[key] = el('input', { type: 'number', id: 'sounds-p-' + key, min, max, step });
    P[key].dataset.scale = scale;
    P[key].onchange = () => putPicture({ [key]: Number(P[key].value) / scale });
    return field(label, P[key]);
  };
  const tick = (key, label) => {
    P[key] = el('input', { type: 'checkbox', id: 'sounds-p-' + key });
    P[key].onchange = () => putPicture({ [key]: P[key].checked });
    return field(label, P[key]);
  };
  const playPicture = button('sounds-picture', 'Play the picture'),
    savePicture = button('sounds-picture-save', 'Save as a sound file', 'text-button'),
    pictureFile = el('input', { type: 'file', accept: 'image/*', hidden: true, id: 'sounds-picture-file' }),
    choosePicture = button('sounds-picture-choose', 'Choose a picture…', 'text-button'),
    view = el('canvas', { width: 256, height: 128, className: 'sounds-view', id: 'sounds-view' }),
    keyboard = el('div', { className: 'sounds-keys', id: 'sounds-keys' });
  view.setAttribute('aria-label', 'The picture as it is read, with the line');
  NOTES.concat('C').forEach((n, i) => {
    const k = button('', n, n.length > 1 ? 'sounds-key sounds-black' : 'sounds-key');
    k.setAttribute('aria-label', 'Play ' + n);
    const let_ = () => (held === i ? ((held = null), k.classList.remove('sounds-held')) : 0);
    k.onpointerdown = (e) => {
      k.setPointerCapture?.(e.pointerId);
      held = i;
      k.classList.add('sounds-held');
    };
    k.onpointerup = k.onpointercancel = k.onblur = let_;
    k.onkeydown = (e) => e.key === ' ' && !e.repeat && ((held = i), k.classList.add('sounds-held'));
    k.onkeyup = (e) => e.key === ' ' && let_();
    keyboard.append(k);
  });
  const shade = el('textarea', { id: 'sounds-shader-code', rows: 8, spellcheck: false, className: 'sounds-code' }),
    playShader = button('sounds-shader', 'Play the shader'),
    freshShader = button('sounds-shader-fresh', 'Start again from the example', 'text-button'),
    saveShader = button('sounds-shader-save', 'Save 30 seconds as a sound file', 'text-button'),
    shaderNote = el('input', { type: 'number', id: 'sounds-shader-note', min: 12, max: 108, value: 60 }),
    shaderSays = el('p', { className: 'notes-empty', id: 'sounds-shader-says' });
  shade.setAttribute('aria-label', 'Sound shader');
  shaderSays.setAttribute('role', 'status');
  const words = (o) => Object.entries(o).filter(([k]) => k !== 'sd').map(([k, v]) => k + ' ' + v.toLowerCase()).join(', ');
  const row = (...kids) => el('div', { className: 'sounds-row' }, ...kids);
  const part = (id, title, ...kids) => el('details', { className: 'sounds-part', id }, el('summary', { textContent: title }), ...kids);
  host.append(
    el('section', { className: 'panel seq-panel', id: 'sounds-panel' },
      el('div', { className: 'panel-title' }, el('h2', { textContent: 'Sounds' }), el('div', { className: 'seq-tools' }, hear)),
      el('div', { className: 'overlay-edit' }, field('Level', level), field('Play through', device)),
      part('sounds-music-part', 'Music written as code',
        row(tunes, tuneName, addTune, dropTune, example),
        code,
        row(playMusic, el('label', {}, follow, ' Follow the tempo of the show'), el('label', {}, 'Cycles ', cycles), saveMusic),
        says,
        el('p', { className: 'notes-empty', textContent: 'Ctrl+Enter plays what you wrote, Ctrl+. stops. One cycle is a bar of four beats. Drums: ' + words(DRUMS) + '. Waves: ' + WAVES.join(', ') + '.' }),
        row(addFile, files), fileList),
      part('sounds-picture-part', 'Pictures you can hear',
        row(playPicture, choosePicture, pictureFile, savePicture),
        view,
        el('div', { className: 'overlay-edit' },
          choice('from', 'Picture', [['live', 'What is on the screen now'], ['file', 'The picture I chose']]),
          choice('mode', 'How it sounds', PICTURE_MODES), choice('sweep', 'The line goes', SWEEPS),
          choice('beats', 'Takes', [[0, 'As many seconds as I type'], [1, '1 beat'], [2, '2 beats'], [4, '4 beats'], [8, '8 beats'], [16, '16 beats'], [32, '32 beats'], [64, '64 beats']]),
          number('seconds', 'Seconds', 0.25, 600, 0.25),
          choice('scale', 'Notes', Object.entries(SCALES).map(([k, [l]]) => [k, l])), choice('root', 'Key', NOTES.map((n, i) => [i, n])),
          number('low', 'Lowest note', 12, 108, 1), number('high', 'Highest note', 18, 132, 1), number('voices', 'Voices', 4, 96, 1),
          number('quiet', 'Silent below brightness %', 0, 95, 1, 100), number('stereo', 'Red left, blue right %', 0, 100, 1, 100), number('level', 'Level %', 0, 100, 1, 100),
          tick('invert', 'Dark parts sound'), tick('keys', 'Only while I hold keys'), tick('line', 'Show the line on the picture')),
        keyboard),
      part('sounds-shader-part', 'Sound from a shader',
        shade, row(playShader, el('label', {}, 'Note ', shaderNote), saveShader, freshShader), shaderSays,
        el('p', { className: 'notes-empty', textContent: 'Write vec2 mainSound(int samp, float time), left and right from -1 to 1. iNote is the pitch in Hz, iBpm the tempo, iSampleRate the samples in a second.' })),
    ),
  );

  // ── Doing it ──
  const current = () => get().tunes[tune] || get().tunes[0];
  function render() {
    const s = get();
    tune = Math.min(tune, s.tunes.length - 1);
    tunes.replaceChildren(...s.tunes.map((t, i) => new Option(t.name, i)));
    tunes.value = tune;
    if (tuneName !== document.activeElement) tuneName.value = current().name;
    if (code !== document.activeElement || code.value === '') code.value = current().code;
    follow.checked = s.follow;
    dropTune.disabled = s.tunes.length < 2;
    addTune.disabled = s.tunes.length >= MAX_TUNES;
    if (shade !== document.activeElement) shade.value = s.shader;
    fileList.replaceChildren(
      ...s.samples.map((x) => {
        const gone = el('button', { type: 'button', className: 'icon-button', textContent: '×', ariaLabel: 'Remove ' + x.name });
        gone.onclick = () => (put({ samples: get().samples.filter((y) => y !== x && y.id !== x.id) }), render());
        return el('li', {}, el('span', { textContent: 's("' + x.id + '"): ' + x.name }), gone);
      }),
    );
    renderPictureFields();
    renderButtons();
  }
  function renderPictureFields() {
    const p = get().picture;
    for (const [key, input] of Object.entries(P)) {
      if (input.type === 'checkbox') input.checked = p[key];
      else if (input !== document.activeElement || input.tagName === 'SELECT') input.value = input.dataset.scale ? Math.round(p[key] * input.dataset.scale * 100) / 100 : p[key];
    }
    P.seconds.closest('label').hidden = p.beats > 0;
    P.from.options[1].disabled = !p.hash;
    P.from.options[1].textContent = p.hash ? p.name : 'The picture I chose';
    keyboard.hidden = !p.keys;
  }
  function renderButtons() {
    for (const [b, on, text] of [[playMusic, music.on, 'Play'], [playPicture, picture.on, 'Play the picture'], [playShader, shader.on, 'Play the shader']]) {
      b.textContent = on ? 'Stop' : text;
      b.setAttribute('aria-pressed', String(on));
    }
  }
  const run = async (f, tell = (m) => notify(m)) => {
    try {
      await f();
    } catch (e) {
      tell(e.message);
    }
    renderButtons();
  };
  const wrong = (m) => say(m, true);
  function startMusic(text = current().code) {
    music.start(text);
    const n = music.song.voices;
    say('Playing ' + n + (n === 1 ? ' voice' : ' voices') + (music.song.cps ? ' at its own tempo.' : '.'));
    onCode(text, 0);
  }
  const keepCode = () => put({ tunes: get().tunes.map((t, i) => (i === tune ? { ...t, code: code.value } : t)) });
  code.oninput = () => (keepCode(), onCode(code.value, code.selectionStart));
  code.onkeydown = (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === 'Enter') run(() => startMusic(), wrong);
    else if (e.key === '.') (music.stop(), say(''), renderButtons());
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  playMusic.onclick = () => run(() => (music.on ? (music.stop(), say('')) : startMusic()), wrong);
  tunes.onchange = () => {
    tune = Number(tunes.value);
    code.value = current().code;
    render();
    if (music.on) run(() => startMusic(), wrong);
  };
  tuneName.onchange = () => (put({ tunes: get().tunes.map((t, i) => (i === tune ? { ...t, name: tuneName.value } : t)) }), render());
  const newTune = (name, text) => {
    put({ tunes: [...get().tunes, { name, code: text }] });
    tune = get().tunes.length - 1;
    code.value = current().code;
    render();
  };
  addTune.onclick = () => newTune('Tune ' + (get().tunes.length + 1), 's("bd ~ sn ~")');
  dropTune.onclick = () => {
    put({ tunes: get().tunes.filter((_, i) => i !== tune) });
    tune = Math.max(0, tune - 1);
    code.value = current().code;
    render();
  };
  example.onchange = () => {
    const x = EXAMPLES[Number(example.value)];
    example.value = '';
    if (!x) return;
    if (get().tunes.length >= MAX_TUNES) return notify('There is no room for another tune.');
    newTune(x[0], x[1]);
    if (music.on) run(() => startMusic(), wrong);
  };
  follow.onchange = () => put({ follow: follow.checked });
  saveMusic.onclick = () =>
    run(async () => {
      const n = Math.min(256, Math.max(1, Math.round(Number(cycles.value)) || 8));
      say('Working out ' + n + ' cycles…');
      const planes = await music.render(current().code, n, clock()?.cps || 0.5);
      download(wavFile([planes], 44100), current().name + '.wav');
      say('Saved ' + n + ' cycles.');
    }, wrong);
  addFile.onclick = () => files.click();
  files.onchange = () =>
    run(async () => {
      for (const f of files.files) {
        const have = get().samples;
        if (have.length >= MAX_SAMPLES) throw new Error('There is room for ' + MAX_SAMPLES + ' sound files.');
        const kept = await storeSound(f);
        if (kept) put({ samples: [...have, { id: sampleId(f.name, [...have.map((s) => s.id), ...Object.keys(DRUMS), ...WAVES]), hash: kept.hash, name: kept.name }] });
      }
      files.value = '';
      render();
    });
  playPicture.onclick = () => run(() => (picture.on ? picture.stop() : picture.start()));
  choosePicture.onclick = () => pictureFile.click();
  pictureFile.onchange = () =>
    run(async () => {
      const f = pictureFile.files[0];
      if (!f) return;
      const { hash } = await storePicture(f);
      putPicture({ from: 'file', hash, name: f.name });
      pictureFile.value = '';
    });
  savePicture.onclick = () =>
    run(() => {
      const p = get().picture,
        seconds = p.beats ? (p.beats * 60) / (beat(performance.now())?.bpm || 120) : p.seconds;
      download(wavFile([picture.render(p, Math.min(120, seconds), 44100)], 44100), 'Picture.wav');
    });
  const shaderSay = (m) => (shaderSays.textContent = m);
  const shaderState = () => ({ note: Math.min(108, Math.max(12, Number(shaderNote.value) || 60)), bpm: beat(performance.now())?.bpm || 120 });
  const startShader = () => (shader.start(get().shader, shaderState()), shaderSay(''));
  shade.onchange = shade.oninput = () => put({ shader: shade.value });
  shade.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') (e.preventDefault(), e.stopPropagation(), run(startShader, shaderSay));
  };
  playShader.onclick = () => run(() => (shader.on ? shader.stop() : startShader()), shaderSay);
  shaderNote.onchange = () => shader.on && run(startShader, shaderSay);
  freshShader.onclick = () => (put({ shader: SHADER_SOUND }), (shade.value = SHADER_SOUND));
  saveShader.onclick = () => run(() => download(wavFile([shader.render(get().shader, 30, shaderState())], 44100), 'Shader.wav'), shaderSay);
  hear.onclick = () => run(() => listen(out.stream()));

  const applySettings = () => out.configure({ level: settings.get('sounds.level'), device: settings.get('sounds.device') });
  level.oninput = () => settings.set('sounds.level', Number(level.value));
  device.onchange = () => settings.set('sounds.device', device.value);
  settings.subscribe((keys) => {
    if (!keys.some((k) => k.startsWith('sounds.'))) return;
    level.value = settings.get('sounds.level');
    applySettings();
  });
  applySettings();
  const fillDevices = async () => {
    const list = await outputs().catch(() => []),
      chosen = settings.get('sounds.device');
    device.replaceChildren(new Option('Default audio output', ''), ...list.filter((d) => d.id && d.id !== 'default').map((d) => new Option(d.label, d.id)));
    if (chosen && ![...device.options].some((o) => o.value === chosen)) device.append(new Option('Not connected now', chosen));
    device.value = chosen;
  };
  device.onfocus = fillDevices;
  void fillDevices();
  render();

  return {
    render,
    /** Every frame. */
    tick(now) {
      music.tick();
      if (!picture.on) return false;
      const p = get().picture;
      picture.tick(now, p);
      if (view.offsetParent) {
        const g = view.getContext('2d');
        g.drawImage(picture.canvas, 0, 0, view.width, view.height);
        drawLine(g, view.width, view.height, p);
      }
      return p.line;
    },
    /** The line over the finished picture. */
    paint(ctx, w, h) {
      const p = get().picture;
      if (!picture.on || !p.line) return;
      live = ctx.canvas;
      if (p.from === 'live') picture.see(p);
      live = null;
      drawLine(ctx, w, h, p);
    },
    toggle(what) {
      if (what === 'music') playMusic.click();
      else if (what === 'picture') playPicture.click();
    },
    /** From a cue: soundsOrder() read. Returns what went wrong, or ''. */
    order({ what, on, name }) {
      if (what === 'all' || !on) {
        if (what === 'all' || what === 'music') (music.stop(), say(''));
        if (what === 'all' || what === 'picture') picture.stop();
        if (what === 'all' || what === 'shader') shader.stop();
        renderButtons();
        return '';
      }
      if (what === 'music') {
        if (name) {
          const i = get().tunes.findIndex((t) => t.name.toLowerCase() === name.toLowerCase());
          if (i < 0) return 'there is no tune called ' + name + '.';
          tune = i;
          code.value = current().code;
          render();
        }
        void run(() => startMusic(), (m) => (wrong(m), notify(m)));
      } else if (what === 'picture') void run(() => picture.start());
      else void run(startShader);
      return '';
    },
    stop() {
      this.order({ what: 'all', on: false });
    },
    get on() {
      return { music: music.on, picture: picture.on, shader: shader.on };
    },
  };
  function drawLine(g, w, h, p) {
    if (p.mode === 'whole') return;
    const [a, b] = [pointAt(p.sweep, picture.phase, 0), pointAt(p.sweep, picture.phase, 1)];
    g.save();
    g.strokeStyle = 'rgba(255,255,255,.85)';
    g.lineWidth = Math.max(1, w / 640);
    g.beginPath();
    g.moveTo(a[0] * w, a[1] * h);
    g.lineTo(b[0] * w, b[1] * h);
    g.stroke();
    g.restore();
  }
}
