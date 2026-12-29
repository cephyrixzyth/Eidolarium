// How a person moves, not only where they are: smooth or jerky, sudden, open,
// heavy, direct and even, read from body landmarks over about the last second.
// Lengths are measured in torso lengths, so the distance to the camera does not
// matter. No browser features here, so it is unit tested in Node.

const NOSE = 0,
  L_SHOULDER = 11,
  R_SHOULDER = 12,
  L_WRIST = 15,
  R_WRIST = 16,
  L_HIP = 23,
  R_HIP = 24,
  L_ANKLE = 27,
  R_ANKLE = 28;
const LIMBS = [L_WRIST, R_WRIST, L_ANKLE, R_ANKLE, NOSE];
const WINDOW = 1; // seconds looked back
const clamp01 = (x) => Math.min(1, Math.max(0, x));

export const MOVEMENTS = [
  ['smooth', 'Smooth', 'Flowing movement is high, jerky movement is low.'],
  ['sudden', 'Sudden', 'Jumps up at a burst of speed after calmer movement, then falls again.'],
  ['open', 'Open', 'Arms and feet stretched out are high, a folded body is low.'],
  ['heavy', 'Heavy', 'Strong downward movement such as stamping, and a low stance.'],
  ['direct', 'Direct', 'Hands and feet that go straight to a place are high, wandering is low.'],
  ['even', 'Even', 'Both sides of the body doing the same thing is high.'],
];

export function createMovement() {
  let frames = [], // {t, at: Map limb → [x, y], v: Map limb → [vx, vy]}
    standing = null, // the tallest recent stance, for a low one to be measured against
    values = { smooth: 0.5, sudden: 0, open: 0, heavy: 0, direct: 0.5, even: 0.5 },
    air = false,
    stillSince = 0;

  function reset() {
    frames = [];
    standing = null;
    air = false;
    stillSince = 0;
    values = { smooth: 0.5, sudden: 0, open: 0, heavy: 0, direct: 0.5, even: 0.5 };
  }

  // `landmarks` are 0 to 1 with y down, `aspect` the picture's width over its height, `t` in seconds.
  // Returns the six qualities, `speed` in torso lengths a second, `still` in seconds, and `jumped` once per jump.
  function update(landmarks, t, aspect = 16 / 9) {
    if (!landmarks || landmarks.length < 29) return null;
    const p = (i) => landmarks[i];
    const seen = (i) => (p(i).visibility ?? 1) > 0.4;
    if (!seen(L_SHOULDER) || !seen(R_SHOULDER)) return null;
    const last = frames[frames.length - 1];
    if (last && (t <= last.t || t - last.t > 0.6)) {
      if (t <= last.t) return null;
      reset();
    }
    const mid = (a, b) => [((p(a).x + p(b).x) / 2) * aspect, (p(a).y + p(b).y) / 2];
    const chest = mid(L_SHOULDER, R_SHOULDER);
    const shoulders = Math.hypot((p(L_SHOULDER).x - p(R_SHOULDER).x) * aspect, p(L_SHOULDER).y - p(R_SHOULDER).y);
    const hips = seen(L_HIP) && seen(R_HIP) ? mid(L_HIP, R_HIP) : [chest[0], chest[1] + shoulders * 1.4];
    const torso = Math.max(0.03, Math.hypot(hips[0] - chest[0], hips[1] - chest[1]), shoulders * 0.9);
    const unit = last ? last.unit * 0.9 + torso * 0.1 : torso;
    const dt = last ? t - last.t : 0;
    const at = new Map(),
      v = new Map();
    const keep = dt ? Math.exp(-dt / 0.05) : 0; // takes out the model's small shaking
    for (const i of LIMBS) {
      if (!seen(i)) continue;
      const raw = [(p(i).x * aspect) / unit, p(i).y / unit];
      const old = last?.at.get(i);
      const now = old ? [old[0] * keep + raw[0] * (1 - keep), old[1] * keep + raw[1] * (1 - keep)] : raw;
      at.set(i, now);
      if (old) v.set(i, [(now[0] - old[0]) / dt, (now[1] - old[1]) / dt]);
    }
    const body = [(chest[0] + hips[0]) / 2 / unit, (chest[1] + hips[1]) / 2 / unit];
    const speeds = [...v.values()].map(([x, y]) => Math.hypot(x, y));
    const speed = speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
    frames.push({ t, unit, at, v, body, speed, top: Math.max(0, ...speeds) });
    while (frames.length > 2 && t - frames[0].t > WINDOW) frames.shift();
    if (frames.length < 4) return { ...values, speed, still: 0, jumped: false };

    // Smooth: how much the velocity changes compared with how fast the limbs go.
    let change = 0,
      travel = 0,
      down = 0,
      up = 0,
      straight = 0,
      path = 0;
    for (const i of LIMBS) {
      let first = null,
        end = null,
        length = 0,
        before = null,
        beforeTime = 0;
      for (const f of frames) {
        const place = f.at.get(i),
          velocity = f.v.get(i);
        if (place) {
          if (t - f.t <= 0.5) {
            if (end) length += Math.hypot(place[0] - end[0], place[1] - end[1]);
            first ||= place;
            end = place;
          }
        }
        if (velocity) {
          const s = Math.hypot(...velocity);
          if (before) {
            const step = f.t - beforeTime;
            change += Math.hypot(velocity[0] - before[0], velocity[1] - before[1]);
            travel += s * step;
          }
          if (velocity[1] > 0) down += velocity[1] ** 2;
          else up += velocity[1] ** 2;
          before = velocity;
          beforeTime = f.t;
        }
      }
      if (first && length > 0.12) {
        // The limb that travels most says the most.
        straight += Math.hypot(end[0] - first[0], end[1] - first[1]) * length;
        path += length * length;
      }
    }
    const span = Math.max(0.2, t - frames[0].t);
    const ease = 1 - Math.exp(-dt / 0.15);
    const toward = (key, goal, rate = ease) => (values[key] += (goal - values[key]) * rate);
    // Below this the limbs rest and only the camera's noise is left to judge.
    if (travel > 0.35) toward('smooth', clamp01(1 - (change / travel - 4) / 14));
    else toward('smooth', 0.5, ease * 0.3);
    if (path > 0) toward('direct', clamp01((straight / path - 0.25) / 0.7));
    else toward('direct', 0.5, ease * 0.3);

    // Sudden: the fastest limb now against the calm just before.
    const calm = frames.filter((f) => t - f.t > 0.25);
    const mean = calm.length ? calm.reduce((a, f) => a + f.top, 0) / calm.length : 0;
    const burst = clamp01((Math.max(...frames.filter((f) => t - f.t <= 0.12).map((f) => f.top)) - mean * 1.6 - 1) / 4);
    values.sudden = Math.max(burst, values.sudden * Math.exp(-dt / 0.35));

    const reach = (i) => (at.has(i) ? Math.hypot(at.get(i)[0] - body[0], at.get(i)[1] - body[1]) : null);
    const arms = [reach(L_WRIST), reach(R_WRIST)].filter((x) => x != null);
    if (arms.length) {
      const wide = clamp01((arms.reduce((a, b) => a + b, 0) / arms.length - 0.6) / 0.8);
      const feet = at.has(L_ANKLE) && at.has(R_ANKLE) ? clamp01((Math.abs(at.get(L_ANKLE)[0] - at.get(R_ANKLE)[0]) - 0.35) / 1.2) : null;
      toward('open', feet == null ? wide : wide * 0.75 + feet * 0.25);
    }

    // Heavy: more force going down than coming up, and bent knees.
    const force = Math.sqrt(down / (span * 60));
    const share = down + up > 0 ? down / (down + up) : 0.5;
    let low = 0;
    if (at.has(L_ANKLE) || at.has(R_ANKLE)) {
      const ankles = [L_ANKLE, R_ANKLE].filter((i) => at.has(i)).map((i) => at.get(i)[1]);
      const height = Math.max(...ankles) - hips[1] / unit;
      standing = standing == null ? height : Math.max(height, standing - dt * 0.02);
      low = clamp01((standing - height) / Math.max(0.3, standing) / 0.4);
    }
    toward('heavy', clamp01(clamp01(force / 1.2) * clamp01((share - 0.35) / 0.4) + low * 0.6));

    if (at.has(L_WRIST) && at.has(R_WRIST)) {
      const l = at.get(L_WRIST),
        r = at.get(R_WRIST);
      const apart = Math.hypot(l[0] - body[0] + (r[0] - body[0]), l[1] - r[1]);
      toward('even', clamp01(1 - apart / 1.1));
    }

    // A jump lifts the hips and both feet together.
    let jumped = false;
    const lift = (get) => {
      const ys = frames.map(get);
      return ys.some((y) => y == null) ? 0 : Math.max(...ys) - ys[ys.length - 1];
    };
    if (frames.length > 5) {
      const rise = Math.min(lift((f) => f.body[1]), lift((f) => f.at.get(L_ANKLE)?.[1]), lift((f) => f.at.get(R_ANKLE)?.[1]));
      if (!air && rise > 0.22) {
        air = true;
        jumped = true;
      } else if (air && rise < 0.08) air = false;
    }

    if (speed > 0.35) stillSince = t;
    else stillSince ||= t;
    return { ...values, speed, still: t - stillSince, jumped };
  }

  return { update, reset };
}
