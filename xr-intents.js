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
//   { type: 'grab-start', hand, hit }       squeeze on the panel picks it up
//   { type: 'grab-move', hand, ray }        the grabbing ray moved
//   { type: 'grab-end', hand }              the panel was put down

export const HANDS = ['left', 'right'];

export function handOf(source) {
  return source?.handedness === 'left' ? 'left' : 'right';
}

// hit is a panel position [x, y] in [0, 1], or an object carrying it as uv
// plus whatever else a grab needs (it is handed back on grab-start).
const uvOf = (hit) => hit.uv ?? hit;

export function createXrIntents(targetOf) {
  const sources = new Map();
  let padOwner = null;
  let grabOwner = null;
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
        out.push({ type: 'macro-cancel', hand: e.hand });
      } else if (hit && grabOwner === null) {
        grabOwner = id;
        out.push({ type: 'grab-start', hand: e.hand, hit });
      }
      return out;
    }
    e.select = true;
    e.cancelled = false;
    if (!hit || grabOwner === id) return out;
    const target = targetOf(uvOf(hit));
    if (target.tool) out.push({ type: 'tool', name: target.tool, hand: e.hand });
    else if (target.macros && padOwner === null) {
      padOwner = id;
      out.push({ type: 'macro-begin', hand: e.hand }, { type: 'macro', value: target.macros, hand: e.hand });
    }
    return out;
  }

  function end(id, button) {
    const e = sources.get(id);
    if (!e) return [];
    const out = [];
    if (button === 'squeeze') {
      e.squeeze = false;
      if (grabOwner === id) {
        grabOwner = null;
        out.push({ type: 'grab-end', hand: e.hand });
      }
    } else {
      e.select = false;
      e.cancelled = false;
      if (padOwner === id) {
        padOwner = null;
        out.push({ type: 'macro-end', hand: e.hand });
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
      const target = targetOf(uvOf(hit));
      if (padOwner === id && target.macros) intents.push({ type: 'macro', value: target.macros, hand: e.hand });
      cursors.push({
        hand: e.hand,
        at: uvOf(hit),
        tool: target.tool ?? null,
        active: padOwner === id || grabOwner === id,
      });
    }
    return { intents, cursors };
  }

  return {
    start,
    end,
    remove,
    frame,
    get padOwner() { return padOwner; },
    get grabOwner() { return grabOwner; },
  };
}
