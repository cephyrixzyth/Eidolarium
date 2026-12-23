// Tracked hands in the XR workspace. The headset turns a thumb and index pinch
// into the same select event a trigger sends. Nothing stands for the grip, so
// a thumb and middle finger pinch is read from the joints here. Pure logic.

export const GRIP_ON = 0.015; // metres between the fingertips
export const GRIP_OFF = 0.03;
const APART = 0.04;
const INDEX_CLEAR = 0.025;

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// One per hand. update() takes the fingertip positions (null while the hand is
// not seen) and whether the headset reports a select, and returns 'start',
// 'end' or null. A lost hand keeps what it holds.
//
// The middle finger drifts close to the thumb in a normal pinch. So during a
// select the grip (which cancels) only counts once the middle finger has been
// seen well apart, and otherwise only while the index finger is clear.
export function createGripPinch() {
  let held = false, armed = false, selecting = false;
  return {
    update(tips, select) {
      if (select !== selecting) {
        selecting = select;
        armed = false;
      }
      if (!tips) return null;
      const middle = gap(tips.thumb, tips.middle);
      if (held) {
        if (middle < GRIP_OFF) return null;
        held = false;
        armed = false;
        return 'end';
      }
      if (middle > APART) armed = true;
      if (middle > GRIP_ON) return null;
      if (select ? !armed : gap(tips.thumb, tips.index) < INDEX_CLEAR) return null;
      held = true;
      return 'start';
    },
    get held() { return held; },
  };
}

const TIPS = { thumb: 'thumb-tip', index: 'index-finger-tip', middle: 'middle-finger-tip' };
const at = (pose) => {
  const p = pose?.transform.position;
  return p ? [p.x, p.y, p.z] : null;
};

export function fingertips(frame, hand, space) {
  const tips = {};
  for (const [name, joint] of Object.entries(TIPS)) {
    const j = hand.get(joint);
    tips[name] = j ? at(frame.getJointPose(j, space)) : null;
    if (!tips[name]) return null;
  }
  return tips;
}

// Every joint seen, to draw the hand where the headset does not show it.
export function jointPoints(frame, hand, space) {
  const out = [];
  for (const joint of hand.values()) {
    const p = at(frame.getJointPose(joint, space));
    if (p) out.push(p);
  }
  return out;
}
