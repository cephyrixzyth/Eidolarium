// A Helios laser DAC on USB, straight from the browser (WebUSB). The same rules as the
// launcher's laser.py: every drawing is played once, so a page that hangs leaves the
// laser dark, and a stop shuts the light off at once.
import { guard } from './laser-frame.js';

const FILTER = { vendorId: 0x1209, productId: 0xe500 };
const DATA_OUT = 2, CONTROL_OUT = 6, CONTROL_IN = 3;
const STOP = 1, SHUTTER = 2, STATUS = 3, SDK = 7;
const PLAY_ONCE = 2;
const MAX = 4090;
export const QUIET_MS = 350,
  GONE_MS = 3000;

/** Seven bytes a point (x and y with 12 bits each, red, green, blue, brightness), then rate, count and flags. */
export function heliosFrame(points, pps) {
  let list = points.slice(0, MAX);
  // Frames of some lengths get stuck in the DAC; one point less is not seen.
  if (list.length > 45 && (list.length - 45) % 64 === 0) list = list.slice(0, -1);
  const out = new Uint8Array(list.length * 7 + 5);
  const part = (v) => Math.min(4095, Math.max(0, Math.round(((v + 1) / 2) * 4095))),
    byte = (v) => Math.min(255, Math.max(0, Math.round(v * 255)));
  list.forEach((p, i) => {
    const x = part(p.x), y = part(p.y);
    out.set([x >> 4, ((x & 15) << 4) | (y >> 8), y & 255, byte(p.r), byte(p.g), byte(p.b), byte(Math.max(p.r, p.g, p.b))], i * 7);
  });
  out.set([pps & 255, pps >> 8, list.length & 255, list.length >> 8, PLAY_ONCE], list.length * 7);
  return out;
}

export function createHelios({ usb = globalThis.navigator?.usb, onStop = () => {} } = {}) {
  let device = null, points = [], pps = 20000, heard = 0, turn = 0;
  const command = (what, value = 0) => device.transferOut(CONTROL_OUT, new Uint8Array([what, value]));
  async function stop(error = '') {
    const d = device;
    turn++;
    if (!d) return;
    device = null;
    for (const message of [[STOP, 0], [SHUTTER, 0]]) await d.transferOut(CONTROL_OUT, new Uint8Array(message)).catch(() => {});
    await d.close().catch(() => {});
    onStop(error);
  }
  async function run(mine) {
    try {
      while (mine === turn) {
        const silent = performance.now() - heard;
        if (silent > GONE_MS) return void (await stop('No picture came for 3 seconds, so the laser was disarmed.'));
        await command(STATUS);
        const answer = await device.transferIn(CONTROL_IN, 32);
        if (mine !== turn) return;
        const ready = answer.data?.byteLength >= 2 && answer.data.getUint8(0) === 0x83 && answer.data.getUint8(1) === 1;
        if (ready) {
          const dark = silent > QUIET_MS || !points.length;
          await device.transferOut(DATA_OUT, heliosFrame(dark ? Array(40).fill({ x: 0, y: 0, r: 0, g: 0, b: 0 }) : points, pps));
        } else await new Promise((r) => setTimeout(r, 2));
      }
    } catch (e) {
      if (mine === turn) await stop('The Helios DAC stopped answering: ' + e.message);
    }
  }
  usb?.addEventListener?.('disconnect', (e) => e.device === device && stop('The Helios DAC was unplugged.'));
  return {
    supported: !!usb,
    /** From a click: the browser asks which device, unless one was allowed before. */
    async arm(options) {
      if (!usb) throw new Error('This browser cannot use USB devices. Open the studio in Chrome or Edge on a computer.');
      await stop();
      // A stop from here on, even before there is a device to stop, ends this arming.
      const mine = turn;
      const known = (await usb.getDevices()).find((d) => d.vendorId === FILTER.vendorId && d.productId === FILTER.productId);
      const next = known || (await usb.requestDevice({ filters: [FILTER] }));
      const wanted = () => {
        if (mine !== turn) throw Object.assign(new Error('Stopped before the laser was armed.'), { name: 'AbortError' });
      };
      wanted();
      await next.open();
      try {
        if (!next.configuration) await next.selectConfiguration(1);
        await next.claimInterface(0);
        await next.selectAlternateInterface(0, 1);
        wanted();
        device = next;
        await command(SDK, 6);
        wanted();
        await command(SHUTTER, 1);
        wanted();
      } catch (e) {
        if (device === next) device = null;
        await next.close().catch(() => {});
        throw e;
      }
      pps = options.pps;
      points = [];
      heard = performance.now();
      run(++turn);
    },
    frame(next) {
      points = guard(next, pps);
      heard = performance.now();
    },
    stop,
  };
}
