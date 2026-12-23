// Turns raw WebXR input (select and squeeze presses, per-frame panel hits) into
// named intents, so the XR workspace reacts to what a hand means rather than
// which button it pressed. Pure logic: no WebXR or DOM, so it runs under node.
//
// Intents:
//   { type: 'tool', name, hand }            a toolbar button was pressed
//   { type: 'macro-begin', hand }           a hand took the macro pad
//   { type: 'macro', value: [x, y], hand }  the pad moved
//   { type: 'macro-end', hand }             the pad was let go (values hold)
//   { type: 'macro-cancel', hand }          squeeze during a pad drag: undo it
//   { type: 'drag-begin', drag, hit, hand } a hand took a control (a cue row or
//                                           slider); drag is what the target named
//   { type: 'drag-move', drag, hit, hand }  the held control's ray moved; hit is
//                                           wherever it now points, any panel
//   { type: 'drag-end', drag, hand }        the control was let go: commit it
//   { type: 'drag-cancel', drag, hand }     squeeze during a control drag: undo it
//   { type: 'grab-start', hand, hit }       squeeze on the panel picks it up
//   { type: 'grab-move', hand, ray }        the grabbing ray moved
//   { type: 'grab-end', hand }              the panel was put down
//   { type: 'resize-start', hand }          the other hand squeezed the panel being carried
//   { type: 'resize-move', rays: [a, b] }   both hands are seen: carrier first
//   { type: 'resize-end', hand }            either hand let go; the carrier may keep it

export const HANDS = ['left', 'right'];

export function handOf(source) {
  return source?.handedness === 'left' ? 'left' : 'right';
}

// hit is a panel position [x, y] in [0, 1], or an object carrying it as uv
// plus whatever else a grab needs (it is handed back on grab-start).
// targetOf(uv, hit) names what is under it: { tool }, { macros: [x, y] },
// { drag } for another held control, or {} for nothing.
const uvOf = (hit) => hit.uv ?? hit;

export function createXrIntents(targetOf) {
  const sources = new Map();
  // One hand at a time holds the pointer: the macro pad or a drag control.
  let padOwner = null;
  let held = null;
  let grabOwner = null;
  let grabPanel;
  let resizeOwner = null;
  const entry = (id, hand) => {
    let e = sources.get(id);
    if (!e) sources.set(id, (e = { hand, select: false, squeeze: false, cancelled: false }));
    if (hand) e.hand = hand;
    return e;
  };

  function start(id, button, hand, hit) {
    const e = entry(id, hand);
    const out = [];
    if (button === 'squeeze') {
      e.squeeze = true;
      if (padOwner === id) {
        padOwner = null;
        e.cancelled = true;
        out.push(held.drag ? { type: 'drag-cancel', drag: held.drag, hand: e.hand } : { type: 'macro-cancel', hand: e.hand });
        held = null;
      } else if (hit && grabOwner === null) {
        grabOwner = id;
        grabPanel = hit.panel;
        out.push({ type: 'grab-start', hand: e.hand, hit });
      } else if (hit && grabOwner !== id && resizeOwner === null && hit.panel === grabPanel) {
        resizeOwner = id;
        out.push({ type: 'resize-start', hand: e.hand });
      }
      return out;
    }
    e.select = true;
    e.cancelled = false;
    if (!hit || grabOwner === id || resizeOwner === id) return out;
    const target = targetOf(uvOf(hit), hit);
    if (target.tool) out.push({ type: 'tool', name: target.tool, hand: e.hand });
    else if (target.macros && padOwner === null) {
      padOwner = id;
      held = target;
      out.push({ type: 'macro-begin', hand: e.hand }, { type: 'macro', value: target.macros, hand: e.hand });
    } else if (target.drag && padOwner === null) {
      padOwner = id;
      held = target;
      out.push({ type: 'drag-begin', drag: target.drag, hit, hand: e.hand });
    }
    return out;
  }

  function end(id, button) {
    const e = sources.get(id);
    if (!e) return [];
    const out = [];
    if (button === 'squeeze') {
      e.squeeze = false;
      if (resizeOwner !== null && (resizeOwner === id || grabOwner === id)) {
        resizeOwner = null;
        out.push({ type: 'resize-end', hand: e.hand });
      }
      if (grabOwner === id) {
        grabOwner = null;
        out.push({ type: 'grab-end', hand: e.hand });
      }
    } else {
      e.select = false;
      e.cancelled = false;
      if (padOwner === id) {
        padOwner = null;
        out.push(held.drag ? { type: 'drag-end', drag: held.drag, hand: e.hand } : { type: 'macro-end', hand: e.hand });
        held = null;
      }
    }
    return out;
  }

  function remove(id) {
    const e = sources.get(id);
    if (!e) return [];
    const out = [...end(id, 'select'), ...end(id, 'squeeze')];
    sources.delete(id);
    return out;
  }

  // samples: [{ id, hand, hit, ray }]. hit is the panel position in [0, 1]
  // or null when the ray misses; ray is null while tracking is lost. A lost or
  // off-panel ray never moves anything: the last value holds until it returns.
  function frame(samples) {
    const intents = [];
    const cursors = [];
    for (const { id, hand, hit, ray } of samples) {
      const e = entry(id, hand);
      if (grabOwner === id && ray) intents.push({ type: 'grab-move', hand: e.hand, ray });
      if (!hit) continue;
      const target = targetOf(uvOf(hit), hit);
      if (padOwner === id && held.drag) intents.push({ type: 'drag-move', drag: held.drag, hit, hand: e.hand });
      else if (padOwner === id && target.macros) intents.push({ type: 'macro', value: target.macros, hand: e.hand });
      cursors.push({
        hand: e.hand,
        at: uvOf(hit),
        ...(hit.panel ? { panel: hit.panel } : {}),
        ...(Number.isInteger(hit.index) ? { index: hit.index } : {}),
        tool: target.tool ?? null,
        active: padOwner === id || grabOwner === id || resizeOwner === id,
      });
    }
    if (resizeOwner !== null) {
      const rayOf = (id) => samples.find((s) => s.id === id)?.ray;
      const rays = [rayOf(grabOwner), rayOf(resizeOwner)];
      if (rays[0] && rays[1]) intents.push({ type: 'resize-move', rays });
    }
    return { intents, cursors };
  }

  return {
    start,
    end,
    remove,
    frame,
    get padOwner() { return padOwner; },
    get held() { return held; },
    get grabOwner() { return grabOwner; },
  };
}
