// Several studios as one (studios.py). A follower copies the lead's cue, scene,
// play, freeze, blackout and sliders. A backup does the same in the dark and
// takes over when the lead has been silent for some seconds.

// The lead's cue counts when it changes. A follower's own timer may take the
// next cue a moment before the lead does; only a difference that stays is put right.
const SETTLE_MS = 3000;
const FIRST_WAIT = 60;
const LATE_MS = 1500;

/** Follows one lead. `studio` gives the state now and does the changes. Pure apart from it. */
export function createFollower({ studio, now = () => performance.now() }) {
  let before = {},
    apartSince = 0;
  const changed = (key, value) => JSON.stringify(before[key]) !== JSON.stringify(value);

  return {
    reset() {
      before = {};
      apartSince = 0;
    },
    follow(lead) {
      const mine = studio.state();
      const sameShow = lead.show === mine.show;
      const problems = [];
      const cue = Number.isInteger(lead.cueIndex) ? lead.cueIndex : -1;
      const together = cue >= 0 ? cue === mine.cueIndex : mine.cueIndex < 0 && lead.sceneId === mine.sceneId;
      if (together) apartSince = 0;
      else apartSince ||= now();
      if (!sameShow) problems.push('The lead has another show open: ' + (lead.show || 'without a name') + '.');
      if (!together && (changed('cueIndex', lead.cueIndex) || changed('sceneId', lead.sceneId) || now() - apartSince > SETTLE_MS)) {
        apartSince = now();
        const why = cue >= 0 && sameShow ? studio.takeCue(cue) : cue < 0 ? studio.takeScene(lead.sceneId) : '';
        if (why) problems.push(why);
      }
      for (const key of ['playing', 'blackout', 'frozen'])
        if (typeof lead[key] === 'boolean' && lead[key] !== mine[key]) studio.toggle(key);
      for (const [id, value] of Object.entries(lead.controls || {}))
        if (before.controls?.[id] !== value && Number.isFinite(value) && mine.controls[id] !== value) studio.setControl(id, value);
      (lead.macros || []).forEach((value, i) => {
        if (before.macros?.[i] !== value && Number.isFinite(value)) studio.setMacro(i, value);
      });
      if (lead.bpm > 0 && changed('bpm', lead.bpm)) studio.setTempo(lead.bpm);
      before = structuredClone(lead);
      return problems[0] || '';
    },
  };
}

/** Whether a backup is dark, and when it takes over. Pure. */
export function createStandby({ now = () => performance.now() } = {}) {
  let role = 'off',
    seconds = 5,
    heard = now(),
    met = false,
    tookOver = false,
    looked = now(),
    late = false;
  return {
    configure(nextRole, wait) {
      seconds = wait;
      if (nextRole === role) return;
      role = nextRole;
      heard = now();
      met = false;
      tookOver = false;
    },
    heard() {
      heard = now();
      met = true;
    },
    takeOver() {
      tookOver = role === 'backup';
    },
    standBy() {
      tookOver = false;
      heard = now();
    },
    // True once, at the moment it takes over by itself. A page that stood still
    // for a moment has words from the lead waiting unread, so the first look
    // after that does not count.
    tick() {
      const gap = now() - looked;
      looked = now();
      late = gap > LATE_MS && !late;
      if (late) return false;
      if (role !== 'backup' || tookOver || now() - heard < this.wait * 1000) return false;
      tookOver = true;
      return true;
    },
    // A lead that was never there gets longer: this computer may just have started first.
    get wait() {
      return met ? seconds : Math.max(FIRST_WAIT, seconds);
    },
    get dark() {
      return role === 'backup' && !tookOver;
    },
    // A backup in charge no longer listens: the lead may come back with an old state.
    get listening() {
      return role === 'follow' || (role === 'backup' && !tookOver);
    },
    get tookOver() {
      return tookOver;
    },
    get silence() {
      return (now() - heard) / 1000;
    },
  };
}

export function peerText(p) {
  if (!p.ok) return p.error || 'No answer';
  const doing = p.role === 'backup' ? (p.live ? 'Backup, now in charge' : 'Backup, standing by') : 'Following';
  const at = Number.isInteger(p.cueIndex) && p.cueIndex >= 0 ? 'cue ' + (p.cueIndex + 1) : p.scene;
  return [doing, p.show, at].filter(Boolean).join(' · ') + (p.sending ? ' · receiving the show…' : p.error ? ' · ' + p.error : '');
}

export function createLinkedStudios({ settings, bridge, studio, packShow, openShow, notify, announce, onDark }) {
  const standby = createStandby();
  const follower = createFollower({ studio });
  let problem = '',
    dark = false,
    opening = false,
    host = null;
  const check = () => {
    if (standby.dark === dark) return;
    dark = standby.dark;
    onDark(dark);
    paint();
  };
  const configure = () => {
    standby.configure(settings.get('studios.role'), settings.get('studios.takeover'));
    follower.reset();
    problem = '';
    check();
  };
  const timer = setInterval(() => {
    if (standby.tick()) {
      announce('The lead studio is silent. This backup is now in charge.');
      notify('The lead studio went silent. This backup is now in charge.');
      check();
    }
    paint();
  }, 500);

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const button = (text, run) => {
    const b = el('button', 'secondary', text);
    b.type = 'button';
    b.onclick = run;
    return b;
  };
  const banner = el('div', 'standby-banner');
  banner.id = 'standby-banner';
  banner.setAttribute('role', 'status');
  const bannerText = el('span');
  banner.append(bannerText, button('Take over now', takeOver));
  banner.hidden = true;

  function takeOver() {
    standby.takeOver();
    check();
    announce('This backup is now in charge.');
  }

  function paint() {
    const role = settings.get('studios.role');
    banner.hidden = !standby.dark;
    if (standby.dark) bannerText.textContent = standby.silence < 3 ? 'Standing by as backup. Outputs are dark.' : 'No word from the lead for ' + Math.round(standby.silence) + ' s. Taking over at ' + standby.wait + ' s.';
    if (!host?.isConnected) return;
    const info = bridge.available ? bridge.status().info?.studios : null;
    const { note, list, lead, back } = host.parts;
    lead.hidden = role !== 'lead';
    back.hidden = !(role === 'backup' && standby.tookOver);
    list.replaceChildren(
      ...(role === 'lead' ? info?.peers || [] : []).map((p) => {
        const row = el('li');
        row.dataset.ok = String(p.ok);
        row.append(el('strong', null, p.name), ' ' + p.address + ' ', el('span', null, peerText(p)));
        return row;
      }),
    );
    note.textContent = !bridge.available
      ? 'Needs launch.py.'
      : role === 'off'
        ? 'Choose what this studio is above.'
        : role === 'lead'
          ? info?.peers?.length
            ? ''
            : 'Enter the addresses of the other studios above, or find them. They need the phone remote turned on.'
          : standby.tookOver
            ? 'This backup took over and is in charge.'
            : problem || (info?.leading ? 'Following ' + (info.lead || 'the lead') + '.' : 'Waiting for a lead. It needs this computer’s remote address and PIN.');
  }

  async function find(b) {
    b.disabled = true;
    try {
      const { found } = await (await bridge.post('/api/studios-find', '{}')).json();
      const known = settings.get('studios.addresses').split(/[\s,]+/).filter(Boolean);
      const fresh = found.map((f) => f.address).filter((a) => !known.includes(a));
      if (fresh.length) settings.set('studios.addresses', [...known, ...fresh].join(', '));
      notify(fresh.length ? 'Added ' + found.filter((f) => fresh.includes(f.address)).map((f) => f.name).join(', ') + '.' : found.length ? 'No other studios than the ones listed.' : 'No studios answered. They must be set to follow or backup, with the phone remote on.');
    } catch {
      notify('The launcher did not answer.');
    }
    b.disabled = false;
  }
  async function sendShow(b) {
    b.disabled = true;
    try {
      const blob = await packShow();
      const r = await bridge.post('/api/studios-show', blob, 'application/zip');
      const answer = await r.json().catch(() => ({}));
      notify(r.ok && answer.studios ? 'Sending the show to ' + answer.studios + (answer.studios === 1 ? ' studio.' : ' studios.') : answer.error || 'There is no studio to send to.');
    } catch (e) {
      notify('Could not send the show. ' + e.message);
    }
    b.disabled = false;
  }

  document.body.append(banner);
  const off = settings.subscribe((keys) => keys.some((k) => k.startsWith('studios.')) && (configure(), paint()));
  configure();
  return {
    get dark() {
      return standby.dark;
    },
    receive({ state }) {
      standby.heard();
      if (!standby.listening || opening) return '';
      problem = follower.follow(state);
      return '';
    },
    async receiveShow(cmd) {
      if (!standby.listening) return;
      opening = true;
      try {
        const r = await fetch('/api/phone-media/' + encodeURIComponent(cmd.id), { headers: { 'X-Eidolarium-Bridge': '1' }, cache: 'no-store' });
        if (!r.ok) throw new Error('It was not there any more.');
        await openShow(await r.blob());
        follower.reset();
      } catch (e) {
        notify('The show from the lead could not be opened. ' + e.message);
      } finally {
        opening = false;
      }
    },
    mount(content) {
      const note = el('p', 'hint'),
        list = el('ul', 'studio-list'),
        lead = el('div', 'ws-buttons'),
        back = el('div', 'ws-buttons');
      const finder = button('Find studios', () => find(finder)),
        sender = button('Send this show to them', () => sendShow(sender));
      lead.append(finder, sender);
      back.append(button('Stand by again', () => {
        standby.standBy();
        follower.reset();
        check();
      }));
      content.append(note, list, lead, back);
      host = content;
      host.parts = { note, list, lead, back };
      paint();
    },
    dispose() {
      clearInterval(timer);
      off();
      banner.remove();
    },
  };
}
