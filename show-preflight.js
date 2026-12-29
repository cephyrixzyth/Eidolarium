import { cueScenes } from './cue-outputs.js';
import { inFlow } from './show-flow.js';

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
    if (!cueScenes([cue]).every(sceneExists)) missing.push(i + 1);
    if (mode === 'timer' && cue.seconds < fade)
      problems.push('cue ' + (i + 1) + ' holds ' + cue.seconds + ' s but fades for ' + fade + ' s');
    if (waitsAt < 0 && inFlow(cues, i)) {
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

const SOURCE_NAMES = { midi: 'MIDI clock', link: 'Ableton Link', djlink: 'Pioneer Pro DJ Link', stagelinq: 'Denon StagelinQ', os2l: 'OS2L', tcnet: 'TCNet' };

// Whether the chosen tempo source is actually arriving, and what that means
// for Go when takes wait for the beat or bar.
export function tempoCheck({ source = 'tap', bpm = 120, lastSeenMs = Infinity, quantize = 'off' } = {}) {
  const tempo = Math.round(bpm * 10) / 10 + ' BPM';
  if (!SOURCE_NAMES[source]) return { state: 'info', message: 'Tempo is tapped or typed (' + tempo + ').' };
  const name = SOURCE_NAMES[source];
  if (lastSeenMs <= 3000) return { state: 'ready', message: 'Following ' + name + ' at ' + tempo + '.' };
  const hint = source === 'midi'
    ? 'Start the clock on the sending device and check the MIDI input.'
    : 'Start the DJ or music app, and run Eidolarium from the launcher.';
  const go = quantize === 'off' ? '' : ' Go still waits for the next ' + quantize + ' on the last tempo (' + tempo + ').';
  return { state: 'attention', message: 'No ' + name + ' in the last 3 s. ' + hint + go };
}

const CLIP_HASH = /^[0-9a-f]{64}$/;

// Every video clip a show refers to, once per clip, with its name and where it
// is used: a clip layer slot, a scene (artwork) by name, or elsewhere in the show.
export function clipReferences(show) {
  const found = new Map();
  const add = (clip, where) => {
    let entry = found.get(clip.hash);
    if (!entry) found.set(clip.hash, (entry = { hash: clip.hash, name: clip.name || 'Video clip', where: [] }));
    if (!entry.where.includes(where)) entry.where.push(where);
  };
  const walk = (value, where) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) return value.forEach((item) => walk(item, where));
    if (typeof value.hash === 'string' && CLIP_HASH.test(value.hash) && typeof value.name === 'string') add(value, where);
    for (const item of Object.values(value)) walk(item, where);
  };
  (show?.clipGrid?.layers || []).forEach((layer, l) =>
    (layer?.slots || []).forEach((slot, s) => walk(slot, 'clip layer ' + (l + 1) + ', slot ' + (s + 1))));
  for (const asset of show?.assets || []) walk(asset, 'scene ' + (asset?.name || asset?.id || 'without a name'));
  (show?.cues || []).forEach((cue, i) => cue?.sound && walk(cue.sound, 'the sound of cue ' + (i + 1)));
  const rest = { ...show, clipGrid: undefined, assets: undefined, cues: (show?.cues || []).map((cue) => ({ ...cue, sound: undefined })) };
  walk(rest, 'the show');
  return [...found.values()];
}

// The media line of the preflight: every referenced clip must be in this
// browser (or come back from the account). Missing ones are named, with where
// they are used and a Relink action each.
export async function mediaCheck(clips, lookupClip, limit = 6) {
  try {
    const missing = [];
    for (const clip of clips) if (!(await lookupClip(clip.hash))) missing.push(clip);
    if (!missing.length)
      return { state: 'ready', message: clips.length ? 'All ' + clips.length + ' referenced clip(s) are available.' : 'No stored video clips are referenced.' };
    const named = missing.slice(0, limit).map((clip) => clip.name + ' (' + clip.where.join(', ') + ')');
    const more = missing.length > limit ? ' and ' + (missing.length - limit) + ' more' : '';
    return {
      state: 'attention',
      message: missing.length + ' video clip(s) are missing on this computer: ' + named.join('; ') + more + '. Relink each to the original file.',
      actions: missing.slice(0, limit).map((clip) => ({ kind: 'relink-clip', hash: clip.hash, name: clip.name, label: 'Relink ' + clip.name })),
    };
  } catch {
    return { state: 'attention', message: 'Browser storage could not be checked for video clips.' };
  }
}

export async function runShowPreflight({ hashes, clips, lookupClip, outputs, network, audioMode, audioPeak, frames, keepRendering, hidden, cues, tempo }) {
  const media = await mediaCheck(clips || (hashes || []).map((hash) => ({ hash, name: 'Clip ' + String(hash).slice(0, 8), where: ['the show'] })), lookupClip);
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
