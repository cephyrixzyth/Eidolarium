// Single-computer performance: present the program on this screen, float a
// preview, place projector windows on a chosen display, apply a master look,
// and drive everything from configurable keyboard shortcuts.
import { stageContext } from './fine-colour.js';
import { dropHdr, presentHdr } from './hdr-output.js';
import { createMappedOutput } from './projection.js';
import { inkOn } from './contrast.js';
import { icon } from './icons.js';
import { ACTIONS, ITEMS, eventCode, keyLabel, lookFilter, tapTempo, typingTarget, SLIDER_KEYS } from './settings.js';
import { audioTempoActive, autopilotStep, beatInfo } from './tempo-clock.js';
import { audioOutputs, createMetronome, nudgeAnchor } from './metronome.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
function button(label, ico, onClick, cls = 'icon-button') {
  const b = el('button', cls);
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.innerHTML = icon(ico);
  b.addEventListener('click', onClick);
  return b;
}

// Draw rectangle for a source inside a destination under a CSS-like fit rule.
export function fitRect(sw, sh, dw, dh, fit) {
  if (fit === 'fill' || !sw || !sh) return [0, 0, dw, dh];
  const k = fit === 'cover' ? Math.max(dw / sw, dh / sh) : Math.min(dw / sw, dh / sh);
  const w = sw * k,
    h = sh * k;
  return [(dw - w) / 2, (dh - h) / 2, w, h];
}

export function createLocalStage({
  settings,
  program,
  actions,
  getInfo,
  getMapping,
  getStage = () => ({}),
  invalidate,
  notify,
  showFade = () => 1.5,
  values = settings.values,
  extraHandlers = {},
}) {
  // values() may include live LFO modulation on top of the saved settings.
  const v = values;
  const disposers = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    disposers.push(() => target.removeEventListener(type, fn, opts));
  };

  // ── Master look ────────────────────────────────────────────────────────
  const programCtx = stageContext(program);
  let fade = { level: 1, from: 1, to: 1, start: 0, seconds: 0 };
  let frozen = false;
  function fadeLevel(now = performance.now()) {
    if (fade.level === fade.to) return fade.level;
    const p = fade.seconds ? Math.min(1, (now - fade.start) / (fade.seconds * 1000)) : 1;
    fade.level = fade.from + (fade.to - fade.from) * p;
    if (p >= 1) fade.level = fade.to;
    invalidate();
    return fade.level;
  }
  // Called after each program composite. Blackout stays pure black.
  const scratches = new WeakMap();
  function postProcess(black, target = program, targetCtx = programCtx) {
    if (black) return;
    const values = v();
    const level = fadeLevel();
    let filter = lookFilter(values);
    if (level !== 1) filter = 'brightness(' + level.toFixed(3) + ') ' + filter;
    const flipH = values['look.flipH'],
      flipV = values['look.flipV'];
    if (!filter && !flipH && !flipV) return;
    const { width, height } = target;
    // Each picture keeps a copy of its own size: resizing one every frame is slow.
    if (!scratches.has(target)) {
      const canvas = document.createElement('canvas');
      scratches.set(target, { canvas, ctx: stageContext(canvas) });
    }
    const { canvas: scratch, ctx: scratchCtx } = scratches.get(target);
    if (scratch.width !== width || scratch.height !== height) {
      scratch.width = width;
      scratch.height = height;
    }
    scratchCtx.drawImage(target, 0, 0);
    targetCtx.save();
    targetCtx.fillStyle = '#000';
    targetCtx.fillRect(0, 0, width, height);
    targetCtx.filter = filter || 'none';
    targetCtx.translate(flipH ? width : 0, flipV ? height : 0);
    targetCtx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    targetCtx.drawImage(scratch, 0, 0);
    targetCtx.restore();
  }
  function toggleFadeBlack() {
    const target = fade.to > 0.5 ? 0 : 1;
    fade = { level: fadeLevel(), from: fadeLevel(), to: target, start: performance.now(), seconds: v()['playback.fadeBlackSeconds'] };
    invalidate();
    sync();
    notify(target ? 'Fading up.' : 'Fading to black.');
  }
  function toggleFreeze() {
    frozen = !frozen;
    invalidate();
    sync();
  }
  let lastRender = 0;
  function shouldRender(stamp) {
    const cap = Number(v()['playback.fpsCap']);
    if (!cap) return true;
    if (stamp - lastRender < 1000 / cap - 2) return false;
    lastRender = stamp;
    return true;
  }

  // ── Transport, header and master strip on the Live stage ───────────────
  const fadeBtn = button('Fade to black', 'fade', toggleFadeBlack);
  const freezeBtn = button('Freeze frame', 'freeze', toggleFreeze);
  const pipBtn = button('Floating preview window', 'pip', () => togglePip());
  const presentBtn = button('Present on this screen', 'present', () => present());
  for (const b of [presentBtn, pipBtn, freezeBtn, fadeBtn]) b.classList.add('ls-transport');
  // Ids make these controls available to MIDI and keyboard Learn.
  presentBtn.id = 'present-transport';
  pipBtn.id = 'pip-toggle';
  freezeBtn.id = 'freeze-toggle';
  fadeBtn.id = 'fade-black';
  const blackoutBtn = document.getElementById('blackout');
  blackoutBtn?.before(presentBtn, pipBtn, freezeBtn, fadeBtn);

  const headerPresent = el('button', 'secondary ls-present-header');
  headerPresent.type = 'button';
  headerPresent.id = 'present-here';
  headerPresent.innerHTML = icon('present') + ' Present here';
  headerPresent.title = 'Show the program full screen on this computer';
  headerPresent.addEventListener('click', () => present());
  const miniToggle = button('Mini monitor: keep a live view while working on other pages', 'monitor', () =>
    settings.set('ui.miniMonitor', !v()['ui.miniMonitor']),
  );
  miniToggle.id = 'mini-toggle';
  miniToggle.classList.add('ls-transport');
  const openOut = document.getElementById('open-output');
  if (openOut) {
    const group = el('div', 'ls-header-actions');
    openOut.replaceWith(group);
    group.append(miniToggle, headerPresent, openOut);
  }

  const strip = el('div', 'ls-master');
  strip.id = 'master-strip';
  const speedRow = el('div', 'parameter');
  const speedLabel = el('label', null, 'Speed');
  const speedOut = el('output');
  const speed = el('input');
  Object.assign(speed, { type: 'range', min: 0.1, max: 4, step: 0.05, id: 'master-speed' });
  speedLabel.htmlFor = speed.id;
  speedLabel.append(speedOut);
  speedRow.append(speedLabel, speed);
  const dimRow = el('div', 'parameter');
  const dimLabel = el('label', null, 'Master dimmer');
  const dimOut = el('output');
  const dim = el('input');
  Object.assign(dim, { type: 'range', min: 0, max: 100, step: 1, id: 'master-dimmer' });
  dimLabel.htmlFor = dim.id;
  dimLabel.append(dimOut);
  dimRow.append(dimLabel, dim);
  speed.addEventListener('input', () => settings.set('playback.speed', speed.valueAsNumber));
  speed.addEventListener('dblclick', () => settings.set('playback.speed', 1));
  speed.dataset.reset = dim.dataset.reset = 'dblclick';
  dim.addEventListener('input', () => settings.set('look.dimmer', dim.valueAsNumber / 100));
  dim.addEventListener('dblclick', () => settings.set('look.dimmer', 1));
  // Tempo: tap button, BPM readout, beat light and autopilot switch.
  let taps = [],
    anchor = performance.now(),
    lastBeat = -1;
  const tempoRow = el('div', 'ls-tempo');
  const tapBtn = el('button', 'secondary ls-tap', 'Tap');
  tapBtn.type = 'button';
  tapBtn.id = 'tap-tempo';
  const bpmOut = el('output', 'ls-bpm');
  bpmOut.id = 'tempo-bpm';
  const beatLight = el('span', 'ls-beat');
  const autoBtn = el('button', 'secondary ls-auto', 'Autopilot');
  autoBtn.type = 'button';
  autoBtn.id = 'autopilot';
  tapBtn.addEventListener('click', () => run('tap'));
  autoBtn.addEventListener('click', () => run('autopilot'));
  const detectBtn = el('button', 'secondary ls-detect', 'Auto');
  detectBtn.type = 'button';
  detectBtn.id = 'tempo-detect';
  detectBtn.title = 'Follow the tempo of the audio input';
  detectBtn.addEventListener('click', () => {
    const next = !v()['tempo.detect'];
    settings.set('tempo.detect', next);
    notify(next ? 'Auto tempo on: following the audio input. Tap to override.' : 'Auto tempo off.');
    sync();
  });
  const detectInfo = el('small', 'ls-detect-info');
  detectInfo.id = 'tempo-detect-info';
  detectInfo.hidden = true;
  // Beat tools: hold a nudge to run the beat 5% early or late, sync the
  // downbeat to now, and a metronome click on its own output.
  const beatTools = el('div', 'ls-beat-tools');
  let nudging = 0,
    nudgeAt = 0;
  const nudgeBtn = (id, text, label, direction) => {
    const b = el('button', 'secondary ls-nudge', text);
    b.type = 'button';
    b.id = id;
    b.title = label + ' (hold)';
    b.setAttribute('aria-label', label);
    b.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      b.setPointerCapture?.(e.pointerId);
      nudging = direction;
      nudgeAt = performance.now();
    });
    const end = () => {
      if (!nudging) return;
      anchor = nudgeAnchor(anchor, nudging, performance.now() - nudgeAt);
      nudging = 0;
      metronome?.resync();
    };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
    // A keyboard press nudges by a twentieth of a beat.
    b.addEventListener('click', (e) => {
      if (e.detail) return;
      anchor -= (direction * 60000) / v()['tempo.bpm'] / 20;
      metronome?.resync();
    });
    return b;
  };
  const syncBtn = el('button', 'secondary ls-sync', '1');
  syncBtn.type = 'button';
  syncBtn.id = 'beat-sync';
  syncBtn.title = 'Make now the first beat of the bar';
  syncBtn.setAttribute('aria-label', 'Sync the downbeat to now');
  syncBtn.addEventListener('click', () => {
    anchor = performance.now();
    lastBeat = 0;
    metronome?.resync();
  });
  const clickBtn = el('button', 'secondary ls-click', 'Click');
  clickBtn.type = 'button';
  clickBtn.id = 'metronome';
  clickBtn.title = 'Metronome click on every beat (accented on the downbeat)';
  const clickOut = el('select', 'ls-click-output');
  clickOut.id = 'metronome-output';
  clickOut.setAttribute('aria-label', 'Metronome output');
  const OUTPUT_KEY = 'eidolarium.metronome-output.v1';
  let metronome = null;
  let clickSink = '';
  try {
    clickSink = localStorage.getItem(OUTPUT_KEY) || '';
  } catch {}
  async function fillOutputs() {
    const outs = await audioOutputs();
    const keep = clickSink;
    clickOut.replaceChildren(new Option('Default output', ''), ...outs.filter((o) => o.id !== 'default').map((o) => new Option(o.label, o.id)));
    clickOut.value = outs.some((o) => o.id === keep) ? keep : '';
    clickOut.hidden = !outs.length;
  }
  clickOut.addEventListener('change', () => {
    clickSink = clickOut.value;
    try {
      localStorage.setItem(OUTPUT_KEY, clickOut.value);
    } catch {}
    metronome?.configure({ sink: clickOut.value });
  });
  clickBtn.addEventListener('click', () => {
    const next = !v()['tempo.click'];
    settings.set('tempo.click', next);
    if (next) void fillOutputs();
    sync();
  });
  beatTools.append(
    nudgeBtn('beat-nudge-back', '−', 'Nudge the beat later', -1),
    syncBtn,
    nudgeBtn('beat-nudge-fwd', '+', 'Nudge the beat earlier', 1),
    clickBtn,
    clickOut,
  );
  clickOut.hidden = true;
  // Phrase counter: 16 steps (four bars of four), the current one lit.
  const phrase = el('div', 'ls-phrase');
  phrase.id = 'phrase-counter';
  phrase.setAttribute('role', 'img');
  const phraseSteps = Array.from({ length: 16 }, (_, i) => {
    const step = el('span', 'ls-phrase-step' + (i % 4 === 0 ? ' bar' : ''));
    phrase.append(step);
    return step;
  });
  let phraseShown = -1;
  tempoRow.append(tapBtn, bpmOut, detectBtn, beatLight, autoBtn, beatTools, phrase, detectInfo);
  function tap() {
    const now = performance.now();
    const result = tapTempo(taps, now);
    taps = result.taps;
    anchor = now;
    lastBeat = 0;
    metronome?.resync();
    if (result.bpm) {
      settings.set('tempo.bpm', result.bpm);
      // A tapped tempo is a deliberate override of automatic detection.
      if (v()['tempo.detect']) settings.set('tempo.detect', false);
    }
  }
  // Another tempo goes on from the beat it is at. Counted from the anchor alone, the
  // beat would jump by more the longer the studio runs.
  let anchorBpm = v()['tempo.bpm'];
  function followTempo(now = performance.now()) {
    const bpm = v()['tempo.bpm'];
    if (bpm === anchorBpm) return;
    anchor = now - ((now - anchor) * anchorBpm) / bpm;
    anchorBpm = bpm;
  }
  // Automatic tempo: line the beat light and autopilot up with a detected beat.
  function alignBeat(beatAtMs) {
    if (!Number.isFinite(beatAtMs)) return;
    const beatMs = 60000 / v()['tempo.bpm'];
    const shift = (((beatAtMs - anchor) % beatMs) + beatMs) % beatMs;
    // Nudge gently so the beat count never jumps backwards.
    anchor += shift > beatMs / 2 ? shift - beatMs : shift;
  }
  function autopilotFade(beatMs) {
    const f = v()['tempo.fade'];
    if (f === 'show') return showFade();
    if (f === 'beat') return beatMs / 1000;
    if (f === 'bar') return (beatMs * 4) / 1000;
    return 0;
  }
  function tickTempo(now) {
    const values = v();
    const beatMs = 60000 / values['tempo.bpm'];
    followTempo(now);
    if (nudging) {
      anchor = nudgeAnchor(anchor, nudging, now - nudgeAt);
      nudgeAt = now;
    }
    if (values['tempo.click']) {
      metronome ??= createMetronome();
      metronome.configure({ sink: clickSink, pan: values['tempo.clickPan'], level: values['tempo.clickLevel'] });
      metronome.tick(now, anchor, beatMs, values['tempo.beatsPerBar'] || 4);
    } else if (metronome?.running) metronome.stop();
    const beat = Math.floor((now - anchor) / beatMs);
    const phase = ((now - anchor) % beatMs) / beatMs;
    beatLight.classList.toggle('on', phase < 0.18);
    // The Tap button flashes in tempo too, so the beat is where your finger is.
    tapBtn.classList.toggle('on-beat', phase < 0.18);
    const perBar = values['tempo.beatsPerBar'] || 4;
    const steps = perBar * 4;
    const step = ((beat % steps) + steps) % steps;
    if (step !== phraseShown) {
      phraseShown = step;
      phraseSteps.forEach((n, i) => {
        n.hidden = i >= steps;
        n.classList.toggle('bar', i % perBar === 0);
        n.classList.toggle('on', i === step);
      });
      phrase.setAttribute('aria-label', 'Bar ' + (Math.floor(step / perBar) + 1) + ' of 4, beat ' + ((step % perBar) + 1));
      phrase.dataset.step = step + 1;
    }
    if (beat === lastBeat) return;
    lastBeat = beat;
    const every = Number(values['tempo.beats']);
    if (!values['tempo.autopilot'] || beat <= 0 || !getInfo().playing) return;
    const fade = autopilotStep(beat, every, autopilotFade(beatMs), beatMs, values['tempo.land']);
    if (fade === null) return;
    newLook(fade);
  }
  /** The next look, chosen the way autopilot chooses. */
  function newLook(fade) {
    const values = v();
    try {
      const mode = values['tempo.mode'];
      if (mode === 'cue') actions.nextCue(fade);
      else if (mode === 'random') actions.randomScene(fade);
      else actions.stepScene(1, fade);
    } catch (e) {
      notify('Autopilot: ' + e.message);
    }
  }
  const sceneRow = el('div', 'ls-scene-buttons');
  const sceneButton = (id, label, ico, action) => {
    const b = button(label, ico, () => run(action));
    b.id = id;
    return b;
  };
  sceneRow.append(
    sceneButton('scene-prev', 'Previous scene', 'prev', 'prevScene'),
    sceneButton('scene-random', 'Random scene', 'shuffle', 'randomScene'),
    sceneButton('scene-next', 'Next scene', 'next', 'nextScene'),
    button('Keyboard shortcuts', 'keyboard', () => showHelp()),
    button('Settings', 'gear', () => (location.hash = 'settings')),
  );
  const stripHead = el('div', 'audio-heading');
  const stripTitle = el('label');
  stripTitle.innerHTML = icon('controls') + ' Master';
  stripHead.append(stripTitle, sceneRow);
  strip.append(stripHead, speedRow, dimRow, tempoRow);
  document.querySelector('.inspector')?.append(strip);

  // ── Present on this screen ─────────────────────────────────────────────
  const layer = el('div', 'ls-present');
  layer.id = 'present-layer';
  layer.hidden = true;
  layer.tabIndex = -1;
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-label', 'Presenting the program');
  const presentCanvas = el('canvas', 'ls-present-canvas');
  const mappedHost = el('div', 'ls-present-mapped');
  const mappedCanvas = el('canvas');
  mappedHost.append(mappedCanvas);
  let mapped = null;
  const hud = el('div', 'ls-hud');
  const info = el('div', 'ls-hud-info');
  const infoName = el('strong');
  const infoCue = el('span');
  info.append(infoName, infoCue);
  const hudPlay = button('Pause or resume', 'pause', () => run('togglePlay'));
  const hudBlack = button('Blackout', 'black', () => run('blackout'));
  const hudFade = button('Fade to black', 'fade', () => run('fadeBlack'));
  const hudFreeze = button('Freeze frame', 'freeze', () => run('freeze'));
  const hudSpeed = el('output', 'ls-hud-speed');
  const hudControls = el('div', 'ls-hud-buttons');
  hudControls.append(
    button('Back to previous cue', 'prev', () => run('prevCue')),
    button('Go: next cue', 'play', () => run('nextCue')),
    button('Cut to next cue', 'next', () => run('cutCue')),
    el('span', 'ls-hud-sep'),
    button('Previous scene', 'up', () => run('prevScene')),
    button('Random scene', 'shuffle', () => run('randomScene')),
    button('Next scene', 'down', () => run('nextScene')),
    el('span', 'ls-hud-sep'),
    hudPlay,
    hudFreeze,
    hudFade,
    hudBlack,
    el('span', 'ls-hud-sep'),
    button('Slower', 'minus', () => run('speedDown')),
    hudSpeed,
    button('Faster', 'plus', () => run('speedUp')),
    el('span', 'ls-hud-sep'),
    button('Keyboard shortcuts', 'keyboard', () => showHelp()),
    button('Stop presenting (Esc)', 'close', () => stopPresent()),
  );
  hud.append(info, hudControls);
  layer.append(presentCanvas, mappedHost, hud);
  document.body.append(layer);
  let presenting = false,
    idleTimer = 0;
  function wake() {
    layer.classList.remove('ls-idle');
    clearTimeout(idleTimer);
    const s = v()['present.hudSeconds'];
    if (s > 0) idleTimer = setTimeout(() => layer.classList.add('ls-idle'), s * 1000);
  }
  on(layer, 'pointermove', wake);
  on(layer, 'pointerdown', wake);
  on(layer, 'dblclick', (e) => {
    if (!exhibiting && (e.target === presentCanvas || e.target.closest('.ls-present-mapped'))) stopPresent();
  });
  // For kiosks: the program alone, without buttons. Holding Esc for two seconds ends it.
  let exhibiting = false,
    filling = false,
    escTimer = 0;
  async function exhibit(inWindow = false) {
    if (!presenting) await present(inWindow);
    exhibiting = true;
    filling = inWindow;
    layer.classList.add('ls-exhibit');
  }
  on(window, 'keyup', (e) => e.key === 'Escape' && clearTimeout(escTimer));
  async function present(inWindow = false) {
    if (presenting) return stopPresent();
    presenting = true;
    layer.hidden = false;
    document.documentElement.classList.add('ls-presenting');
    layer.classList.toggle('ls-hide-cursor', v()['present.hideCursor']);
    layer.focus({ preventScroll: true });
    wake();
    sync();
    if (!inWindow && v()['present.fullscreen'] && document.fullscreenEnabled !== false) {
      try {
        await layer.requestFullscreen({ navigationUI: 'hide' });
        // Escape may have ended the presentation before fullscreen finished entering.
        if (!presenting && document.fullscreenElement === layer) document.exitFullscreen().catch(() => {});
      } catch {
        notify('Fullscreen was refused, so the program fills this window. Press Esc to return.');
      }
    }
    renderPresent();
  }
  function stopPresent() {
    if (!presenting) return;
    presenting = false;
    exhibiting = filling = false;
    layer.classList.remove('ls-exhibit');
    layer.hidden = true;
    document.documentElement.classList.remove('ls-presenting');
    clearTimeout(idleTimer);
    if (document.fullscreenElement === layer) document.exitFullscreen().catch(() => {});
    mapped?.dispose();
    mapped = null;
  }
  on(document, 'fullscreenchange', () => {
    if (presenting && !exhibiting && v()['present.fullscreen'] && document.fullscreenElement !== layer) stopPresent();
  });
  let mapCache = null,
    mapAge = 0;
  function mapping() {
    const now = performance.now();
    if (!mapCache || now - mapAge > 400) {
      mapCache = getMapping();
      mapAge = now;
    }
    return mapCache;
  }
  const presentCtx = stageContext(presentCanvas);
  function renderPresent() {
    if (!presenting) return;
    const values = v();
    const width = layer.clientWidth,
      height = layer.clientHeight,
      dpr = window.devicePixelRatio || 1;
    if (!width || !height || !program.width) return;
    const useMap = values['present.source'] === 'mapped';
    presentCanvas.hidden = useMap;
    mappedHost.hidden = !useMap;
    layer.style.background = values['present.background'];
    if (useMap) {
      dropHdr(presentCanvas);
      const conf = mapping();
      const out = conf?.outputs?.[conf.selected];
      if (!out) return;
      mapped ||= createMappedOutput(mappedCanvas);
      mapped.render(program, out, { width, height, dpr, grid: conf.grid, blackout: getInfo().blackout, ...getStage() });
      return;
    }
    const pw = Math.round(width * dpr),
      ph = Math.round(height * dpr);
    if (presentCanvas.width !== pw || presentCanvas.height !== ph) {
      presentCanvas.width = pw;
      presentCanvas.height = ph;
    }
    presentCtx.fillStyle = values['present.background'];
    presentCtx.fillRect(0, 0, pw, ph);
    const [x, y, w, h] = fitRect(program.width, program.height, pw, ph, filling ? 'cover' : values['present.fit']);
    presentCtx.drawImage(program, x, y, w, h);
    presentHdr(presentCanvas);
  }

  // ── Floating preview (picture in picture) ──────────────────────────────
  let pip = null;
  async function togglePip() {
    if (pip) return closePip();
    try {
      if (window.documentPictureInPicture) {
        const win = await window.documentPictureInPicture.requestWindow({ width: 480, height: 270 });
        const canvas = win.document.createElement('canvas');
        win.document.title = 'Eidolarium preview';
        win.document.body.style.cssText = 'margin:0;background:#000;overflow:hidden';
        canvas.style.cssText = 'width:100vw;height:100vh;display:block;object-fit:contain';
        win.document.body.append(canvas);
        pip = { win, canvas, ctx: canvas.getContext('2d', { alpha: false }), last: 0 };
        win.addEventListener('pagehide', () => {
          if (pip?.win === win) pip = null;
          sync();
        });
      } else {
        const video = el('video');
        video.muted = true;
        video.playsInline = true;
        video.srcObject = program.captureStream(30);
        await video.play();
        await video.requestPictureInPicture();
        pip = { video };
        video.addEventListener('leavepictureinpicture', () => {
          video.srcObject?.getTracks().forEach((t) => t.stop());
          if (pip?.video === video) pip = null;
          sync();
        });
      }
    } catch (e) {
      pip = null;
      notify('Floating preview is unavailable here. ' + (e?.message || ''));
    }
    sync();
  }
  function closePip() {
    if (pip?.win) pip.win.close();
    if (pip?.video) document.exitPictureInPicture?.().catch(() => {});
    pip = null;
    sync();
  }
  function renderPip(now) {
    if (!pip?.win || now - pip.last < 33) return;
    pip.last = now;
    const { canvas, ctx } = pip;
    if (canvas.width !== program.width || canvas.height !== program.height) {
      canvas.width = program.width;
      canvas.height = program.height;
    }
    ctx.drawImage(program, 0, 0);
  }

  // ── Mini monitor on other pages ────────────────────────────────────────
  const mini = el('div', 'ls-mini');
  mini.id = 'mini-monitor';
  mini.hidden = true;
  const miniCanvas = el('canvas');
  const miniCtx = miniCanvas.getContext('2d', { alpha: false });
  const miniBar = el('div', 'ls-mini-bar');
  const miniName = el('span');
  miniBar.append(
    miniName,
    button('Go to Live stage', 'stage', () => (location.hash = 'stage')),
    button('Present on this screen', 'present', () => present()),
    button('Hide mini monitor', 'close', () => settings.set('ui.miniMonitor', false)),
  );
  mini.append(miniCanvas, miniBar);
  document.body.append(mini);
  let miniLast = 0;
  function miniVisible() {
    const page = location.hash.slice(1) || 'stage';
    return v()['ui.miniMonitor'] && !presenting && page !== 'stage' && page !== 'settings';
  }
  function renderMini(now) {
    const show = miniVisible();
    if (mini.hidden === show) mini.hidden = !show;
    if (!show || now - miniLast < 50 || !program.width) return;
    miniLast = now;
    const w = v()['ui.miniSize'],
      h = Math.round((w * program.height) / program.width);
    if (miniCanvas.width !== w || miniCanvas.height !== h) {
      miniCanvas.width = w;
      miniCanvas.height = h;
    }
    miniCtx.drawImage(program, 0, 0, w, h);
    const name = getInfo().scene;
    if (miniName.textContent !== name) miniName.textContent = name;
  }

  // ── Projector window placement ─────────────────────────────────────────
  let screens = null;
  async function detectDisplays(prompt = true) {
    if (!('getScreenDetails' in window)) {
      if (prompt) notify('This browser cannot list displays. Drag the output window to the projector instead.');
      return [];
    }
    try {
      if (!prompt) {
        const state = await navigator.permissions.query({ name: 'window-management' });
        if (state.state !== 'granted') return [];
      }
      screens = await window.getScreenDetails();
      screens.addEventListener?.('screenschange', () => settingsPageRefresh?.());
      return listDisplays();
    } catch (e) {
      if (prompt) notify('Display access was not granted. ' + (e?.message || ''));
      return [];
    }
  }
  const displayId = (s) => [s.label || 'Display', s.left, s.top, s.width, s.height].join('|');
  function listDisplays() {
    return (screens?.screens || []).map((s, i) => ({
      id: displayId(s),
      label:
        (s.label || 'Display ' + (i + 1)) +
        ' · ' + s.width + ' × ' + s.height +
        (s.isPrimary ? ' · primary' : '') +
        (s === screens.currentScreen ? ' · this screen' : ''),
    }));
  }
  function windowFeatures() {
    const values = v();
    let w = values['output.width'],
      h = values['output.height'],
      pos = '';
    const target = screens?.screens.find((s) => displayId(s) === values['output.display']);
    if (target) {
      if (values['output.coverDisplay']) {
        w = target.availWidth;
        h = target.availHeight;
      }
      pos = ',left=' + target.availLeft + ',top=' + target.availTop;
    }
    return 'popup,width=' + Math.round(w) + ',height=' + Math.round(h) + pos;
  }
  detectDisplays(false);
  let settingsPageRefresh = null;

  // ── Keyboard ───────────────────────────────────────────────────────────
  const handlers = {
    togglePlay: actions.togglePlay,
    blackout: actions.blackout,
    fadeBlack: toggleFadeBlack,
    freeze: toggleFreeze,
    present: () => present(),
    openOutput: actions.openOutput,
    pip: () => togglePip(),
    miniMonitor: () => settings.set('ui.miniMonitor', !v()['ui.miniMonitor']),
    nextCue: actions.nextCue,
    cutCue: actions.cutCue,
    prevCue: actions.prevCue,
    nextSong: () => actions.stepSong(1),
    prevSong: () => actions.stepSong(-1),
    nextScene: () => actions.stepScene(1),
    prevScene: () => actions.stepScene(-1),
    randomScene: actions.randomScene,
    speedUp: () => settings.set('playback.speed', Math.round((settings.get('playback.speed') + v()['playback.speedStep']) * 100) / 100),
    speedDown: () => settings.set('playback.speed', Math.round((settings.get('playback.speed') - v()['playback.speedStep']) * 100) / 100),
    speedReset: () => settings.set('playback.speed', 1),
    dimUp: () => settings.set('look.dimmer', Math.round(settings.get('look.dimmer') * 100 + v()['playback.dimStep']) / 100),
    dimDown: () => settings.set('look.dimmer', Math.round(settings.get('look.dimmer') * 100 - v()['playback.dimStep']) / 100),
    tap,
    autopilot: () => {
      const next = !v()['tempo.autopilot'];
      settings.set('tempo.autopilot', next);
      if (next) {
        anchor = performance.now();
        lastBeat = 0;
      }
      notify(next ? 'Autopilot on: changing every ' + v()['tempo.beats'] + ' beats.' : 'Autopilot off.');
    },
    still: actions.still,
    record: actions.record,
    settings: () => (location.hash = 'settings'),
    help: () => showHelp(),
    ...extraHandlers,
  };
  function run(id) {
    try {
      handlers[id]?.();
    } catch (e) {
      notify(e.message);
    }
    sync();
    if (presenting) wake();
  }
  on(window, 'keydown', (e) => {
    if (e.key === 'Escape') {
      if (!help.hidden) return hideHelp();
      if (exhibiting) {
        if (!e.repeat) escTimer = setTimeout(stopPresent, 2000);
        return;
      }
      if (presenting) return stopPresent();
      // Esc hands the keyboard back to the shortcuts from a focused control.
      if (e.target?.closest?.('input[type=range],input[type=checkbox],button,select')) e.target.blur();
    }
    const values = v();
    if (!values['keys.enabled'] || e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target;
    if (typingTarget(t)) return;
    // Sliders, switches and buttons keep the keys they use themselves; every other
    // shortcut (blackout included) still works while one of them has focus.
    if (t.closest?.('input[type=range]') && SLIDER_KEYS.has(e.code)) return;
    if (t.closest?.('button,a,summary,input[type=checkbox],input[type=radio]') && (e.code === 'Space' || e.code === 'Enter'))
      return;
    const code = eventCode(e);
    if (values['keys.cueNumbers'] && /^Digit[1-9]$/.test(code)) {
      e.preventDefault();
      try {
        actions.takeCue(Number(code.slice(5)) - 1);
      } catch (err) {
        notify(err.message);
      }
      if (presenting) wake();
      return;
    }
    const match = ACTIONS.find(([id]) => values['keys.' + id] === code);
    if (!match) return;
    e.preventDefault();
    run(match[0]);
  });

  // ── Shortcut help ──────────────────────────────────────────────────────
  // A modal <dialog>: focus stays inside while it is open and returns to where
  // it was when it closes.
  const help = el('dialog', 'ls-help');
  help.hidden = true;
  help.setAttribute('aria-label', 'Keyboard shortcuts');
  on(help, 'close', () => (help.hidden = true));
  function showHelp() {
    const values = v();
    const box = el('div', 'ls-help-box');
    const head = el('div', 'ls-help-head');
    head.append(el('h2', null, 'Keyboard shortcuts'), button('Close', 'close', hideHelp));
    const list = el('dl');
    for (const [id, label] of ACTIONS) {
      if (!values['keys.' + id]) continue;
      list.append(el('dt', null, keyLabel(values['keys.' + id])), el('dd', null, label));
    }
    if (values['keys.cueNumbers']) list.append(el('dt', null, '1 – 9'), el('dd', null, 'Take that cue'));
    list.append(el('dt', null, 'Esc'), el('dd', null, 'Stop presenting'));
    const edit = el('button', 'secondary', 'Change shortcuts');
    edit.type = 'button';
    edit.onclick = () => {
      hideHelp();
      stopPresent();
      location.hash = 'settings';
      requestAnimationFrame(() => document.getElementById('settings-keys')?.scrollIntoView());
    };
    box.append(head, list, edit);
    help.replaceChildren(box);
    help.hidden = false;
    const host = presenting ? layer : document.body;
    if (help.parentNode !== host) {
      if (help.open) help.close();
      host.append(help);
    }
    if (!help.open) help.showModal?.();
    box.querySelector('button')?.focus();
  }
  function hideHelp() {
    help.hidden = true;
    if (help.open) help.close();
  }
  on(help, 'click', (e) => {
    if (e.target === help) hideHelp();
  });

  // ── State reflection ───────────────────────────────────────────────────
  function shortcutFor(id) {
    const values = v();
    const code = values['keys.' + id];
    return values['keys.enabled'] && code ? ' (' + keyLabel(code) + ')' : '';
  }
  function sync() {
    const values = v();
    // The sliders show what is set, not where an LFO has it at the moment.
    const s = settings.get('playback.speed');
    const speedText = (Math.round(s * 100) / 100).toFixed(2).replace(/0$/, '') + '×';
    speed.value = s;
    speed.style.setProperty('--value', ((s - 0.1) / 3.9) * 100 + '%');
    speedOut.textContent = hudSpeed.textContent = speedText;
    bpmOut.textContent = (Math.round(values['tempo.bpm'] * 10) / 10) + ' BPM';
    autoBtn.setAttribute('aria-pressed', String(values['tempo.autopilot']));
    clickBtn.setAttribute('aria-pressed', String(!!values['tempo.click']));
    if (!values['tempo.click']) clickOut.hidden = true;
    detectBtn.disabled = !audioTempoActive(values['tempo.source'], true);
    detectBtn.setAttribute('aria-pressed', String(audioTempoActive(values['tempo.source'], values['tempo.detect'])));
    tapBtn.title = 'Tap tempo' + shortcutFor('tap');
    autoBtn.title = 'Change scenes on the beat' + shortcutFor('autopilot');
    const d = Math.round(settings.get('look.dimmer') * 100);
    dim.value = d;
    dim.style.setProperty('--value', d + '%');
    dimOut.textContent = d + '%';
    const fading = fade.to === 0;
    for (const b of [fadeBtn, hudFade]) {
      b.setAttribute('aria-pressed', String(fading));
      b.title = fading ? 'Fade back up' : 'Fade to black';
    }
    for (const b of [freezeBtn, hudFreeze]) b.setAttribute('aria-pressed', String(frozen));
    pipBtn.setAttribute('aria-pressed', String(!!pip));
    miniToggle.setAttribute('aria-pressed', String(values['ui.miniMonitor']));
    const state = getInfo();
    hudPlay.innerHTML = icon(state.playing ? 'pause' : 'play');
    hudBlack.setAttribute('aria-pressed', String(state.blackout));
    info.hidden = !values['present.showInfo'];
    infoName.textContent = state.scene;
    infoCue.textContent = state.cue;
    layer.classList.toggle('ls-hide-cursor', values['present.hideCursor']);
    // The accent is the theme's own until somebody picks another.
    const rootStyle = document.documentElement.style, accent = values['ui.accent'];
    if (accent === ITEMS.get('ui.accent').default) for (const name of ['--accent', '--accent-ink']) rootStyle.removeProperty(name);
    else {
      rootStyle.setProperty('--accent', accent);
      rootStyle.setProperty('--accent-ink', inkOn(accent));
    }
    mini.dataset.corner = values['ui.miniCorner'];
    mini.style.width = values['ui.miniSize'] + 'px';
    const shortcut = shortcutFor;
    presentBtn.title = 'Present on this screen' + shortcut('present');
    pipBtn.title = 'Floating preview window' + shortcut('pip');
    freezeBtn.title = (frozen ? 'Unfreeze' : 'Freeze frame') + shortcut('freeze');
    fadeBtn.title = (fading ? 'Fade back up' : 'Fade to black') + shortcut('fadeBlack');
  }
  disposers.push(
    settings.subscribe((keys) => {
      if (keys.includes('tempo.bpm')) followTempo();
      if (keys.some((k) => k.startsWith('look.') || k.startsWith('present.'))) invalidate();
      sync();
      if (presenting && keys.includes('present.hudSeconds')) wake();
    }),
  );
  let infoAge = 0;
  sync();

  return {
    newLook,
    // The auto tempo detector's reading and its half/double alternatives.
    tempoInfo(text) {
      if (detectInfo.textContent !== text) detectInfo.textContent = text;
      detectInfo.hidden = !text;
    },
    postProcess,
    shouldRender,
    renderOutputs(now = performance.now()) {
      tickTempo(now);
      renderPresent();
      renderPip(now);
      renderMini(now);
      if (presenting && now - infoAge > 250) {
        infoAge = now;
        const state = getInfo();
        if (infoName.textContent !== state.scene) infoName.textContent = state.scene;
        if (infoCue.textContent !== state.cue) infoCue.textContent = state.cue;
      }
    },
    speed: () => v()['playback.speed'],
    // Runs a shortcut action by id (gamepad and other control surfaces).
    run,
    // Beat position for scenes, shaders and quantised cues.
    beatInfo: (now = performance.now()) => beatInfo(v()['tempo.bpm'], anchor, now + (v()['tempo.lead'] || 0), v()['tempo.beatsPerBar'] || 4),
    // External clocks (MIDI clock) place beat `beats` at `now` without resetting the count.
    syncBeat(now, beats) {
      anchor = now - beats * (60000 / v()['tempo.bpm']);
    },
    // Link and Pro DJ Link report the beat many times a second: small differences
    // are eased out so the beat light and LFOs do not jitter, large ones snap.
    followBeat(now, beats) {
      const target = now - beats * (60000 / v()['tempo.bpm']),
        diff = target - anchor;
      anchor += Math.abs(diff) > 40 ? diff : diff * 0.3;
    },
    get frozen() {
      return frozen;
    },
    get presenting() {
      return presenting;
    },
    fadeLevel: () => fadeLevel(),
    get fadedOut() {
      return fade.to < 0.5;
    },
    get fading() {
      return fade.level !== fade.to;
    },
    alignBeat,
    present,
    exhibit,
    stopPresent,
    togglePip,
    toggleFreeze,
    toggleFadeBlack,
    sync,
    windowFeatures,
    detectDisplays,
    listDisplays,
    onDisplaysChanged(fn) {
      settingsPageRefresh = fn;
    },
    showHelp,
    dispose() {
      stopPresent();
      closePip();
      for (const d of disposers) d();
      layer.remove();
      mini.remove();
      help.remove();
    },
  };
}
