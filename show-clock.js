// MIDI Time Code transmits eight quarter frames for each complete SMPTE address.
export const RATES = [
  { nominal: 24, fps: 24 },
  { nominal: 25, fps: 25 },
  { nominal: 30, fps: 30000 / 1001, drop: true },
  { nominal: 30, fps: 30 },
];
// The clock of an Art-Net timecode message; its types are the MIDI rates in order.
export function clockFromArtnet({ hours, minutes, seconds, frames, type }) {
  const rate = RATES[type];
  const frame = rate ? frameNumber(hours, minutes, seconds, frames, rate) : null;
  return frame === null ? null : { frame, rate };
}
export function readClockOrigin(value = '00:00:00:00') {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d[:;][0-2]\d$/.test(value))
    throw Error('Use a show start time from 00:00:00:00 to 23:59:59:29.');
  return value;
}
function frameNumber(hours, minutes, seconds, frame, rate) {
  if (
    hours > 23 ||
    minutes > 59 ||
    seconds > 59 ||
    frame >= rate.nominal ||
    (rate.drop && minutes % 10 !== 0 && seconds === 0 && frame < 2)
  )
    return null;
  const totalMinutes = hours * 60 + minutes;
  const skipped = rate.drop ? 2 * (totalMinutes - Math.floor(totalMinutes / 10)) : 0;
  return (totalMinutes * 60 + seconds) * rate.nominal + frame - skipped;
}
export const dayFrames = (rate) => rate.nominal * 86400 - (rate.drop ? 2592 : 0);
export function elapsedFromClock(clock, origin) {
  const { rate, frame } = clock;
  const parts = readClockOrigin(origin).split(/[:;]/).map(Number);
  const start = frameNumber(...parts, rate);
  if (start === null) throw Error('The show start address is invalid at the incoming frame rate.');
  return ((frame - start + dayFrames(rate)) % dayFrames(rate)) / rate.fps;
}
// The hours, minutes, seconds and frames that a frame number is written as.
export function addressOf({ frame, rate }) {
  let nominal = frame;
  if (rate.drop) {
    const rest = frame % 17982;
    nominal += 18 * Math.floor(frame / 17982) + 2 * Math.max(0, Math.floor((rest - 2) / 1798));
  }
  const whole = Math.floor(nominal / rate.nominal);
  return { hours: Math.floor(whole / 3600), minutes: Math.floor(whole / 60) % 60, seconds: whole % 60, frames: nominal % rate.nominal };
}
export function clockLabel(clock) {
  const { hours, minutes, seconds, frames } = addressOf(clock);
  const pad = (n) => String(n).padStart(2, '0');
  return [hours, minutes, seconds].map(pad).join(':') + (clock.rate.drop ? ';' : ':') + pad(frames);
}
// The frame number, with its fraction, so many seconds after a start address.
export function elapsedToFrame(seconds, origin, rate) {
  const start = frameNumber(...readClockOrigin(origin).split(/[:;]/).map(Number), rate);
  if (start === null) return null;
  const day = dayFrames(rate);
  return (((start + seconds * rate.fps) % day) + day) % day;
}
export function createQuarterFrameDecoder() {
  const parts = new Uint8Array(8);
  let direction = 0,
    count = 0,
    next = -1;
  function reset() {
    direction = 0;
    count = 0;
    next = -1;
  }
  return {
    reset,
    read(bytes) {
      if (
        bytes?.length !== 2 ||
        bytes[0] !== 0xf1 ||
        !Number.isInteger(bytes[1]) ||
        bytes[1] < 0 ||
        bytes[1] > 127
      )
        return null;
      const type = bytes[1] >> 4;
      if (!count || type !== next) {
        reset();
        if (type !== 0 && type !== 7) return null;
        direction = type === 0 ? 1 : -1;
      }
      parts[type] = bytes[1] & 15;
      count++;
      next = type + direction;
      if (count < 8) return null;
      const shift = direction * 2;
      reset();
      if (parts[1] > 1 || parts[3] > 3 || parts[5] > 3 || parts[7] > 7) return null;
      const rate = RATES[parts[7] >> 1];
      const frame = frameNumber(
        parts[6] + 16 * (parts[7] & 1),
        parts[4] + 16 * parts[5],
        parts[2] + 16 * parts[3],
        parts[0] + 16 * parts[1],
        rate,
      );
      if (frame === null) return null;
      return { frame: (frame + shift + dayFrames(rate)) % dayFrames(rate), rate };
    },
  };
}
// Cues that run with the one above, or only when called, take no time of their own.
const span = (cue, index) => ((cue.group && index > 0) || cue.skip ? 0 : cue.seconds);
export function locateCue(cues, seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  let start = 0;
  for (const [index, cue] of cues.entries()) {
    const length = span(cue, index);
    if (seconds < start + length) return { index, elapsed: seconds - start };
    start += length;
  }
  return null;
}
// Which frame rate a stream of addresses counts in. A pitched source plays its
// frames faster or slower, so the speed it arrives at says little; the frame
// numbers it uses say it all. Until a second has gone by, the speed has to do.
export function createRateGuess() {
  let top = -1,
    last = -1,
    known = null;
  return {
    rate({ frames, drop }, fps) {
      if (drop) return RATES[2];
      if (last >= 0 && frames < last && last - frames > 12) {
        // Wrapped round: the highest number of this second tells the rate.
        known = top >= 28 ? RATES[3] : top === 24 ? RATES[1] : top === 23 ? RATES[0] : known;
        top = -1;
      }
      last = frames;
      top = Math.max(top, frames);
      if (known && top >= known.nominal) known = null; // The source changed to a higher rate.
      return known || (Math.abs(fps - 24) < 0.6 ? RATES[0] : Math.abs(fps - 25) < 0.6 ? RATES[1] : RATES[3]);
    },
  };
}

// Where a followed source is, and how fast it runs: 1 is normal, 1.04 a deck
// pitched up 4%. When the source drops out it is carried on at that speed for as
// long as asked (freewheel), so a loose cable is not seen.
export function createChase() {
  let seconds = 0,
    at = 0,
    speed = 1,
    history = [];
  return {
    feed(position, now) {
      const jump = at ? position - (seconds + ((now - at) / 1000) * speed) : 0;
      if (!at || Math.abs(jump) > 0.5 || now - at > 1000) history = []; // Relocated.
      history.push([now, position]);
      while (history.length > 2 && now - history[0][0] > 3000) history.shift();
      const [t0, p0] = history[0];
      if (now - t0 > 700) {
        const v = (position - p0) / ((now - t0) / 1000);
        if (v > 0.4 && v < 2.5) speed = v;
      } else if (history.length === 1) speed = 1;
      seconds = position;
      at = now;
    },
    // The carried-on position, or null once the freewheel time is over.
    coast(now, limit) {
      if (!at || now - at > limit * 1000) return null;
      return seconds + ((now - at) / 1000) * speed;
    },
    reset() {
      at = 0;
      history = [];
      speed = 1;
    },
    get speed() {
      return speed;
    },
  };
}

// options() returns { freewheel: seconds, offset: ms }. locateSong(clock) finds the
// cue of a song with a start timecode of its own.
export function mountShowClock({ node, cues, locate, getOrigin, setOrigin, locateSong = () => undefined, options = () => ({ freewheel: 0, offset: 0 }) }) {
  const position = node('cue-position'),
    start = node('cue-clock-origin'),
    follow = node('cue-chase'),
    status = node('cue-clock-state');
  const chase = createChase();
  const waiting = 'Waiting for timecode.';
  let last = 0,
    lastClock = null,
    coasting = false;
  function forget() {
    last = 0;
    lastClock = null;
    coasting = false;
    chase.reset();
  }
  function disarm() {
    follow.checked = false;
    forget();
    status.textContent = '';
  }
  function takeAt(seconds, fromClock) {
    const hit = locateCue(cues(), seconds);
    if (!hit) return false;
    locate(hit, fromClock);
    return true;
  }
  // A clock this many seconds later, for the offset and for carrying on.
  const shifted = (clock, seconds) => {
    const day = dayFrames(clock.rate);
    return { rate: clock.rate, frame: (((clock.frame + Math.round(seconds * clock.rate.fps)) % day) + day) % day };
  };
  function chaseTo(clock) {
    // Songs with their own start timecode take over from the show start.
    const song = locateSong(clock);
    if (song) locate(song, true);
    return !!song || (song === undefined && takeAt(elapsedFromClock(clock, getOrigin()), true));
  }
  node('cue-locate').onclick = () => {
    disarm();
    try {
      if (!takeAt(position.valueAsNumber, false))
        throw Error('Enter an elapsed time inside the cue list.');
      status.textContent = 'Located at ' + position.value + ' s.';
    } catch (e) {
      status.textContent = e.message;
    }
  };
  start.onchange = () => {
    try {
      setOrigin(readClockOrigin(start.value.trim()));
      status.textContent = follow.checked ? waiting : '';
    } catch (e) {
      status.textContent = e.message;
      start.value = getOrigin();
    }
  };
  follow.onchange = () => {
    forget();
    status.textContent = follow.checked ? waiting : '';
  };
  return {
    get following() {
      return follow.checked;
    },
    disarm,
    restore() {
      disarm();
      start.value = getOrigin();
    },
    portChanged() {
      if (follow.checked) {
        forget();
        status.textContent = waiting;
      }
    },
    receive(raw) {
      if (!follow.checked || !raw) return;
      last = performance.now();
      coasting = false;
      const clock = shifted(raw, options().offset / 1000);
      lastClock = clock;
      try {
        chase.feed(clock.frame / clock.rate.fps, last);
        const pitch = Math.abs(chase.speed - 1) > 0.004 ? ' · running at ' + (chase.speed * 100).toFixed(1) + '%' : '';
        status.textContent = clockLabel(raw) + (chaseTo(clock) ? ' · cue chase' + pitch : ' · outside the cue list');
      } catch (e) {
        status.textContent = e.message;
      }
    },
    tick(now) {
      if (!follow.checked || !last || now - last <= 250) return;
      const { freewheel } = options();
      const on = freewheel > 0 ? chase.coast(now, freewheel) : null;
      if (on !== null) {
        coasting = true;
        try {
          chaseTo(shifted(lastClock, ((now - last) / 1000) * chase.speed));
        } catch {}
        status.textContent = 'No timecode · carrying on for ' + Math.max(0, Math.ceil(freewheel - (now - last) / 1000)) + ' s.';
      } else if (coasting || now - last > 650) {
        status.textContent = 'Timecode stopped · holding cue position.';
        forget();
      }
    },
  };
}

// Converts a decoded LTC address into the clock shape that receive() takes, so LTC
// can chase cues exactly like MIDI timecode. `fps` is the measured frame rate; a
// createRateGuess() reads the rate from the frame numbers instead.
export function clockFromAddress(address, fps, guess = createRateGuess()) {
  const rate = guess.rate(address, fps);
  const frame = frameNumber(address.hours, address.minutes, address.seconds, address.frames, rate);
  return frame === null ? null : { frame, rate };
}
