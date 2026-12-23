// Lights on a USB port, straight from the browser (Web Serial): DMX interfaces
// and LED controllers. No launcher and no network are needed.
import { stripParts } from './dmx.js';

export const SERIAL_KINDS = [
  ['pro', 'USB DMX interface (Enttec Pro, DMXKing)', 57600],
  ['open', 'Open DMX cable (FTDI)', 250000],
  ['adalight', 'LED controller, Adalight (WLED, Arduino)', 115200],
  ['tpm2', 'LED controller, TPM2 (WLED)', 115200],
  ['firmata', 'Arduino pins (StandardFirmata)', 57600],
];
export const isPixelKind = (kind) => kind === 'adalight' || kind === 'tpm2';

export function adalightFrame(rgb) {
  const last = Math.max(0, Math.floor(rgb.length / 3) - 1),
    hi = last >> 8,
    lo = last & 255;
  const out = new Uint8Array(6 + rgb.length);
  out.set([0x41, 0x64, 0x61, hi, lo, hi ^ lo ^ 0x55]);
  out.set(rgb, 6);
  return out;
}
export function tpm2Frame(rgb) {
  const out = new Uint8Array(5 + rgb.length);
  out.set([0xc9, 0xda, rgb.length >> 8, rgb.length & 255]);
  out.set(rgb, 4);
  out[out.length - 1] = 0x36;
  return out;
}
export function enttecFrame(channels) {
  const n = channels.length + 1;
  const out = new Uint8Array(n + 5);
  out.set([0x7e, 6, n & 255, n >> 8, 0]);
  out.set(channels, 5);
  out[out.length - 1] = 0xe7;
  return out;
}
const PWM_PINS = [3, 5, 6, 9, 10, 11];
const PINS = Array.from({ length: 12 }, (_, i) => i + 2);
/** Channels 2 to 13 on the pins with the same number: dimmed where an Arduino Uno can, else on from half. */
export function firmataFrame(channels, before = null, modes = false) {
  const out = [];
  for (const pin of PINS) {
    const pwm = PWM_PINS.includes(pin),
      at = (list) => (pwm ? list[pin - 1] || 0 : (list[pin - 1] || 0) >= 128 ? 1 : 0),
      v = at(channels);
    if (modes) out.push(0xf4, pin, pwm ? 3 : 1);
    if (modes || !before || at(before) !== v) out.push(...(pwm ? [0xe0 | pin, v & 127, v >> 7] : [0xf5, pin, v]));
  }
  return Uint8Array.from(out);
}
/** Pixels in one run from the first pixel of `first`: 170 to a universe, up to the last one a light uses. */
export function pixelRun(universes, fixtures, first = 0) {
  let end = 0;
  for (const f of fixtures) for (const p of stripParts(f)) if (p.universe >= first) end = Math.max(end, (p.universe - first) * 510 + Math.min(510, p.address - 1 + p.channels));
  const out = new Uint8Array(Math.min(Math.ceil(end / 3) * 3, 3 * 4096));
  for (const [u, data] of universes) {
    const at = (u - first) * 510;
    if (at >= 0 && at < out.length) out.set(data.subarray(0, Math.min(510, out.length - at)), at);
  }
  return out;
}
/** Milliseconds a frame takes at this speed, 10 bits to a byte. */
export const frameMs = (bytes, baud) => (bytes * 10000) / baud;

export function createSerialLights({ serial = globalThis.navigator?.serial, onState = () => {} } = {}) {
  let port = null,
    writer = null,
    kind = 'pro',
    baud = 57600,
    busy = false,
    pins = null,
    state = '';
  const say = (text) => onState((state = text));
  async function close(message = '') {
    const p = port;
    port = null;
    try {
      writer?.releaseLock();
    } catch {}
    writer = null;
    try {
      await p?.close();
    } catch {}
    say(message);
  }
  async function open(next) {
    await next.open(kind === 'open' ? { baudRate: 250000, dataBits: 8, stopBits: 2, parity: 'none' } : { baudRate: kind === 'firmata' ? 57600 : baud });
    // Opening the port restarts most boards, which then miss the first messages.
    pins = { last: null, hello: [0, 2500, 6000].map((ms) => performance.now() + ms) };
    port = next;
    writer = port.writable.getWriter();
    say('Connected.');
  }
  serial?.addEventListener?.('disconnect', (e) => (e.target === port || e.port === port) && close('The USB device was unplugged.'));
  return {
    supported: !!serial,
    get connected() {
      return !!writer;
    },
    get state() {
      return state;
    },
    configure(options) {
      kind = options.kind;
      baud = options.baud;
    },
    /** From a click: the browser asks which port to use. */
    async choose() {
      const next = await serial.requestPort();
      await close();
      await open(next);
    },
    /** Without asking, if exactly one port was allowed before. */
    async resume() {
      const ports = (await serial?.getPorts?.()) || [];
      if (ports.length !== 1 || writer) return false;
      await open(ports[0]);
      return true;
    },
    close,
    /** Sends a frame unless the last one is still on its way. */
    async send(universes, fixtures, first = 0) {
      if (!writer || busy) return false;
      busy = true;
      try {
        if (isPixelKind(kind)) {
          const rgb = pixelRun(universes, fixtures, first);
          if (rgb.length) await writer.write(kind === 'adalight' ? adalightFrame(rgb) : tpm2Frame(rgb));
        } else {
          const data = universes.get(first) || new Uint8Array(512);
          if (kind === 'firmata') {
            const modes = performance.now() >= pins.hello[0];
            if (modes) pins.hello.shift();
            const frame = firmataFrame(data, pins.last, modes);
            pins.last = data.slice();
            if (frame.length) await writer.write(frame);
          } else if (kind === 'open') {
            // A DMX frame starts with a break on the line.
            await port.setSignals({ break: true });
            await port.setSignals({ break: false });
            const frame = new Uint8Array(513);
            frame.set(data, 1);
            await writer.write(frame);
          } else await writer.write(enttecFrame(data));
        }
        return true;
      } catch (e) {
        await close('The USB device stopped answering: ' + e.message);
        return false;
      } finally {
        busy = false;
      }
    },
  };
}
