// What a cue does on single projectors and screens while the others follow the
// program: the stored fields, and what changes when it is taken.
export const MAX_OUTPUTS = 16;
export const FULL_CROP = Object.freeze([0, 0, 1, 1]);

/** The `outputs` field of a stored cue, cleaned: [{ n, show, scene?, fade?, transition? }]. */
export function readCueOutputs(c, isTransition) {
  if (c.outputs === undefined) return {};
  if (!Array.isArray(c.outputs) || c.outputs.length > MAX_OUTPUTS) throw new Error('Invalid cue outputs.');
  const seen = new Set();
  const outputs = c.outputs.map((o) => {
    if (!o || !Number.isInteger(o.n) || o.n < 0 || o.n >= MAX_OUTPUTS || seen.has(o.n)) throw new Error('Invalid cue output.');
    seen.add(o.n);
    const out = { n: o.n };
    if (o.show === 'black' || o.show === 'hold') out.show = o.show;
    else {
      if (typeof o.scene !== 'string' || !o.scene || o.scene.length > 200) throw new Error('Invalid cue output scene.');
      Object.assign(out, { show: 'scene', scene: o.scene });
    }
    if (o.fade !== undefined) {
      if (typeof o.fade !== 'number' || !(o.fade >= 0 && o.fade <= 60)) throw new Error('Invalid cue output fade.');
      out.fade = o.fade;
    }
    if (o.transition !== undefined) {
      if (!isTransition(o.transition)) throw new Error('Invalid cue output transition.');
      out.transition = o.transition;
    }
    return out;
  });
  return outputs.length ? { outputs } : {};
}

/** Every scene a cue list plays, on the program and on single outputs. */
export const cueScenes = (cues) => cues.flatMap((c) => [c.scene, ...(c.outputs || []).flatMap((o) => (o.scene ? [o.scene] : []))]);
/**
 * A cue with what the cues playing inside it do on single outputs: the innermost
 * one counts. path: the steps of locateNested in nested-timelines.js.
 */
export function withOutputs(cue, path = []) {
  const steps = [cue, ...path.map((p) => p.timeline.cues[p.index])];
  const outputs = [...new Map(steps.flatMap((c) => (c.outputs || []).map((o) => [o.n, o]))).values()];
  return outputs.length ? { ...cue, outputs } : cue;
}
export const routedOutputs = (cues) => new Set(cues.flatMap((c) => (c.outputs || []).map((o) => o.n)));

/**
 * What each output changes to when a cue is taken. An output that the cue does
 * not name goes back to the program; a cue that keeps the look leaves it alone.
 */
export function outputChanges(cue, showing) {
  const named = new Map((cue.outputs || []).map((o) => [o.n, o])),
    out = [];
  for (const n of new Set([...showing.keys(), ...named.keys()])) {
    const o = named.get(n);
    if (o ? o.show === 'hold' : cue.keepLook) continue;
    const key = !o ? 'program' : o.show === 'black' ? 'black' : 'scene:' + o.scene;
    if (key !== (showing.get(n) || 'program')) out.push({ n, key, scene: o?.scene, fade: o?.fade, transition: o?.transition });
  }
  return out;
}
