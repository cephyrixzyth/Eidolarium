// Cue timeline: every cue as a block whose width is its hold time, a playhead
// for the running cue, and an optional song waveform underneath for lining
// cues up with music. Click to locate, double-click to take a cue from its
// start, drag a block's right edge to change its hold.

import { cueSpan } from './show-flow.js';
import { createTimelineLanes } from './timeline-lanes.js';
import { analysisCsv } from './track-analysis.js';

export function cueStarts(cues) {
  const starts = [];
  let t = 0;
  cues.forEach((_, i) => {
    starts.push(t);
    t += cueSpan(cues, i);
  });
  return { starts, total: t };
}

// Peak envelope (0–1) of a mono sample array in `columns` buckets.
export function peaks(samples, columns) {
  const out = new Float32Array(columns);
  const per = samples.length / columns;
  for (let c = 0; c < columns; c++) {
    let max = 0;
    const end = Math.min(samples.length, Math.floor((c + 1) * per));
    for (let i = Math.floor(c * per); i < end; i++) max = Math.max(max, Math.abs(samples[i]));
    out[c] = max;
  }
  return out;
}

export function formatTime(s) {
  const m = Math.floor(s / 60),
    sec = Math.floor(s % 60);
  return m + ':' + String(sec).padStart(2, '0');
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function mountCueTimeline(host, { cues, position, inner = () => [], cueName, locate, take, setSeconds, notify, liveValue, changed, download, playSong, cutCues, split }) {
  host.classList.add('cue-timeline');
  const head = el('div', 'ct-head');
  const title = el('strong', null, 'Timeline');
  const readout = el('span', 'ct-time');
  const zoomLabel = el('label', 'ct-zoom', 'Zoom ');
  const zoom = el('input');
  Object.assign(zoom, { type: 'range', min: 2, max: 60, step: 1, value: 8 });
  zoom.setAttribute('aria-label', 'Timeline zoom, pixels per second');
  zoomLabel.append(zoom);
  const songBtn = el('button', 'secondary', 'Line up with a song…');
  songBtn.type = 'button';
  songBtn.title = 'Draw a song under the cues to place them on the music. The song is not played or saved.';
  const whole = el('button', 'secondary', 'Whole show');
  whole.type = 'button';
  whole.id = 'timeline-whole';
  whole.title = 'Fit every cue into view';
  whole.setAttribute('aria-pressed', 'false');
  const songInput = el('input');
  Object.assign(songInput, { type: 'file', accept: 'audio/*', hidden: true });
  const clearSong = el('button', 'text-button', 'Remove song');
  clearSong.type = 'button';
  clearSong.hidden = true;
  const cut = el('button', 'secondary', 'Cut here');
  cut.type = 'button';
  cut.id = 'timeline-cut';
  cut.title = 'Cut the cue in two at the playhead, or where you last clicked. The picture goes on as if nothing happened.';
  cut.onclick = () => split(showTime() ?? cursor);
  head.append(title, readout, zoomLabel, whole, cut, songBtn, songInput, clearSong);
  const songTools = el('div', 'ct-lanes');
  songTools.id = 'song-tools';
  songTools.hidden = true;
  const laneTools = el('div', 'ct-lanes');
  // The canvas covers only the visible part of the timeline and redraws as it
  // scrolls; a spacer gives the scroll width. A canvas as wide as a whole show
  // (an hour at the default zoom is 28,800 px, twice that on a HiDPI screen)
  // goes past the browser's canvas size limit and draws nothing.
  const scroller = el('div', 'ct-scroll');
  const spacer = el('div', 'ct-spacer');
  const canvas = el('canvas', 'ct-canvas');
  canvas.height = 76;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Cue timeline');
  scroller.append(canvas, spacer);
  scroller.addEventListener('scroll', () => draw(), { passive: true });
  const hint = el('p', 'ct-hint', 'Click to jump to that moment · double-click a cue to take it · drag a cue’s right edge to change its hold · double-click the ruler to add a marker');
  host.append(head, songTools, scroller, laneTools, hint);

  let song = null,
    songName = '',
    drag = null,
    hover = -1,
    raf = 0;
  let fit = false,
    cursor = 0; // where the last click was, for adding things while the list is stopped
  const pps = () => (fit ? Math.max(0.05, ((scroller.clientWidth || 600) - 44) / spanOf()) : zoom.valueAsNumber);
  const spanOf = () => Math.max(cueStarts(cues()).total, song?.duration || 0, 10);
  const lanes = createTimelineLanes(laneTools, {
    cues,
    playhead: () => showTime() ?? cursor,
    liveValue,
    changed,
    notify,
    snapTimes: () => [...cueStarts(cues()).starts, ...(song?.analysis?.beats || [])],
  });
  const showTime = () => {
    const p = position();
    const c = cues()[p.index];
    return c && cueSpan(cues(), p.index) ? cueStarts(cues()).starts[p.index] + Math.min(p.elapsed, c.seconds) : null;
  };
  whole.onclick = () => {
    fit = !fit;
    whole.setAttribute('aria-pressed', String(fit));
    draw();
  };
  const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  songBtn.onclick = () => songInput.click();
  songInput.onchange = async () => {
    const file = songInput.files[0];
    songInput.value = '';
    if (!file) return;
    try {
      const ctx = new OfflineAudioContext(1, 1, 22050);
      const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
      song = { samples: buffer.getChannelData(0), rate: buffer.sampleRate, duration: buffer.duration };
      songName = file.name;
      song.file = file;
      renderSong();
      clearSong.hidden = false;
      draw();
    } catch {
      notify('The browser could not decode that audio file.');
    }
  };
  // What can be done with a loaded song: analyse it, mark or cut the show by it, play it.
  function renderSong(progress = null) {
    songTools.hidden = !song;
    if (!song) return songTools.replaceChildren();
    const b = (text, title, run) => {
      const n = el('button', 'secondary', text);
      n.type = 'button';
      n.title = title;
      n.onclick = run;
      return n;
    };
    const a = song.analysis;
    const parts = [];
    if (progress !== null) parts.push(el('span', null, 'Analysing the song: ' + Math.round(progress * 100) + '%'));
    else if (!a) parts.push(b('Find beats and sections', 'Reads the tempo, the bars and where the music changes', analyse));
    else {
      parts.push(el('span', null, (a.bpm ? a.bpm + ' BPM · ' + a.bars.length + ' bars · ' : 'No steady beat found · ') + a.sections.length + (a.sections.length === 1 ? ' section' : ' sections')));
      parts.push(
        b('Mark the sections', 'Adds a timeline marker where each section starts', () => {
          const total = cueStarts(cues()).total;
          const inside = a.sections.filter((s) => s.time < total);
          if (!inside.length) return notify('Add a cue first, long enough for the song.');
          for (const s of inside) lanes.mark(s.time, s.name);
          changed();
          lanes.render();
          notify('Marked ' + inside.length + ' of ' + a.sections.length + ' sections.' + (inside.length < a.sections.length ? ' The cue list is shorter than the song.' : ''));
        }),
        b('Make a cue per section', 'Replaces the cue list. Undo brings the old one back.', () => cutCues(a.sections.map(({ time, name }) => ({ time, name })), song.duration, songName)),
        b('Save CSV', 'Sections, bars and beats with their times', () => download(new Blob([analysisCsv(a, true)], { type: 'text/csv' }), songName.replace(/\.[^.]+$/, '') + ' beats.csv')),
        b('Save JSON', 'The same as JSON', () => download(new Blob([JSON.stringify({ song: songName, ...a }, null, 1)], { type: 'application/json' }), songName.replace(/\.[^.]+$/, '') + ' beats.json')),
      );
    }
    parts.push(b('Play it with the show', 'Puts the song on cue 1 and lets it play on under the cues after it', () => playSong(song.file)));
    songTools.replaceChildren(...parts);
  }
  function analyse() {
    const mine = song;
    renderSong(0);
    const worker = new Worker(new URL('./track-worker.js', import.meta.url), { type: 'module' });
    const end = (error) => {
      worker.terminate();
      if (error) notify('The song could not be analysed: ' + error);
      if (song === mine) renderSong();
      draw();
    };
    worker.onmessage = ({ data }) => {
      if (song !== mine) return end();
      if (data.progress !== undefined) return renderSong(data.progress);
      if (data.result) mine.analysis = data.result;
      end(data.error);
    };
    worker.onerror = (e) => end(e.message);
    worker.postMessage({ samples: mine.samples, rate: mine.rate });
  }
  clearSong.onclick = () => {
    song = null;
    renderSong();
    clearSong.hidden = true;
    draw();
  };
  zoom.oninput = () => draw();

  function layout() {
    const list = cues();
    const { starts, total } = cueStarts(list);
    const span = Math.max(total, song?.duration || 0, 10);
    const view = Math.max(1, scroller.clientWidth || 600);
    const width = Math.max(view, Math.ceil(span * pps()) + 40);
    return { list, starts, total, width, view };
  }
  function draw() {
    const { list, starts, total, width, view } = layout();
    const dpr = window.devicePixelRatio || 1;
    if (spacer.style.width !== width + 'px') spacer.style.width = width + 'px';
    const tall = 76 + lanes.height;
    if (canvas.width !== Math.round(view * dpr) || canvas.height !== Math.round(tall * dpr)) {
      canvas.width = Math.round(view * dpr);
      canvas.style.width = view + 'px';
      canvas.height = Math.round(tall * dpr);
      canvas.style.height = tall + 'px';
    }
    const left = scroller.scrollLeft || 0;
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, -left * dpr, 0);
    const ink = css('--ink', '#f1f1ec'),
      muted = css('--muted', '#b0b5b6'),
      accent = css('--accent', '#e8ba7c'),
      line = css('--line', '#34393e');
    g.clearRect(left, 0, view, tall);
    const k = pps();
    // Ruler
    g.fillStyle = muted;
    g.font = '10px system-ui, sans-serif';
    const step = k >= 20 ? 5 : k >= 8 ? 10 : k >= 2 ? 30 : ([60, 120, 300, 600, 1800].find((s) => s * k >= 30) ?? 3600);
    for (let s = Math.floor(left / k / (step * 2)) * step * 2; s * k < left + view; s += step) {
      g.fillRect(s * k, 0, 1, s % (step * 2) === 0 ? 8 : 4);
      if (s % (step * 2) === 0) g.fillText(formatTime(s), s * k + 3, 9);
    }
    // Song waveform
    if (song) {
      const cols = Math.ceil(song.duration * k);
      if (song.cols !== cols) Object.assign(song, { cols, env: peaks(song.samples, cols) });
      const env = song.env;
      g.fillStyle = 'rgba(166, 199, 165, 0.35)';
      for (let x = Math.max(0, Math.floor(left)), end = Math.min(cols, Math.ceil(left + view)); x < end; x++) {
        const h = env[x] * 24;
        g.fillRect(x, 64 - h, 1, Math.max(1, h));
      }
      // Bars, or beats when there is room, and the sections found.
      const a = song.analysis;
      if (a) {
        const ticks = k >= 12 ? a.beats : k >= 3 ? a.bars : [];
        g.fillStyle = 'rgba(232, 186, 124, 0.5)';
        for (const t of ticks) if (t * k >= left && t * k <= left + view) g.fillRect(t * k, 62, 1, 6);
        g.fillStyle = accent;
        for (const s of a.sections) if (s.time * k >= left && s.time * k <= left + view) g.fillRect(s.time * k, 50, 1, 18);
      }
      g.fillStyle = muted;
      g.fillText(songName, left + 4, 74);
    }
    // Cue blocks
    list.forEach((c, i) => {
      const span = cueSpan(list, i);
      if (!span) return;
      const x = starts[i] * k,
        w = Math.max(2, span * k);
      if (x > left + view || x + w < left) return;
      const active = i === position().index;
      g.fillStyle = active ? accent : i === hover ? css('--line', '#34393e') : css('--input', '#22262a');
      g.fillRect(x + 1, 14, w - 2, 34);
      g.strokeStyle = line;
      g.strokeRect(x + 0.5, 14.5, w - 1, 33);
      g.fillStyle = active ? css('--accent-ink', '#1d1810') : ink;
      g.save();
      g.beginPath();
      g.rect(x + 2, 14, w - 6, 34);
      g.clip();
      g.font = '11px system-ui, sans-serif';
      g.fillText(i + 1 + '. ' + cueName(i), x + 6, 29);
      g.fillStyle = active ? css('--accent-ink', '#1d1810') : muted;
      g.fillText(c.seconds + ' s' + (c.advance === 'manual' ? ' · waits' : ''), x + 6, 43);
      g.restore();
      // The cues of a nested timeline, as a strip along its foot.
      for (const b of inner(c)) {
        g.fillStyle = b.index % 2 ? 'rgba(166, 199, 165, 0.85)' : 'rgba(166, 199, 165, 0.45)';
        g.fillRect(x + 1 + b.t * k, 45, Math.max(1, b.seconds * k - 1), 3);
      }
      // Resize handle
      g.fillStyle = active ? css('--accent-ink', '#1d1810') : muted;
      g.fillRect(x + w - 4, 24, 2, 14);
    });
    lanes.draw(g, { left, view, k, top: 76, colors: { ink, muted, accent, line } });
    // Playhead
    const p = position();
    if (p.index >= 0 && list[p.index]) {
      const t = starts[p.index] + Math.min(p.elapsed, list[p.index].seconds);
      g.fillStyle = '#ff5d5d';
      g.fillRect(t * k, 10, 2, tall - 16);
      readout.textContent = formatTime(t) + ' / ' + formatTime(total);
    } else readout.textContent = list.length ? 'Stopped · ' + formatTime(total) + ' in all' : '';
  }

  function hit(e) {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left + (scroller.scrollLeft || 0);
    const { list, starts } = layout();
    const t = x / pps();
    let index = -1,
      edge = false;
    list.forEach((c, i) => {
      if (!cueSpan(list, i)) return;
      const end = (starts[i] + c.seconds) * pps();
      if (Math.abs(x - end) <= 6) {
        index = i;
        edge = true;
      } else if (!edge && t >= starts[i] && t < starts[i] + c.seconds) index = i;
    });
    return { t, index, edge, starts };
  }
  const spot = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left + (scroller.scrollLeft || 0), y: e.clientY - r.top, k: pps(), top: 76 };
  };
  canvas.addEventListener('pointermove', (e) => {
    if (lanes.move(e, spot(e))) return draw();
    if (drag) {
      const r = canvas.getBoundingClientRect();
      const seconds = (e.clientX - r.left + (scroller.scrollLeft || 0)) / pps() - drag.start;
      // Whole seconds from afar, tenths once there is room to aim.
      const step = pps() >= 30 ? 10 : 1;
      const next = Math.min(3600, Math.max(1 / step, Math.round(seconds * step) / step));
      if (next !== cues()[drag.index].seconds) setSeconds(drag.index, next, false);
      draw();
      return;
    }
    const h = hit(e);
    canvas.style.cursor = h.edge ? 'ew-resize' : h.index >= 0 ? 'pointer' : 'default';
    if (h.index !== hover) {
      hover = h.index;
      draw();
    }
  });
  canvas.addEventListener('pointerleave', () => {
    hover = -1;
    draw();
  });
  let laneClick = false; // The click that ends a lane drag is not a locate.
  canvas.addEventListener('pointerdown', (e) => {
    laneClick = e.button === 0 && lanes.down(e, spot(e));
    if (laneClick) {
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
      canvas.focus({ preventScroll: true });
      return draw();
    }
    const h = hit(e);
    if (h.edge) {
      drag = { index: h.index, start: h.starts[h.index] };
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
  });
  canvas.addEventListener('pointercancel', () => lanes.up());
  canvas.addEventListener('pointerup', () => {
    if (lanes.up()) return draw();
    if (drag) {
      setSeconds(drag.index, cues()[drag.index].seconds, true);
      drag = null;
      return;
    }
  });
  canvas.addEventListener('click', (e) => {
    if (e.detail > 1 || laneClick) return;
    cursor = spot(e).x / pps();
    if (spot(e).y < 13) return; // The ruler takes markers, by double-click.
    const h = hit(e);
    if (h.edge || h.index < 0) return;
    locate(h.t);
  });
  canvas.addEventListener('dblclick', (e) => {
    if (laneClick) return;
    if (spot(e).y < 13) {
      lanes.putMark(spot(e).x / pps());
      return draw();
    }
    const h = hit(e);
    if (h.index >= 0 && !h.edge) take(h.index);
  });
  canvas.addEventListener('keydown', (e) => {
    if (lanes.key(e)) {
      e.preventDefault();
      return draw();
    }
    const { list } = layout();
    const p = position();
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const i = Math.min(list.length - 1, Math.max(0, (p.index < 0 ? -1 : p.index) + (e.key === 'ArrowRight' ? 1 : -1)));
      if (list[i]) take(i);
    }
  });

  // Redraw only while visible; the playhead moves with the running cue.
  let lastDraw = 0;
  function loop(now = 0) {
    raf = requestAnimationFrame(loop);
    if (host.offsetParent !== null && now - lastDraw > 90) {
      lastDraw = now;
      draw();
    }
  }
  loop();
  return { draw, render: lanes.render, dispose: () => cancelAnimationFrame(raf) };
}
