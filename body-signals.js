// Heartbeat and brain waves: chest straps and watches (Bluetooth heart rate),
// Muse and OpenBCI headsets, NeuroSky headsets, and a pulse seen by the camera
// through a fingertip. Each reading belongs to person 1 to 4 and is offered to
// Live data. Nothing is stored or sent anywhere, and none of it is medical.

import { fft } from './offline-audio.js';
import { cameraStatus, enableCamera, keepCamera } from './media-camera.js';

export const PEOPLE = 4;
export const BODY = [
  ['rate', 'Heart rate, beats a minute', 50, 150],
  ['beat', 'Each heartbeat', 0, 1],
  ['variability', 'Heart rate variability, ms', 0, 100],
  ['focus', 'Focus, %', 20, 70],
  ['calm', 'Calm, %', 20, 70],
  ['blink', 'Each blink', 0, 1],
  ['delta', 'Delta waves (1 to 4 Hz), %', 0, 60],
  ['theta', 'Theta waves (4 to 8 Hz), %', 0, 60],
  ['alpha', 'Alpha waves (8 to 13 Hz), %', 0, 60],
  ['beta', 'Beta waves (13 to 30 Hz), %', 0, 60],
  ['gamma', 'Gamma waves (30 to 45 Hz), %', 0, 60],
];
export const WAVES = [['delta', 1, 4], ['theta', 4, 8], ['alpha', 8, 13], ['beta', 13, 30], ['gamma', 30, 45]];
export const BODY_DEVICES = [
  ['strap', 'Heart rate strap or watch', 'bluetooth'],
  ['muse', 'Muse headband', 'bluetooth'],
  ['ganglion', 'OpenBCI Ganglion', 'bluetooth'],
  ['cyton', 'OpenBCI Cyton', 'serial', 115200],
  ['neurosky', 'NeuroSky headset', 'serial', 57600],
  ['mindflex', 'NeuroSky chip at 9600 baud', 'serial', 9600],
  ['finger', 'Fingertip on the camera', 'camera'],
];
const QUIET = 6000; // ms without news before a reading is dropped
const FALL = 180; // ms in which a heartbeat or blink fades to a third

/** One Bluetooth heart rate message: { rate, gaps in ms, touching }. */
export function readHeartRate(view) {
  const flags = view.getUint8(0),
    wide = flags & 1;
  if (view.byteLength < (wide ? 3 : 2)) return null;
  const rate = wide ? view.getUint16(1, true) : view.getUint8(1),
    gaps = [];
  if (flags & 16) for (let i = (wide ? 3 : 2) + (flags & 8 ? 2 : 0); i + 1 < view.byteLength; i += 2) gaps.push((view.getUint16(i, true) * 1000) / 1024);
  return { rate, gaps, touching: flags & 4 ? !!(flags & 2) : true };
}

/** Twelve bits each, packed two samples in three bytes. */
export function unpack12(bytes) {
  const out = [];
  for (let i = 0; i + 2 < bytes.length; i += 3) out.push((bytes[i] << 4) | (bytes[i + 1] >> 4), ((bytes[i + 1] & 15) << 8) | bytes[i + 2]);
  return out;
}
const signed24 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8)) >> 8;

/** Cyton: 33 byte packets from 0xA0 to 0xC0..0xCF, eight channels, to microvolts. */
export function createCytonReader(onSample) {
  let held = [];
  const scale = 4.5e6 / 24 / 8388607;
  return (bytes) => {
    held.push(...bytes);
    let at = 0;
    while (held.length - at >= 33) {
      if (held[at] !== 0xa0 || held[at + 32] >> 4 !== 0xc) {
        at++;
        continue;
      }
      const sample = [];
      for (let c = 0; c < 8; c++) sample.push(signed24(held, at + 2 + c * 3) * scale);
      onSample(sample);
      at += 33;
    }
    held = held.slice(at);
  };
}

/** Ganglion: a whole sample now and then, and two packed differences otherwise. */
export function createGanglionReader(onSample) {
  const scale = 1.2e6 / (8388607 * 1.5 * 51);
  let last = null,
    seen = 0;
  return (b) => {
    const id = b[0];
    if (id === 0 && b.length >= 13) {
      last = [0, 1, 2, 3].map((c) => signed24(b, 1 + c * 3));
      seen = 0;
      onSample(last.map((v) => v * scale));
      return;
    }
    const wide = id > 100 ? 19 : 18;
    if (id > 200 || b.length < (wide === 19 ? 20 : 19)) return;
    const count = ((id - 1) % 100) + 1;
    // After a lost packet the differences no longer add up; wait for a whole sample.
    if (last && count !== seen + 1) last = null;
    seen = count;
    if (!last) return;
    let bit = 8;
    const take = () => {
      let v = 0;
      for (let k = 0; k < wide; k++, bit++) v = (v << 1) | ((b[bit >> 3] >> (7 - (bit & 7))) & 1);
      return v & 1 ? v - (1 << wide) : v; // the sign is in the lowest bit
    };
    for (let n = 0; n < 2; n++) {
      last = last.map((v) => v - take());
      onSample(last.map((v) => v * scale));
    }
  };
}

/** NeuroSky packets: 0xAA 0xAA, length, rows, checksum. Calls onRow(code, bytes). */
export function createNeuroReader(onRow) {
  let held = [];
  return (bytes) => {
    held.push(...bytes);
    let at = 0;
    while (held.length - at >= 4) {
      const size = held[at + 2];
      if (held[at] !== 0xaa || held[at + 1] !== 0xaa || size > 169) {
        at++;
        continue;
      }
      if (held.length - at < size + 4) break;
      const rows = held.slice(at + 3, at + 3 + size);
      if ((~rows.reduce((a, b) => a + b, 0) & 255) !== held[at + 3 + size]) {
        at++;
        continue;
      }
      at += size + 4;
      for (let i = 0; i < rows.length; ) {
        let extended = 0;
        while (rows[i] === 0x55) i++, extended++;
        const code = rows[i++],
          length = code >= 0x80 ? rows[i++] : 1;
        if (!extended && i + length <= rows.length) onRow(code, rows.slice(i, i + length));
        i += length;
      }
    }
    held = held.slice(at);
  };
}

/** Beats, the rate and how much the gaps differ. Times are in ms. */
export function createHeart() {
  let rate = null,
    gap = 0,
    next = 0,
    heardAt = -Infinity,
    seenAt = -Infinity,
    beats = 0,
    struck = -Infinity;
  const gaps = [];
  const strike = (at) => {
    beats++;
    struck = at;
  };
  const keep = (g) => {
    if (g < 250 || g > 2500) return;
    gaps.push(g);
    if (gaps.length > 60) gaps.shift();
  };
  return {
    /** A device that says how fast it beats, but not exactly when. */
    say(newRate, newGaps, at) {
      heardAt = at;
      rate = newRate >= 25 && newRate <= 250 ? newRate : null;
      for (const g of newGaps) keep(g);
      gap = newGaps.length ? newGaps.at(-1) : rate ? 60000 / rate : 0;
      if (rate && !next) next = at;
    },
    /** A beat that was seen as it happened. */
    seen(at) {
      const g = at - seenAt;
      seenAt = heardAt = at;
      next = 0;
      keep(g);
      const recent = gaps.slice(-8).sort((a, b) => a - b);
      if (recent.length >= 3) rate = 60000 / recent[recent.length >> 1];
      strike(at);
    },
    tick(at) {
      if (at - heardAt > QUIET) {
        rate = null;
        next = 0;
        gaps.length = 0;
        return;
      }
      if (next && at >= next && gap) {
        strike(at);
        next = Math.max(next + gap, at + gap / 2);
      }
    },
    read(at) {
      if (at - heardAt > QUIET) return {};
      let sum = 0,
        n = 0;
      for (let i = 1; i < gaps.length; i++) {
        const d = gaps[i] - gaps[i - 1];
        // A bigger step is a beat the sensor missed or saw twice.
        if (Math.abs(d) < gaps[i - 1] * 0.3) (sum += d * d), n++;
      }
      return { rate, beat: { count: beats, level: Math.exp((struck - at) / FALL) }, variability: n >= 5 ? Math.sqrt(sum / n) : null };
    },
    get at() {
      return heardAt;
    },
  };
}

/** Finds beats in how light changes with the blood: samples (value, ms). */
export function createPulse(onBeat) {
  const all = [];
  let size = 0,
    lastBeat = -Infinity,
    before = 0,
    earlier = 0,
    earlierAt = 0;
  return {
    reset() {
      all.length = 0;
      size = before = earlier = 0;
      lastBeat = -Infinity;
    },
    /** Brighter means less blood, so pass the brightness and the beat is its dip. */
    push(value, at) {
      all.push([value, at]);
      while (all.length && at - all[0][1] > 1000) all.shift();
      if (all.length < 8 || at - all[0][1] < 600) return;
      const mean = all.reduce((a, [v]) => a + v, 0) / all.length,
        near = all.filter(([, t]) => at - t <= 100),
        now = mean - near.reduce((a, [v]) => a + v, 0) / near.length;
      size = Math.max(Math.abs(now), size * Math.exp(-(at - (all.at(-2)?.[1] ?? at)) / 2500));
      // A peak: it rose, now it falls, and it stands clear of the small ripples.
      if (before >= earlier && now <= before && before > size * 0.5 && before > 1e-9 && earlierAt - lastBeat > 330) {
        lastBeat = earlierAt;
        onBeat(at);
      }
      earlier = before;
      before = now;
      earlierAt = at;
    },
  };
}

/** Brain waves from samples in microvolts: how strong each kind is, focus, calm and blinks. */
export function createBrain(hz, channels, front = [0, 1]) {
  const N = 512,
    rings = Array.from({ length: channels }, () => new Float64Array(N)),
    window = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)),
    slow = new Float64Array(channels),
    quick = new Float64Array(channels);
  let n = 0,
    blinks = 0,
    blinkAt = -Infinity,
    heardAt = -Infinity,
    good = 0,
    given = null,
    shares = null;
  function measure() {
    const sums = WAVES.map(() => 0);
    good = 0;
    for (const ring of rings) {
      const re = new Float64Array(N),
        im = new Float64Array(N);
      let mean = 0;
      for (const v of ring) mean += v / N;
      let spread = 0;
      for (let i = 0; i < N; i++) {
        const v = ring[(n + i) % N] - mean;
        spread += (v * v) / N;
        re[i] = v * window[i];
      }
      // Flat or wild: the electrode has no good contact with the skin.
      spread = Math.sqrt(spread);
      if (spread < 0.5 || spread > 200) continue;
      good++;
      fft(re, im);
      const power = WAVES.map(([, lo, hi]) => {
        let p = 0;
        for (let k = Math.ceil((lo * N) / hz); k < (hi * N) / hz; k++) p += re[k] ** 2 + im[k] ** 2;
        return p;
      });
      const whole = power.reduce((a, b) => a + b, 0);
      if (whole) power.forEach((p, i) => (sums[i] += p / whole));
    }
    if (!good) return void (shares = null);
    const fresh = sums.map((p) => (100 * p) / good);
    shares = shares ? shares.map((v, i) => v + (fresh[i] - v) * 0.3) : fresh;
  }
  return {
    push(sample, at) {
      heardAt = at;
      let jump = 0;
      for (let c = 0; c < channels; c++) {
        const v = sample[c] || 0;
        rings[c][n % N] = v;
        if (!n) slow[c] = quick[c] = v;
        quick[c] += ((v - quick[c]) * 12) / hz * 2;
        slow[c] += (v - slow[c]) / hz / 1.5;
        if (front.includes(c)) jump += Math.abs(quick[c] - slow[c]) / front.length;
      }
      n++;
      if (jump > 90 && jump < 1500 && n > hz && at - blinkAt > 350) {
        blinks++;
        blinkAt = at;
      }
      if (n >= N && n % 64 === 0) measure();
    },
    /** A headset that works the waves out itself. */
    say(what, at) {
      heardAt = at;
      given = { ...given, ...what };
    },
    read(at) {
      if (at - heardAt > QUIET) return {};
      const s = given?.shares || shares,
        out = { blink: { count: blinks, level: Math.exp((blinkAt - at) / FALL) } };
      if (s) {
        WAVES.forEach(([k], i) => (out[k] = s[i]));
        const busy = s[1] + s[2] + s[3] || 1;
        out.focus = (100 * s[3]) / busy;
        out.calm = (100 * s[2]) / busy;
      }
      if (given?.focus !== undefined) out.focus = given.focus;
      if (given?.calm !== undefined) out.calm = given.calm;
      return out;
    },
    get at() {
      return heardAt;
    },
    get contact() {
      return n < N || good > 0 || !!given;
    },
  };
}

const museId = (n) => '273e00' + n + '-4c4d-454d-96be-f03bac821358',
  ganglionId = (n) => '2d30c08' + n + '-f39f-4ce6-923f-3484ea480596';
const bytesOf = (v) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
async function listen(service, id, hear) {
  const c = await service.getCharacteristic(id);
  c.addEventListener('characteristicvaluechanged', (e) => hear(e.target.value));
  await c.startNotifications();
}

/** What each Bluetooth device needs after it is connected. */
const BLUETOOTH = {
  strap: {
    options: { filters: [{ services: ['heart_rate'] }] },
    async start(server, me, now) {
      me.heart = createHeart();
      await listen(await server.getPrimaryService('heart_rate'), 'heart_rate_measurement', (v) => {
        const got = readHeartRate(v);
        if (!got) return;
        me.trouble = got.touching ? '' : 'The strap does not touch the skin.';
        if (got.touching) me.heart.say(got.rate, got.gaps, now());
      });
    },
  },
  muse: {
    options: { filters: [{ services: [0xfe8d] }] },
    async start(server, me, now) {
      me.brain = createBrain(256, 4, [1, 2]);
      const service = await server.getPrimaryService(0xfe8d),
        control = await service.getCharacteristic(museId('01'));
      const say = (text) => control.writeValue(Uint8Array.from([text.length + 1, ...[...text].map((c) => c.charCodeAt(0)), 10]));
      // The four electrodes answer one after another; a sample is ready with the last.
      const parts = [[], [], [], []];
      for (let c = 0; c < 4; c++)
        await listen(service, museId('0' + (3 + c)), (v) => {
          parts[c] = unpack12(bytesOf(v).subarray(2)).map((x) => 0.48828125 * (x - 2048));
          if (c !== 3) return;
          for (let i = 0; i < 12; i++) me.brain.push(parts.map((p) => p[i] ?? 0), now());
        });
      let light = false;
      try {
        // Newer headbands also see the blood pulse, with infrared light.
        const heart = createHeart(),
          pulse = createPulse((at) => heart.seen(at));
        await listen(service, museId('10'), (v) => {
          const b = bytesOf(v),
            at = now();
          for (let i = 0; i < 6; i++) pulse.push((b[2 + i * 3] << 16) | (b[3 + i * 3] << 8) | b[4 + i * 3], at - ((5 - i) * 1000) / 64);
        });
        me.heart = heart;
        light = true;
      } catch {}
      for (const c of ['h', light ? 'p50' : 'p21', 's', 'd']) await say(c);
      me.stop = () => say('h');
    },
  },
  ganglion: {
    options: { filters: [{ namePrefix: 'Ganglion' }], optionalServices: [0xfe84] },
    async start(server, me, now) {
      me.brain = createBrain(200, 4);
      const service = await server.getPrimaryService(0xfe84),
        read = createGanglionReader((s) => me.brain.push(s, now()));
      await listen(service, ganglionId(2), (v) => read(bytesOf(v)));
      const send = await service.getCharacteristic(ganglionId(3));
      await send.writeValue(Uint8Array.of(0x62));
      me.stop = () => send.writeValue(Uint8Array.of(0x73));
    },
  },
};

/** What each serial device needs: a reader of its bytes, and what to send at the start and end. */
const SERIAL = {
  cyton(me, now) {
    me.brain = createBrain(250, 8);
    return { read: createCytonReader((s) => me.brain.push(s, now())), hello: [0x62], bye: [0x73] };
  },
  neurosky(me, now) {
    me.brain = createBrain(512, 1, [0]);
    const three = (b, i) => (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
    return {
      read: createNeuroReader((code, b) => {
        const at = now();
        if (code === 0x02) me.trouble = b[0] >= 200 ? 'The headset does not touch the skin.' : '';
        else if (code === 0x03 && b[0]) (me.heart ||= createHeart()).say(b[0], [], at);
        else if (code === 0x04 && b[0]) me.brain.say({ focus: b[0] }, at);
        else if (code === 0x05 && b[0]) me.brain.say({ calm: b[0] }, at);
        else if (code === 0x80) me.brain.push([((((b[0] << 8) | b[1]) << 16) >> 16) * 0.22], at);
        else if (code === 0x83) {
          const p = Array.from({ length: 8 }, (_, i) => three(b, i * 3)),
            waves = [p[0], p[1], p[2] + p[3], p[4] + p[5], p[6] + p[7]],
            whole = waves.reduce((a, v) => a + v, 0);
          if (whole) me.brain.say({ shares: waves.map((v) => (100 * v) / whole) }, at);
        }
      }),
    };
  },
};
SERIAL.mindflex = SERIAL.neurosky;

/** Looks through a fingertip on the lens. grab() gives { red, green, blue, even } or null. */
function cameraGrab(video) {
  const canvas = document.createElement('canvas'),
    k = canvas.getContext('2d', { willReadFrequently: true }),
    w = (canvas.width = 24),
    h = (canvas.height = 18);
  return () => {
    if (!video.videoWidth) return null;
    k.drawImage(video, 0, 0, w, h);
    const d = k.getImageData(0, 0, w, h).data,
      sum = [0, 0, 0];
    let square = 0;
    for (let i = 0; i < d.length; i += 4) {
      for (let c = 0; c < 3; c++) sum[c] += d[i + c];
      square += d[i] * d[i];
    }
    const n = d.length / 4,
      [red, green, blue] = sum.map((v) => v / n);
    return { red, green, blue, spread: Math.sqrt(Math.max(0, square / n - red * red)) };
  };
}
export const isFinger = (p) => !!p && p.red > 25 && p.red > 1.35 * p.blue && p.red > 1.2 * p.green && p.spread < p.red * 0.4;

export function createBodySignals({ now = () => performance.now(), bluetooth = () => globalThis.navigator?.bluetooth, serial = () => globalThis.navigator?.serial, onState = () => {} } = {}) {
  const devices = new Map(); // "who:kind": the device
  const state = (me, text) => {
    me.state = text;
    onState();
  };
  const drop = (me) => {
    if (devices.get(me.key) === me) devices.delete(me.key);
    onState();
  };
  async function openBluetooth(me) {
    const how = BLUETOOTH[me.kind],
      device = await bluetooth().requestDevice(how.options);
    me.name = (device.name || me.label).slice(0, 40);
    const start = async () => {
      const server = await device.gatt.connect();
      await how.start(server, me, now);
      state(me, 'Connected');
    };
    device.addEventListener('gattserverdisconnected', async () => {
      // Straps and headbands drop out for a moment when someone walks away.
      for (let i = 0; me.open && !device.gatt.connected && i < 8; i++) {
        state(me, 'Lost. Trying again…');
        await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** i, 30000)));
        if (!me.open) return;
        try {
          return await start();
        } catch {}
      }
      if (me.open && !device.gatt.connected) me.close(), drop(me);
    });
    me.close = async () => {
      me.open = false;
      try {
        await me.stop?.();
      } catch {}
      device.gatt.disconnect();
    };
    await start();
  }
  async function openSerial(me, baudRate) {
    const port = await serial().requestPort();
    await port.open({ baudRate });
    const { read, hello, bye } = SERIAL[me.kind](me, now),
      reader = port.readable.getReader();
    const send = async (bytes) => {
      if (!bytes) return;
      const w = port.writable.getWriter();
      try {
        await w.write(Uint8Array.from(bytes));
      } finally {
        w.releaseLock();
      }
    };
    const done = (async () => {
      try {
        for (;;) {
          const got = await reader.read();
          if (got.done) break;
          read(got.value);
        }
      } catch {}
      try {
        reader.releaseLock();
        await port.close();
      } catch {}
      if (me.open) drop(me);
    })();
    me.close = async () => {
      me.open = false;
      try {
        await send(bye);
      } catch {}
      await reader.cancel().catch(() => {});
      await done;
    };
    await send(hello);
    state(me, 'Connected');
  }
  async function openFinger(me) {
    const video = document.createElement('video');
    video.muted = video.playsInline = true;
    const release = keepCamera((stream) => {
      video.srcObject = stream;
      if (stream) video.play().catch(() => {});
    });
    me.close = async () => {
      me.open = false;
      release();
      video.srcObject = null;
    };
    try {
      if (!cameraStatus().stream) await enableCamera();
    } catch (e) {
      me.close();
      throw e;
    }
    me.heart = createHeart();
    const pulse = createPulse((at) => me.heart.seen(at)),
      grab = cameraGrab(video);
    let last = -1;
    me.tick = (at) => {
      if (video.currentTime === last) return;
      last = video.currentTime;
      const p = grab();
      me.trouble = isFinger(p) ? '' : 'Cover the whole lens with a fingertip, against a light.';
      if (me.trouble) pulse.reset();
      else pulse.push(p.red + p.green, at);
    };
    state(me, 'Connected');
  }

  /** The freshest device of a person that knows this reading. */
  function find(s) {
    let best = null;
    const part = BODY.findIndex(([f]) => f === s.field) < 3 ? 'heart' : 'brain';
    for (const me of devices.values()) if (me.who === s.who && me[part] && (!best || me[part].at > best[part].at)) best = me;
    return best && { me: best, part: best[part] };
  }
  return {
    supported: (kind) => ({ bluetooth: !!bluetooth(), serial: !!serial(), camera: !!globalThis.navigator?.mediaDevices })[BODY_DEVICES.find(([k]) => k === kind)?.[2]] || false,
    async connect(kind, who = 1) {
      const [, label, way, baud] = BODY_DEVICES.find(([k]) => k === kind),
        key = who + ':' + kind;
      await this.disconnect(key);
      const me = { key, kind, who, label, name: label, open: true, state: 'Connecting…', trouble: '', close: async () => {} };
      devices.set(key, me);
      onState();
      try {
        await (way === 'bluetooth' ? openBluetooth(me) : way === 'serial' ? openSerial(me, baud) : openFinger(me));
      } catch (e) {
        await me.close();
        drop(me);
        throw e;
      }
    },
    async disconnect(key) {
      const me = devices.get(key);
      if (!me) return;
      devices.delete(key);
      await me.close();
      onState();
    },
    get devices() {
      return [...devices.values()].map(({ key, name, who, state, trouble }) => ({ key, name, who, state: trouble || state }));
    },
    tick() {
      const at = now();
      for (const me of devices.values()) {
        me.tick?.(at);
        me.heart?.tick(at);
      }
    },
    /** A number, or { count, level } for beats and blinks. Undefined while nothing is known. */
    read: (s) => find(s)?.part.read(now())[s.field] ?? undefined,
    problem(s) {
      const got = find(s);
      if (!got) return 'Nothing is connected for this. Press Edit, then Connect.';
      if (got.me.trouble || got.me.state !== 'Connected') return got.me.trouble || got.me.state;
      if (got.part.contact === false) return 'No good contact with the skin.';
      return got.part.read(now())[s.field] == null ? 'Listening…' : '';
    },
  };
}
