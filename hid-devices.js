// Controllers that need more than their own description over WebHID: Joy-Cons and the Pro
// Controller, which only tell how they are held when asked, and 3D mice, whose axes get
// names you can recognise.
const clamp = (v) => Math.min(1, Math.max(0, v));

const NINTENDO = 0x057e;
const LEFT = 0x2006,
  RIGHT = 0x2007,
  PRO = 0x2009;
// What each bit of the three button bytes is.
const BUTTONS = [
  ['Y', 'X', 'B', 'A', 'right SR', 'right SL', 'R', 'ZR'],
  ['Minus', 'Plus', 'Right stick pressed', 'Left stick pressed', 'Home', 'Capture'],
  ['Down', 'Up', 'Right', 'Left', 'left SR', 'left SL', 'L', 'ZL'],
];

/** A full report (0x30) of a Joy-Con or Pro Controller: [[name, 0..1]]. */
export function readJoyCon(product, data, sticks = {}) {
  if (data.byteLength < 11) return [];
  const out = [],
    left = product !== RIGHT,
    right = product !== LEFT;
  const b = (i) => data.getUint8(i);
  BUTTONS.forEach((names, k) =>
    names.forEach((name, bit) => {
      const side = k === 0 ? right : k === 2 ? left : /Minus|Left|Capture/.test(name) ? left : right;
      if (side && !(product === PRO && /S[LR]$/.test(name))) out.push([name.replace(/^(left|right) (S.)$/, '$2'), (b(2 + k) >> bit) & 1]);
    }),
  );
  // Twelve bits each way. How far a stick really goes differs, so its ends are learned.
  const stick = (name, at) => {
    const raw = [b(at) | ((b(at + 1) & 15) << 8), (b(at + 1) >> 4) | (b(at + 2) << 4)];
    raw.forEach((v, i) => {
      const id = name + (i ? ' up and down' : ' across'),
        range = (sticks[id] ||= [1000, 3000]);
      if (v > 200 && v < 3900) (range[0] = Math.min(range[0], v)), (range[1] = Math.max(range[1], v));
      out.push([id, Math.round(clamp((v - range[0]) / (range[1] - range[0])) * 200) / 200]);
    });
  };
  if (left) stick('Left stick', 5);
  if (right) stick('Right stick', 8);
  if (data.byteLength >= 24) {
    // The newest of three samples: pull of the earth, then how fast it turns.
    const n = (i) => data.getInt16(12 + i * 2, true),
      // A right Joy-Con has its sensor the other way up.
      flip = product === RIGHT ? -1 : 1;
    const [x, y, z] = [n(0), n(1) * flip, n(2) * flip].map((v) => v / 4096);
    const turn = Math.hypot(n(3), n(4), n(5)) * 0.061; // degrees a second
    if (x || y || z) {
      const fine = (v) => Math.round(clamp(v) * 100) / 100;
      out.push(['Tilt along', fine(0.5 + Math.atan2(x, Math.hypot(y, z)) / Math.PI)]);
      out.push(['Tilt across', fine(0.5 + Math.atan2(y, Math.hypot(x, z)) / Math.PI)]);
      out.push(['Shake', fine(turn / 1000)]);
    }
  }
  return out;
}

/** Asks a Joy-Con for full reports with its motion sensors on. */
export async function wakeJoyCon(device, wait = () => new Promise((r) => setTimeout(r, 60))) {
  let count = 0;
  // Every order carries the rumble motors' resting state.
  const order = async (...bytes) => {
    await device.sendReport(0x01, Uint8Array.of(count++ & 15, 0, 1, 0x40, 0x40, 0, 1, 0x40, 0x40, ...bytes));
    await wait();
  };
  await order(0x40, 1); // motion sensors on
  await order(0x03, 0x30); // full reports, sixty a second
  await order(0x30, 1); // the first light stays on
}

const MOUSE_AXES = { X: 'Slide across', Y: 'Slide away and near', Z: 'Lift and press', Rx: 'Tip away and near', Ry: 'Tip sideways', Rz: 'Twist' };
const isMouse3d = (device) => device.vendorId === 0x256f || (device.vendorId === 0x046d && (device.collections || []).some((c) => c.usagePage === 1 && c.usage === 8));

/**
 * How to read a device that is known by name, or null for the rest:
 * read(id, data) gives [[name, value]] or null for a report it leaves to the general reader,
 * rename(name) its axes, and start() what to send first.
 */
export function knownDevice(device) {
  if (device.vendorId === NINTENDO && [LEFT, RIGHT, PRO].includes(device.productId)) {
    const sticks = {};
    return {
      label: { [LEFT]: 'Joy-Con left', [RIGHT]: 'Joy-Con right', [PRO]: 'Pro Controller' }[device.productId],
      start: () => wakeJoyCon(device),
      // The short report that comes before the full ones has other numbers for the same buttons.
      read: (id, data) => (id === 0x30 ? readJoyCon(device.productId, data, sticks) : []),
    };
  }
  if (isMouse3d(device)) return { label: '3D mouse', rename: (name) => MOUSE_AXES[name] || name };
  return null;
}
