// Performance benchmark: plays each scene for a few seconds at a chosen program
// size and reports frame rate and frame times, so a show can be checked at 4K
// before the gig. The stats and report are kept free of the DOM for unit tests.

// Frame statistics from frame-to-frame gaps and per-frame work, both in ms.
export function frameStats(gaps, works = []) {
  const g = gaps.filter((x) => Number.isFinite(x) && x > 0);
  if (!g.length) return { frames: 0, fps: 0, p95Ms: 0, worstMs: 0, slow: 0, workMs: 0 };
  const sorted = [...g].sort((a, b) => a - b);
  const sum = g.reduce((a, b) => a + b, 0);
  const w = works.filter((x) => Number.isFinite(x) && x >= 0);
  const round1 = (x) => Math.round(x * 10) / 10;
  return {
    frames: g.length,
    fps: round1((1000 * g.length) / sum),
    p95Ms: round1(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]),
    worstMs: round1(sorted[sorted.length - 1]),
    // Frames that took longer than a 30 fps frame: visible stutter.
    slow: g.filter((x) => x > 1000 / 30 + 1).length,
    workMs: w.length ? round1(w.reduce((a, b) => a + b, 0) / w.length) : 0,
  };
}

// A verdict a person can read at a glance.
export function verdict(stats, targetFps = 60) {
  if (!stats.frames) return 'no frames';
  if (stats.fps >= targetFps * 0.95 && stats.slow === 0) return 'smooth';
  if (stats.fps >= 30 && stats.slow <= stats.frames * 0.02) return 'usable';
  return 'too slow';
}

// Scenes to measure: the cue list's scenes in order (each once), or one per family.
export function pickScenes(mode, { cues = [], catalog = [], sceneById = () => null, limit = 40 }) {
  const out = [],
    seen = new Set();
  const add = (scene) => {
    if (!scene || seen.has(scene.id) || out.length >= limit) return;
    seen.add(scene.id);
    out.push(scene);
  };
  if (mode === 'cues') for (const cue of cues) add(sceneById(cue.scene));
  else {
    const families = new Set();
    for (const scene of catalog) {
      const family = scene.family || scene.kind || 'Other';
      if (families.has(family)) continue;
      families.add(family);
      add(scene);
    }
  }
  return out;
}

const csvCell = (v) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));

export function benchmarkCsv(rows, meta = {}) {
  const head = ['scene', 'family', 'width', 'height', 'fps', 'p95_ms', 'worst_ms', 'slow_frames', 'frames', 'work_ms', 'verdict'];
  const lines = rows.map((r) =>
    [r.name, r.family || '', meta.width || '', meta.height || '', r.fps, r.p95Ms, r.worstMs, r.slow, r.frames, r.workMs, r.verdict]
      .map(csvCell)
      .join(','),
  );
  const notes = Object.entries(meta)
    .filter(([k]) => !['width', 'height'].includes(k))
    .map(([k, v]) => '# ' + k + ': ' + v);
  return [...notes, head.join(','), ...lines].join('\n') + '\n';
}

// Runs the benchmark. `show(scene)` puts a scene on the program at once;
// `listen(fn)` calls fn(gapMs, workMs) every frame and returns a stop function.
export async function runBenchmark(scenes, { show, listen, seconds = 4, warmup = 1, targetFps = 60, onProgress = () => {}, signal, wait }) {
  const sleep = wait || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const rows = [];
  for (let i = 0; i < scenes.length; i++) {
    if (signal?.aborted) break;
    const scene = scenes[i];
    onProgress(i, scenes.length, scene);
    let failed = '';
    try {
      await show(scene);
    } catch (e) {
      failed = e.message || String(e);
    }
    const gaps = [],
      works = [];
    if (!failed) {
      await sleep(warmup * 1000);
      const stop = listen((gap, work) => {
        gaps.push(gap);
        works.push(work);
      });
      await sleep(seconds * 1000);
      stop();
    }
    const stats = frameStats(gaps, works);
    rows.push({ id: scene.id, name: scene.name || scene.id, family: scene.family || '', ...stats, verdict: failed ? 'failed: ' + failed : verdict(stats, targetFps) });
  }
  onProgress(scenes.length, scenes.length, null);
  return rows;
}

// The Settings panel: program size, which scenes, seconds each, Run and the results.
export function mountBenchmark(content, { run, formats, download }) {
  const make = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids);
    return n;
  };
  const size = make('select', { id: 'benchmark-size' });
  size.append(new Option('Current program size', 'current'), ...formats.map(([id, label]) => new Option(label, id)));
  size.value = formats.some(([id]) => id === 'uhd') ? 'uhd' : 'current';
  const pick = make('select', { id: 'benchmark-scenes' });
  pick.append(new Option("This show's cue list", 'cues'), new Option('One scene of each family', 'families'));
  const seconds = make('input', { id: 'benchmark-seconds', type: 'number', min: 2, max: 30, step: 1, value: 4 });
  const go = make('button', { id: 'benchmark-run', type: 'button', className: 'secondary', textContent: 'Run benchmark' });
  const save = make('button', { id: 'benchmark-csv', type: 'button', className: 'secondary', textContent: 'Save results (CSV)', hidden: true });
  const status = make('p', { id: 'benchmark-status', className: 'st-description' });
  const table = make('table', { id: 'benchmark-results', className: 'benchmark-table', hidden: true });
  const label = (text, control) => make('label', { className: 'benchmark-field' }, text + ' ', control);
  content.append(
    make('div', { className: 'benchmark-controls' }, label('Size', size), label('Scenes', pick), label('Seconds each', seconds), go, save),
    status,
    table,
  );
  let controller = null,
    csv = '';
  go.onclick = async () => {
    if (controller) {
      controller.abort();
      return;
    }
    controller = new AbortController();
    go.textContent = 'Stop';
    save.hidden = true;
    try {
      const result = await run({
        size: size.value,
        mode: pick.value,
        seconds: Math.min(30, Math.max(2, Number(seconds.value) || 4)),
        signal: controller.signal,
        onProgress: (i, n, scene) => {
          status.textContent = scene ? 'Measuring ' + (i + 1) + ' of ' + n + ': ' + (scene.name || scene.id) + '…' : 'Finished.';
        },
      });
      if (!result) return;
      const { rows, meta } = result;
      table.replaceChildren(
        make('thead', {}, make('tr', {}, ...['Scene', 'fps', '95% frame', 'Worst', 'Stutters', 'Result'].map((t) => make('th', { textContent: t })))),
        make(
          'tbody',
          {},
          ...rows.map((r) => {
            const tr = make('tr');
            tr.dataset.verdict = r.verdict.startsWith('failed') ? 'failed' : r.verdict.replace(' ', '-');
            tr.append(...[r.name, r.fps, r.p95Ms + ' ms', r.worstMs + ' ms', r.slow, r.verdict].map((t) => make('td', { textContent: String(t) })));
            return tr;
          }),
        ),
      );
      table.hidden = !rows.length;
      const bad = rows.filter((r) => r.verdict !== 'smooth').length;
      status.textContent =
        meta.width + '×' + meta.height + ', ' + rows.length + ' scene' + (rows.length === 1 ? '' : 's') + ': ' +
        (bad ? bad + ' not smooth. Lower the render scale or the size for those, or pick lighter scenes.' : 'all smooth.') +
        (controller.signal.aborted ? ' Stopped early.' : '');
      csv = benchmarkCsv(rows, meta);
      save.hidden = !rows.length;
    } catch (e) {
      status.textContent = e.message;
    } finally {
      controller = null;
      go.textContent = 'Run benchmark';
    }
  };
  save.onclick = () => download(new Blob([csv], { type: 'text/csv' }), 'eidolarium-benchmark.csv');
}
