// How a cue list runs as a whole: what happens after the last cue, cues that run
// together with the one above, cues that only play when called, songs (a named
// stretch of the list), jumps taken a set number of times, an interlude that
// comes round every few minutes, and an attract cue for an unattended studio.
// Pure logic, so it is unit tested in Node; app.js takes the cues.

import { elapsedFromClock, readClockOrigin } from './show-clock.js';

export const SHOW_ENDS = [
  ['loop', 'Start again from the top'],
  ['hold', 'Stay on the last cue'],
  ['black', 'Fade to black'],
  ['one', 'Repeat every cue until Go'],
];
export const SONG_ENDS = [
  ['next', 'Go on to the next cue'],
  ['wait', 'Hold its last cue until Go'],
  ['loop', 'Repeat this song until Go'],
];
const has = (list, v) => list.some(([id]) => id === v);
const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;

export const defaultFlow = () => ({ end: 'loop', startup: false, idle: { minutes: 0, cue: 0 }, interlude: { minutes: 0, cue: 0 } });

// The show's flow settings, cleaned. A show without them gets the defaults.
export function validateFlow(raw) {
  const flow = defaultFlow();
  if (raw === undefined || raw === null) return flow;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid show flow.');
  if (raw.end !== undefined) {
    if (!has(SHOW_ENDS, raw.end)) throw new Error('Invalid end of the cue list.');
    flow.end = raw.end;
  }
  flow.startup = raw.startup === true;
  for (const key of ['idle', 'interlude']) {
    const part = raw[key];
    if (part === undefined) continue;
    if (!part || typeof part.minutes !== 'number' || !(part.minutes >= 0 && part.minutes <= 1440) || !int(part.cue, 0, 9999))
      throw new Error('Invalid ' + key + ' cue.');
    flow[key] = { minutes: Math.round(part.minutes * 100) / 100, cue: part.cue };
  }
  return flow;
}
// Only what differs from the defaults is saved, so older shows keep their exact text.
export function packFlow(flow) {
  const out = {};
  if (flow.end !== 'loop') out.end = flow.end;
  if (flow.startup) out.startup = true;
  for (const key of ['idle', 'interlude']) if (flow[key].minutes > 0) out[key] = { ...flow[key] };
  return Object.keys(out).length ? out : undefined;
}

// The flow fields of a cue, cleaned (used by readCueOptions).
export function readCueFlow(c) {
  const out = {};
  for (const key of ['group', 'skip']) {
    if (c[key] === undefined) continue;
    if (typeof c[key] !== 'boolean') throw new Error('Invalid cue flow.');
    if (c[key]) out[key] = true;
  }
  if (c.jumpTimes !== undefined) {
    if (!int(c.jumpTimes, 0, 999)) throw new Error('Invalid number of jumps.');
    if (c.jumpTimes) out.jumpTimes = c.jumpTimes;
  }
  if (c.bpm !== undefined) {
    if (typeof c.bpm !== 'number' || !(c.bpm >= 20 && c.bpm <= 300)) throw new Error('A cue tempo is 20 to 300 BPM.');
    out.bpm = Math.round(c.bpm * 10) / 10;
  }
  if (c.song !== undefined) {
    if (typeof c.song !== 'string' || c.song.length > 72) throw new Error('Invalid song name.');
    if (c.song.trim()) out.song = c.song.trim();
  }
  if (out.song) {
    if (c.songEnd !== undefined) {
      if (!has(SONG_ENDS, c.songEnd)) throw new Error('Invalid end of a song.');
      if (c.songEnd !== 'next') out.songEnd = c.songEnd;
    }
    if (c.songNote !== undefined) {
      if (!int(c.songNote, 0, 127)) throw new Error('A song note is 0 to 127.');
      out.songNote = c.songNote;
    }
    if (c.songClock) out.songClock = readClockOrigin(c.songClock);
  }
  return out;
}

// A grouped cue runs with the cue above it, so the first cue is never grouped.
export const isGrouped = (cues, i) => i > 0 && !!cues[i]?.group;
// Whether the list plays this cue on its way through.
export const inFlow = (cues, i) => !isGrouped(cues, i) && !cues[i]?.skip;
// How long a cue takes up in the running order.
export const cueSpan = (cues, i) => (inFlow(cues, i) ? cues[i].seconds : 0);
// The cues that run together with cue i.
export function groupOf(cues, i) {
  const out = [];
  for (let k = i + 1; k < cues.length && cues[k].group; k++) out.push(k);
  return out;
}
// Passed to nextNavigation: leaves out grouped and called-only cues, unless
// that would leave nothing to play.
export function skipper(cues) {
  const any = cues.some((_, i) => inFlow(cues, i));
  return (i) => (any ? !inFlow(cues, i) : isGrouped(cues, i));
}

// Songs: each cue with a song name starts one, which runs to the next such cue.
export function songsOf(cues) {
  const songs = [];
  cues.forEach((c, i) => {
    if (c.song) songs.push({ name: c.song, start: i, end: i, seconds: 0, onEnd: c.songEnd || 'next', note: c.songNote ?? null, clock: c.songClock || '' });
    const song = songs.at(-1);
    if (!song) return;
    song.end = i;
    song.seconds += cueSpan(cues, i);
  });
  return songs;
}
export const songAt = (songs, index) => songs.findIndex((s) => index >= s.start && index <= s.end);

// The song a timecode falls in, for songs that have their own start timecode:
// the one that started last. Returns { index, elapsed } like locateCue, null
// between songs, or undefined when no song has a timecode.
export function locateSong(cues, clock) {
  const timed = songsOf(cues).filter((s) => s.clock);
  if (!timed.length) return undefined;
  let best = null;
  for (const song of timed) {
    let elapsed;
    try {
      elapsed = elapsedFromClock(clock, song.clock);
    } catch {
      continue; // This start address does not exist at the incoming frame rate.
    }
    if (!best || elapsed < best.elapsed) best = { song, elapsed };
  }
  if (!best) return null;
  let rest = best.elapsed;
  for (let i = best.song.start; i <= best.song.end; i++) {
    const span = cueSpan(cues, i);
    if (rest < span) return { index: i, elapsed: rest };
    rest -= span;
  }
  return null;
}

// What happens when the running cue is done. `manual` is a Go press.
//   next    go on in the usual order (jumps included)
//   repeat  play this cue again
//   cue     take the cue in `index`
//   hold    stay here until Go
//   finish  the list is over
export function endOfCue(cues, index, { end = 'loop', order = 'ordered', visited = [], manual = false, jumping = false } = {}) {
  if (!cues[index]) return { kind: 'next' };
  if (!manual && end === 'one') return { kind: 'repeat' };
  if (jumping) return { kind: 'next' };
  const skip = skipper(cues);
  const playable = cues.map((_, i) => i).filter((i) => !skip(i));
  if (!manual && order === 'ordered') {
    const songs = songsOf(cues);
    const song = songs[songAt(songs, index)];
    const last = song && !playable.some((i) => i > index && i <= song.end);
    if (last && song.onEnd === 'wait') return { kind: 'hold' };
    if (last && song.onEnd === 'loop') return { kind: 'cue', index: playable.find((i) => i >= song.start && i <= song.end) ?? song.start };
  }
  if (end === 'hold' || end === 'black') {
    const over = order === 'shuffle' ? playable.every((i) => visited.includes(i)) : !playable.some((i) => i > index);
    if (over) return { kind: 'finish', black: end === 'black' };
  }
  return { kind: 'next' };
}

// Counts how often each cue's jump was taken, for jumps with a set number of times.
export function createJumpCounter() {
  const taken = new Map();
  return {
    // Whether the cue still jumps. Asking does not count.
    ready: (cue, index) => !cue?.jumpTimes || (taken.get(index) || 0) < cue.jumpTimes,
    // Called when the show leaves a cue, by its jump or not.
    leave(cue, index, jumped) {
      if (!cue?.jumpTimes) return;
      if (jumped) taken.set(index, (taken.get(index) || 0) + 1);
      else taken.delete(index); // The next time round the jumps start again.
    },
    reset: () => taken.clear(),
  };
}

// Comes due after so many minutes of a running list; the caller plays the
// interlude cue and then goes back.
export function createInterval() {
  let seconds = 0;
  return {
    tick(dt, minutes) {
      if (!(minutes > 0)) {
        seconds = 0;
        return false;
      }
      seconds += dt;
      if (seconds < minutes * 60) return false;
      seconds = 0;
      return true;
    },
    reset: () => (seconds = 0),
  };
}

// Idle watch: true once when nobody touched the studio, and no sound was heard,
// for so many minutes. active() marks activity and says whether it ends an idle spell.
export function createIdleWatch(now = 0) {
  let last = now,
    idle = false;
  return {
    active(at) {
      last = at;
      const was = idle;
      idle = false;
      return was;
    },
    tick(at, minutes) {
      if (!(minutes > 0)) {
        last = at;
        idle = false;
        return false;
      }
      if (idle || at - last < minutes * 60000) return false;
      idle = true;
      return true;
    },
    get idle() {
      return idle;
    },
  };
}

// How far a run is from its plan, in seconds: positive is late. `playedFor` is
// the time since the first cue was taken.
export function runDelay(cues, startIndex, index, elapsed, playedFor) {
  if (index < startIndex) return null;
  let plan = 0;
  for (let i = startIndex; i < index; i++) plan += cueSpan(cues, i);
  // Inside a cue the show is on time until its hold has run out.
  const expected = plan + Math.min(elapsed, cues[index]?.seconds || 0);
  return Math.round(playedFor - expected);
}

// After cues moved or were removed: jumps and flow cues point at a cue by its
// place, so they follow it. order[new place] is the old place, or -1 for a new cue.
export function followMoves(cues, flow, order) {
  for (const cue of cues) {
    if (cue.jump === undefined) continue;
    const to = order.indexOf(cue.jump);
    if (to >= 0) cue.jump = to;
    else {
      delete cue.jump;
      delete cue.jumpTimes;
    }
  }
  if (!flow) return;
  for (const key of ['idle', 'interlude']) {
    if (!flow[key].minutes) continue;
    const to = order.indexOf(flow[key].cue);
    flow[key] = to >= 0 ? { ...flow[key], cue: to } : { minutes: 0, cue: 0 };
  }
}
