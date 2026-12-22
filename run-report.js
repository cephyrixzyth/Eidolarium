// Run-through report: every cue is loaded off screen, the way the show will take
// it, and measured: how long until its first picture, how many of the frames after
// that came late, and which stored clips it needs that are not on this computer.
// The report is text to paste and JSON to compare; tools/run-through.cjs runs the
// same check from a command line. Measuring is passed in, so this runs in Node.

export const READY_LIMIT = 1000; // ms; a cue that takes longer to draw stalls the show
const round = (x) => Math.round(x * 10) / 10;

export function frameSummary(times, budget) {
  if (!times.length) return { frames: 0, late: 0, averageMs: 0, worstMs: 0 };
  return {
    frames: times.length,
    late: times.filter((t) => t > budget).length,
    averageMs: round(times.reduce((a, b) => a + b, 0) / times.length),
    worstMs: round(Math.max(...times)),
  };
}

// measure(cue, index) resolves to { readyMs, times } or throws; missing(cue)
// resolves to the names of clips that are not here.
export async function runThrough(cues, { name = '', measure, missing = async () => [], label = () => '', fps = 60, signal, onProgress = () => {}, now = () => new Date() }) {
  const budget = 1000 / fps;
  const rows = [];
  for (let i = 0; i < cues.length; i++) {
    if (signal?.aborted) break;
    onProgress(i, cues.length);
    const row = { cue: i + 1, name: label(cues[i], i), problems: [] };
    try {
      const { readyMs, times } = await measure(cues[i], i);
      Object.assign(row, { readyMs: round(readyMs) }, frameSummary(times, budget));
      if (row.readyMs > READY_LIMIT) row.problems.push('takes ' + (row.readyMs / 1000).toFixed(1) + ' s to its first picture');
      if (row.frames && row.late > row.frames * 0.1) row.problems.push(row.late + ' of ' + row.frames + ' frames late');
    } catch (e) {
      row.problems.push('could not be drawn: ' + (e?.message || e));
    }
    for (const clip of await missing(cues[i])) row.problems.push('missing clip: ' + clip);
    rows.push(row);
  }
  const failed = rows.filter((r) => r.problems.length).length;
  return { show: name, at: now().toISOString(), fps, cues: cues.length, checked: rows.length, failed, ok: failed === 0 && rows.length === cues.length, rows };
}

export function reportText(report) {
  const pad = (s, n) => String(s).padEnd(n);
  const width = Math.min(32, Math.max(4, ...report.rows.map((r) => r.name.length)));
  const lines = [
    'Run-through of "' + report.show + '", ' + report.at.replace('T', ' ').slice(0, 16) + ' UTC, target ' + report.fps + ' fps',
    '',
    pad('Cue', 5) + pad('Name', width + 2) + pad('Ready after', 13) + pad('Late frames', 13) + 'Slowest',
  ];
  for (const r of report.rows) {
    const drawn = r.readyMs !== undefined;
    lines.push(
      pad(r.cue, 5) + pad(r.name.slice(0, width), width + 2) + pad(drawn ? Math.round(r.readyMs) + ' ms' : '-', 13) +
        pad(drawn ? r.late + ' of ' + r.frames : '-', 13) + (drawn ? r.worstMs + ' ms' : '-'),
    );
    for (const p of r.problems) lines.push('     ! ' + p);
  }
  lines.push('', report.ok ? 'All ' + report.cues + ' cues are ready.' : report.failed + ' of ' + report.checked + ' cues need a look' + (report.checked < report.cues ? '; stopped after ' + report.checked + ' of ' + report.cues : '') + '.');
  return lines.join('\n') + '\n';
}
