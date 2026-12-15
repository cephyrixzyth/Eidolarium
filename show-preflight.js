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

export async function runShowPreflight({ hashes, lookupClip, outputs, network, audioMode, audioPeak, frames, keepRendering, hidden }) {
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
  return results;
}
