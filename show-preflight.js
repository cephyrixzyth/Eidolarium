// Show preflight: a quick check before the doors open. Each result is
// { state: 'ready' | 'attention' | 'info', message, actions? }, where an action
// is { kind, label, index } for the studio to offer as a button.
export function schedulerCheck(frames, { keepRendering = true, hidden = false } = {}) {
  if (!frames || frames.frames < 2 || frames.sinceLastMs > 2000) {
    return {
      state: 'attention',
      message: hidden && !keepRendering
        ? 'The render loop is paused while this window is hidden. Turn on Keep rendering when this window is hidden in Settings.'
        : 'The render loop has not run in the last 2 seconds.',
    };
  }
  const fps = Math.round(frames.fps);
  const worst = Math.round(frames.worstMs);
  const note = keepRendering ? '' : ' Keep rendering when this window is hidden is off, so outputs freeze if this window is hidden.';
  if (fps < 24 || frames.stalls > 0) {
    return {
      state: 'attention',
      message: 'Rendering at ' + fps + ' fps with ' + frames.stalls + ' stall(s) over 100 ms (longest ' + worst +
        ' ms) in the last 10 s. Close other heavy tabs or apps, or lower the output size.' + note,
    };
  }
  return { state: keepRendering ? 'ready' : 'info', message: 'Rendering steadily at ' + fps + ' fps (longest frame ' + worst + ' ms).' + note };
}

const clock = (seconds) => {
  const s = Math.round(seconds);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

// Cue list timing: timer cues that move on before their fade finishes, cues
// whose scene is gone, and how long the show runs before it waits for Go.
export function cueScheduleCheck(cues, { showFade = 0, sceneExists = () => true } = {}) {
  if (!cues?.length) return { state: 'info', message: 'The cue list is empty.' };
  const problems = [];
  const missing = [];
  let autoRun = 0,
    waitsAt = -1;
  cues.forEach((cue, i) => {
    const fade = cue.fade ?? showFade;
    const mode = cue.advance || 'timer';
    if (!sceneExists(cue.scene)) missing.push(i + 1);
    if (mode === 'timer' && cue.seconds < fade)
      problems.push('cue ' + (i + 1) + ' holds ' + cue.seconds + ' s but fades for ' + fade + ' s');
    if (waitsAt < 0) {
      if (mode === 'manual') waitsAt = i;
      else autoRun += (cue.preWait || 0) + (mode === 'follow' ? Math.max(0.05, fade) : cue.seconds);
    }
  });
  if (missing.length)
    return { state: 'attention', message: 'Cue(s) ' + missing.join(', ') + ' use a scene that is no longer in this show.' };
  if (problems.length)
    return {
      state: 'attention',
      message: 'Timing: ' + problems.slice(0, 3).join('; ') + (problems.length > 3 ? '; and ' + (problems.length - 3) + ' more' : '') +
        '. They move on before their fade ends.',
    };
  const manual = cues.filter((c) => c.advance === 'manual').length;
  const run = waitsAt < 0
    ? 'All ' + cues.length + ' cues run on their own (' + clock(autoRun) + ' per pass).'
    : waitsAt === 0
      ? 'Cue 1 waits for Go.'
      : 'Cues 1 to ' + waitsAt + ' run on their own for ' + clock(autoRun) + ', then cue ' + (waitsAt + 1) + ' waits for Go.';
  return { state: 'ready', message: run + (manual ? ' ' + manual + ' cue(s) wait for Go.' : '') };
}

const SOURCE_NAMES = { midi: 'MIDI clock', link: 'Ableton Link', djlink: 'Pioneer Pro DJ Link' };

// Whether the chosen tempo source is actually arriving, and what that means
// for Go when takes wait for the beat or bar.
export function tempoCheck({ source = 'tap', bpm = 120, lastSeenMs = Infinity, quantize = 'off' } = {}) {
  const tempo = Math.round(bpm * 10) / 10 + ' BPM';
  if (!SOURCE_NAMES[source]) return { state: 'info', message: 'Tempo is tapped or typed (' + tempo + ').' };
  const name = SOURCE_NAMES[source];
  if (lastSeenMs <= 3000) return { state: 'ready', message: 'Following ' + name + ' at ' + tempo + '.' };
  const hint = source === 'midi'
    ? 'Start the clock on the sending device and check the MIDI input.'
    : 'Start the DJ or music app, and run Prism Stage from the launcher.';
  const go = quantize === 'off' ? '' : ' Go still waits for the next ' + quantize + ' on the last tempo (' + tempo + ').';
  return { state: 'attention', message: 'No ' + name + ' in the last 3 s. ' + hint + go };
}

export async function runShowPreflight({ hashes, lookupClip, outputs, network, audioMode, audioPeak, frames, keepRendering, hidden, cues, tempo }) {
  let media;
  try {
    let missing = 0;
    for (const hash of hashes) if (!await lookupClip(hash)) missing++;
    media = missing
      ? { state: 'attention', message: missing + ' referenced video clip(s) are missing from this browser.' }
      : { state: 'ready', message: hashes.length ? 'All referenced clips are available.' : 'No stored video clips are referenced.' };
  } catch {
    media = { state: 'attention', message: 'Browser storage could not be checked for video clips.' };
  }
  const closed = outputs.closedIndexes || [];
  const routings = {
    state: outputs.open === outputs.total ? 'ready' : 'attention',
    message: outputs.open + ' of ' + outputs.total + ' local output windows open. ' +
      (outputs.closedNames?.length ? 'Closed: ' + outputs.closedNames.join(', ') + '. ' : '') +
      network + ' connected network receiver(s).',
    actions: closed.map((index, i) => ({
      kind: 'reopen-output',
      index,
      label: 'Reopen ' + (outputs.closedNames?.[i] || 'output ' + (index + 1)),
    })),
  };
  const audio = audioMode === 'off'
    ? { state: 'info', message: 'Audio input is set to Silent.' }
    : audioMode === 'pulse'
      ? { state: 'info', message: 'Using the internal pulse.' }
      : audioPeak > 0.012
        ? { state: 'ready', message: 'Signal detected on the selected audio input.' }
        : { state: 'attention', message: 'No signal detected. Play the source and run the check again.' };
  const results = [media, routings, audio];
  if (frames !== undefined) results.push(schedulerCheck(frames, { keepRendering, hidden }));
  if (cues) results.push(cueScheduleCheck(cues.list, cues));
  if (tempo) results.push(tempoCheck(tempo));
  return results;
}
