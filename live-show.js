// Several people editing one saved show at the same time (shared_shows.py keeps
// it). Every studio holds the version it last agreed on with the server (`base`).
// Changes made here are sent as differences from it; changes made elsewhere are
// combined with what is unsent here, then put into the running studio.
import { applyOps, diff, mergeShow, mergeText, same } from './show-merge.js';

// What is on screen here, at which size, and where this studio sends its network
// outputs stay its own. So does which projector is picked on the Projection page.
export const OWN_KEYS = ['scene', 'controls', 'network', 'resolution'];
export const AREAS = [
  ['cues', 'Cue list'],
  ['mapping', 'Projection and plan'],
  ['scenes', 'Scenes and clips'],
  ['rest', 'Everything else'],
];
const SEND_MS = 250;
const RETRY_MS = [500, 1000, 2000, 5000, 10000];

/** The show as the server keeps it: this studio's version with the shared copy of what is not shared. */
export function toShared(show, base) {
  const out = JSON.parse(JSON.stringify(show));
  for (const key of OWN_KEYS) {
    if (base[key] === undefined) delete out[key];
    else out[key] = base[key];
  }
  if (out.projection && base.projection) out.projection.selected = base.projection.selected ?? 0;
  return out;
}
/** The other way: a shared version with this studio's own picture kept, as long as its scene is still there. */
export function toOwn(shared, mine) {
  const out = { ...shared };
  // A look that the shared show no longer has (or never took) cannot stay on screen.
  const id = mine.scene,
    gone = typeof id === 'string' && id.startsWith('user-') && !shared.assets?.some((a) => a.id === id);
  for (const key of OWN_KEYS) if (mine[key] !== undefined && !(gone && key === 'scene')) out[key] = mine[key];
  const { selected } = mine.projection || {};
  if (out.projection?.outputs && selected !== undefined) out.projection = { ...out.projection, selected: Math.min(selected, out.projection.outputs.length - 1) };
  return out;
}

export function newClientId(random = globalThis.crypto) {
  return Array.from(random.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * studio: { show(): the show object now, open(show): opens a show, true when it did,
 * take(show, cueNow, before): puts a combined version in place, or answers false when
 * the show here is no longer the one it was combined with, busy(): true during a drag,
 * uploading(text): whether a clip named in the text is still being copied to the server }.
 * keepWhenLost: somebody else taking over the editing ends the session here when
 * changes are unsent, instead of undoing them (machine-edit.js).
 * on: { people(state), status(text), say(message), ended(reason), notice(text), code() }.
 */
export function createLiveShow({ request, studio, on, keepWhenLost = false, watching = 'This show was shared with you to look at. Your change was undone.', wait = (ms) => new Promise((r) => setTimeout(r, ms)), client = newClientId() }) {
  let show = 0, // the id of the saved show, 0 while not in one
    room = '',
    version = 0,
    base = null, // { show, code }
    settled = null, // what this studio made of `base`; null while something here is unsent
    code = {},
    seen = { people: 0, said: 0 },
    people = { members: [], locks: {}, edit: false, own: false },
    run = 0, // goes up when a session starts or ends, so late answers are dropped
    timer = 0,
    failing = 0,
    queue = Promise.resolve();

  // One thing at a time: sending and taking in never overlap.
  const inTurn = (work) => (queue = queue.then(work, work));
  const mine = () => ({ show: toShared(studio.show(), base.show), code });

  // Opening a show fills in and rounds some of it. That alone is not a change to send.
  const unsent = () => !settled || !same(mine(), settled);

  // `fresh`: a room that just opened, which does not have the texts yet that were written before.
  async function settle(theirs, at, fresh = false) {
    let before, waiting, next;
    // Somebody may change something here while the combined show is being read.
    for (let i = 0; ; i++) {
      const own = studio.show();
      before = mine();
      waiting = unsent();
      const merged = mergeShow(base.show, before.show, theirs.show);
      next = merged.show;
      if (same(next, before.show) || (await take(next, merged.cueNow, own))) break;
      if (i > 50) throw Object.assign(new Error('This studio is too busy to take in the changes of the others.'), { combine: true });
      await wait(100);
    }
    const nextCode = { ...theirs.code };
    // From the text as it is by now: somebody may have typed on while the show was read.
    for (const [name, text] of Object.entries(code)) {
      const was = base.code[name];
      if (nextCode[name] === undefined ? fresh || text !== was : text !== was)
        nextCode[name] = nextCode[name] === undefined ? text : mergeText(was || '', text, nextCode[name]);
    }
    waiting ||= !same(nextCode, theirs.code);
    base = theirs;
    version = at;
    code = nextCode;
    settled = waiting ? null : mine();
    on.code();
  }
  async function take(next, cueNow, own) {
    try {
      return (await studio.take(toOwn(next, own), cueNow, own)) !== false;
    } catch (e) {
      throw Object.assign(new Error('The changes of the others could not be put in here. ' + e.message), { combine: true });
    }
  }
  async function quiet(mark) {
    // Not under somebody's hands: wait for the drag to end, but not for ever.
    for (let i = 0; i < 40 && studio.busy() && mark === run; i++) await wait(100);
  }

  function changed() {
    if (!show || !base) return;
    clearTimeout(timer);
    const mark = run;
    timer = setTimeout(() => sendSoon(mark), SEND_MS);
  }
  const sendSoon = (mark) => inTurn(() => send(mark)).catch((e) => mark === run && end(e.message));
  async function send(mark) {
    if (mark !== run || !unsent()) return;
    const now = mine();
    const ops = diff(base, now);
    if (!ops.length) return void (settled = now);
    // The others look for a new clip on the server, so it goes there first.
    if (studio.uploading?.(JSON.stringify(ops))) {
      timer = setTimeout(() => sendSoon(mark), 500);
      return;
    }
    if (!people.edit) return undo(watching);
    try {
      const answer = await request('live/change', { show, client, room, version, ops });
      if (mark !== run) return;
      base = settled = now;
      version = answer.version;
      if (failing) on.status('');
      failing = 0;
      // More may have happened while it was on its way.
      if (unsent()) changed();
    } catch (e) {
      if (mark !== run) return;
      if (e.status === 409) return; // Somebody was first; their change is on its way and the rest is sent after it.
      if (keepWhenLost && e.status === 423) return end(e.message);
      if (e.status === 423 || e.status === 403) return undo(e.message + ' Your change was undone.');
      if (e.status === 413 || e.status === 422) return undo(e.message);
      if (e.status === 410 || e.status === 404 || e.status === 401) return; // The listening side deals with it.
      on.status('No answer from the server. Your changes are kept here and sent when it is back.');
      failing++;
      timer = setTimeout(() => sendSoon(mark), RETRY_MS[Math.min(failing, RETRY_MS.length) - 1]);
    }
  }
  async function undo(why) {
    on.notice(why);
    code = { ...base.code };
    for (let i = 0; i < 50; i++) {
      const now = studio.show();
      if (await take(base.show, mergeShow(now, now, base.show).cueNow, now)) break;
      await wait(100);
    }
    settled = mine();
    on.code();
  }

  function takePeople(answer) {
    if (!answer.members) return;
    if (keepWhenLost && people.edit && !answer.edit && base && unsent()) return end('Somebody else is editing this show now.');
    seen.people = answer.people;
    people = { ...people, members: answer.members, locks: answer.locks, edit: answer.edit, own: answer.own, trouble: answer.trouble };
    on.people(people);
  }
  async function listen(mark) {
    let lost = 0;
    while (mark === run) {
      try {
        const q = new URLSearchParams({ show, client, room, version, people: seen.people, said: seen.said });
        const answer = await request('live/wait?' + q);
        if (mark !== run) return;
        if (lost) on.status('');
        lost = 0;
        takePeople(answer);
        for (const s of answer.says || []) on.say(s);
        seen.said = answer.said;
        if (answer.version > version || answer.doc)
          await inTurn(async () => {
            await quiet(mark);
            if (mark !== run || answer.version <= version) return;
            let theirs = answer.doc || base;
            for (const c of answer.changes || []) {
              if (c.version <= version) continue;
              theirs = applyOps(theirs, c.ops);
              // A change from here whose answer was lost: taken in already, not somebody else's.
              if (!answer.doc && c.from === client && c.version === version + 1) {
                base = theirs;
                version = c.version;
                settled = null;
              }
            }
            await settle(theirs, answer.version);
            if (unsent()) changed();
          });
      } catch (e) {
        if (mark !== run) return;
        if (e.combine) return end(e.message);
        if (e.status === 404 || e.status === 401 || e.status === 403) return end(e.status === 401 ? 'You are signed out.' : e.message);
        if (e.status === 410) {
          // The server started again, or this computer slept: go back in with what changed here meanwhile.
          try {
            await inTurn(() => enter(mark));
            on.status('');
            lost = 0;
            continue;
          } catch (again) {
            if (mark !== run) return;
            if (again.status === 404 || again.status === 401) return end(again.message);
            if (again.combine) return end(again.message);
          }
        }
        if (++lost === 2) on.status('No answer from the server. Your changes are kept here and sent when it is back.');
        await wait(RETRY_MS[Math.min(lost, RETRY_MS.length) - 1]);
      }
    }
  }
  async function enter(mark) {
    const answer = await request('live/join', { show, client });
    if (mark !== run) return;
    const fresh = answer.room !== room && people.edit;
    room = answer.room;
    seen = { people: 0, said: answer.said };
    people = { ...people, name: answer.name, owner: answer.owner };
    await settle(answer.doc, answer.version, fresh);
    takePeople(answer);
    if (unsent()) changed();
  }
  /** The show here in place of the shared one, as one change. */
  async function sendAll(mark) {
    const { show: now } = mine();
    const ops = Object.keys(now)
      .filter((k) => k !== 'format' && k !== 'version' && !same(now[k], base.show[k]))
      .map((k) => ({ p: ['show', k], v: now[k] }));
    for (const k of Object.keys(base.show)) if (!(k in now)) ops.push({ p: ['show', k], x: 1 });
    if (!ops.length) return true;
    while (mark === run && studio.uploading?.(JSON.stringify(ops))) await wait(500);
    if (mark !== run) return false;
    const answer = await request('live/change', { show, client, room, version, ops });
    base = settled = { show: now, code };
    version = answer.version;
    return true;
  }
  function end(reason) {
    if (!show) return;
    show = 0;
    run++;
    clearTimeout(timer);
    base = settled = null;
    people = { members: [], locks: {}, edit: false, own: false };
    on.ended(reason);
  }

  return {
    client,
    get active() {
      return show > 0;
    },
    /** While the show of the others is being opened here. */
    get joining() {
      return show > 0 && !base;
    },
    get show() {
      return show;
    },
    get people() {
      return people;
    },
    /**
     * Joins a live show. Its version is opened here, or with `push` the show here
     * takes its place for everybody, once all its files are there.
     */
    async start(id, { push = null } = {}) {
      if (show) await this.leave();
      const mark = ++run;
      show = id;
      base = null;
      try {
        const answer = await request('live/join', { show, client });
        if (mark !== run) return false;
        room = answer.room;
        version = answer.version;
        seen = { people: 0, said: answer.said };
        people = { members: [], locks: {}, name: answer.name, owner: answer.owner };
        // The version of the room replaces what was open here.
        if (!(await (push ? push(answer) : studio.open(answer.doc.show, answer)))) {
          show = 0;
          run++;
          request('live/leave', { show: id, client }).catch(() => {});
          return false;
        }
        if (mark !== run) return false;
        base = answer.doc;
        code = { ...base.code };
        settled = push ? null : mine();
        takePeople(answer);
        on.code();
        if (push) {
          void listen(mark); // Files can take longer than the room waits for a silent studio.
          return await inTurn(() => sendAll(mark));
        }
      } catch (e) {
        if (mark === run) {
          show = 0;
          run++;
        }
        throw e;
      }
      void listen(mark);
      return true;
    },
    async leave() {
      if (!show) return;
      const id = show,
        mark = run;
      clearTimeout(timer);
      await inTurn(() => send(mark));
      if (mark !== run) return;
      end('');
      await request('live/leave', { show: id, client }).catch(() => {});
    },
    changed,
    texts: () => code,
    writeText(name, text) {
      code = { ...code };
      if (text === undefined) delete code[name];
      else code[name] = text;
      changed();
    },
    place: (at) => (show ? request('live/place', { show, client, at }).catch(() => {}) : null),
    hold: (area, held) => request('live/hold', { show, client, area, on: held }),
    say: (data) => (show && people.edit ? request('live/say', { show, client, data }).catch(() => {}) : null),
    /** For leaving the page: the request outlives it. */
    goodbye: () => (show ? request('live/leave', { show, client }, { keepalive: true }).catch(() => {}) : null),
  };
}
