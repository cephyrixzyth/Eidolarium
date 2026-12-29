// Studio side of the control bridge in launch.py. It listens for commands from
// OSC, the REST API and the phone remote, reports the show state back, and
// forwards the bridge settings. Without the launcher (another web server, a
// file URL) it reports itself unavailable and does nothing else.

const HEADERS = { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' };
const CONFIG_KEYS = /^(bridge|dmx|video|desk|mqtt|studios|machine|guests|chat)\.|^timecode\.(artnet|outHost)$|^tempo\.(source|djPlayer|djTitles|tcnetClock)$/;
// Actions that need a click in this window (popups, fullscreen) or only make
// sense at the keyboard are not offered to remote controllers.
// The launcher notices a closed studio page within half a second.
const FOLLOW_NOTICE_MS = 1500;
export const REMOTE_BLOCKED = new Set(['present', 'openOutput', 'pip', 'learn', 'settings', 'help', 'miniMonitor', 'hud']);

export function bridgeConfig(v, universes = [], watch = {}) {
  return {
    osc: {
      enabled: v['bridge.oscEnabled'],
      port: v['bridge.oscPort'],
      outHost: v['bridge.oscOutHost'],
      outPort: v['bridge.oscOutPort'],
      allow: v['bridge.oscAllow'] || '',
    },
    remote: { enabled: v['bridge.remoteEnabled'], port: v['bridge.remotePort'], secure: !!v['bridge.remoteSecure'] },
    guests: { enabled: !!v['guests.enabled'], port: v['guests.port'], title: v['guests.title'] || '', photos: v['guests.photos'] !== false, messages: v['guests.messages'] !== false, songs: !!v['guests.songs'], cheer: !!v['guests.cheer'], lights: !!v['guests.lights'], captions: !!v['guests.captions'], perAddress: Number(v['guests.perAddress'] ?? 10) },
    chat: { enabled: !!v['chat.enabled'], twitch: v['chat.twitch'] || '', youtube: v['chat.youtube'] || '', key: v['chat.youtubeKey'] || '', every: Number(v['chat.youtubeEvery']) || 8, vote: v['chat.vote'] !== false, say: v['chat.say'] || 'ask', songs: !!v['chat.songs'] },
    pin: v['bridge.pin'],
    dmx: { protocol: v['dmx.protocol'], host: v['dmx.host'], adapter: v['dmx.adapter'] || '', release: v['dmx.releaseOnStop'] !== false, priority: v['dmx.priority'], sync: !!v['dmx.sync'], merge: v['dmx.merge'] || 'off', hueKey: v['dmx.hueKey'] || '', hueClientKey: v['dmx.hueClientKey'] || '', hueArea: v['dmx.hueArea'] || '', nanoleafKeys: v['dmx.nanoleafKeys'] || '', goveeParts: v['dmx.goveeParts'] || 1 },
    desk: { protocol: v['desk.protocol'] || 'off', universes, triggers: !!v['desk.triggers'], tracking: v['desk.tracking'] || 'off', citp: !!v['desk.citp'], hands: !!v['desk.hands'], eyes: !!v['desk.eyes'] },
    data: { host: v['mqtt.host'] || '', port: v['mqtt.port'], tls: v['mqtt.tls'] || 'off', user: v['mqtt.user'] || '', password: v['mqtt.password'] || '', topics: watch.topics || [], osc: watch.osc || [] },
    tally: { host: v['video.tallyHost'] || '', port: Number(v['video.tallyPort']) || 8900, address: Number(v['video.tallyAddress']) || 0 },
    timecode: { artnet: !!v['timecode.artnet'], outHost: v['timecode.outHost'] || '' },
    alerts: { url: v['alerts.url'] || '', kind: v['alerts.kind'] || 'json', chat: v['alerts.chat'] || '', name: v['alerts.name'] || '', fps: Number(v['alerts.fps']) || 0, silence: Number(v['alerts.silence']) || 0 },
    sync: {
      mode: ['link', 'djlink', 'stagelinq', 'os2l', 'tcnet'].includes(v['tempo.source']) ? v['tempo.source'] : 'off',
      player: Number(v['tempo.djPlayer']) || 0,
      titles: !!v['tempo.djTitles'],
      clock: v['tempo.tcnetClock'] || 'off',
    },
    studios: { role: v['studios.role'] || 'off', addresses: v['studios.addresses'] || '', pin: v['studios.pin'] || '' },
    machine: { role: v['machine.role'] || 'off', address: v['machine.address'] || '', pin: v['machine.pin'] || '' },
    video: { ndi: !!v['video.ndi'], omt: !!v['video.omt'], alpha: !!v['video.alpha'], spout: !!v['video.spout'], syphon: !!v['video.syphon'], webcam: !!v['video.webcam'], overlay: !!v['video.overlay'], overlayScreen: v['video.overlayScreen'], overlayOpacity: v['video.overlayOpacity'], name: v['video.name'] || 'Eidolarium' },
  };
}

// Turns a remote command into one studio call. Returns a short error or ''.
export function routeCommand(cmd, api) {
  if (!cmd || typeof cmd !== 'object') return 'Unknown command.';
  switch (cmd.type) {
    case 'action':
      if (!api.actions.includes(cmd.id) || REMOTE_BLOCKED.has(cmd.id)) return 'Unknown action ' + cmd.id + '.';
      api.run(cmd.id);
      return '';
    case 'cue':
      return api.takeCue(cmd.index) ? '' : 'There is no cue ' + (cmd.index + 1) + '.';
    case 'button':
      return api.button && typeof cmd.name === 'string' ? api.button(cmd.name, cmd.on === true) : 'Unknown command.';
    case 'song':
      return api.takeSong?.(cmd.index) ? '' : 'There is no song ' + (cmd.index + 1) + '.';
    case 'liveScene':
      return api.liveScene && Number.isInteger(cmd.index) ? api.liveScene(cmd.index, cmd.name) : 'Unknown command.';
    case 'stage':
      if (!api.stageMessage) return 'Unknown command.';
      api.stageMessage(cmd.text);
      return '';
    case 'timer':
      return api.timer && typeof cmd.text === 'string' ? api.timer(cmd.text) : 'Unknown command.';
    case 'scene':
      return api.takeScene(cmd.id) ? '' : 'That scene is not in this show.';
    case 'macro':
      return api.setMacro(cmd.index, cmd.value) ? '' : 'There is no macro ' + (cmd.index + 1) + '.';
    case 'set': {
      const t = api.targets.get(cmd.target);
      if (!t) return 'Unknown control ' + cmd.target + '.';
      const value = cmd.normalized === false ? cmd.value : t.min + (t.max - t.min) * Math.min(1, Math.max(0, cmd.value));
      api.applyTarget(cmd.target, value);
      return '';
    }
    case 'text':
      api.showText(cmd.text);
      return '';
    case 'overlay':
      return api.overlay ? api.overlay(cmd) : 'Unknown command.';
    case 'param': {
      if (!api.param || !Number.isInteger(cmd.index)) return 'Unknown command.';
      return api.param(cmd.index, cmd.value, cmd.axis ?? null);
    }
    case 'color':
      if (!api.color || typeof cmd.target !== 'string' || !/^#[0-9a-f]{6}$/i.test(cmd.value)) return 'Unknown command.';
      return api.color(cmd.target, cmd.value);
    case 'track':
      if (!api.track || (!cmd.title && !cmd.artist)) return 'A track needs a title or an artist.';
      api.track({ title: cmd.title, artist: cmd.artist, album: cmd.album, ...(cmd.cover && { cover: cmd.cover }) });
      return '';
    case 'tempo':
      if (!api.setTempo || !(cmd.bpm >= 20 && cmd.bpm <= 300)) return 'Tempo must be 20 to 300 BPM.';
      api.setTempo(cmd.bpm);
      return '';
    case 'clip':
      if (!api.clip) return 'Unknown command.';
      if (Number.isInteger(cmd.column)) return api.clipColumn ? api.clipColumn(cmd.column) : 'Unknown command.';
      if (Number.isInteger(cmd.piece)) return api.clipPiece ? api.clipPiece(cmd.layer, cmd.slot, cmd.piece) : 'Unknown command.';
      return api.clip(cmd.layer ?? null, cmd.slot ?? null);
    case 'sensor':
      if (!api.sensor || !cmd.values || typeof cmd.values !== 'object') return 'Unknown command.';
      api.sensor(cmd.values);
      return '';
    case 'play':
      return api.play ? api.play(cmd) : 'Unknown command.';
    case 'paint':
      return api.paint ? api.paint(cmd) : 'Unknown command.';
    case 'media':
      if (!api.media || typeof cmd.id !== 'string') return 'Unknown command.';
      return api.media(cmd);
    case 'follow':
      if (!api.follow || !cmd.state || typeof cmd.state !== 'object') return 'Unknown command.';
      return api.follow(cmd);
    case 'followShow':
      if (!api.followShow || typeof cmd.id !== 'string') return 'Unknown command.';
      return api.followShow(cmd);
    case 'machineOpen':
      return api.machineOpen ? api.machineOpen() : 'Unknown command.';
    case 'phoneCamera':
      if (!api.phoneCamera || typeof cmd.id !== 'string' || typeof cmd.sdp !== 'string') return 'Unknown command.';
      return api.phoneCamera(cmd);
    case 'nudge':
      if (!api.nudge) return 'Unknown command.';
      return api.nudge(cmd.dx, cmd.dy, cmd.px, cmd.corner ?? null);
    case 'mapping':
      return api.mapping ? api.mapping(cmd) : 'Unknown command.';
    case 'beat':
      if (!api.beat) return 'Unknown command.';
      api.beat(Number.isInteger(cmd.beat) ? cmd.beat : null);
      return '';
    default:
      return 'Unknown command.';
  }
}

export function createBridge({ settings, getState, onCommand, onTempo = () => {}, onTimecode = () => {}, onDesk = () => {}, onData = () => {}, onGuests = () => {}, onChat = () => {}, onAsk = null, deskUniverses = () => [], watch = () => ({}), program, notify = () => {}, fetchImpl = globalThis.fetch }) {
  let available = false,
    info = null,
    events = null,
    remoteClients = 0,
    previewWanted = false,
    infoRead = null,
    infoVersion = 0,
    // The launcher elects the oldest open studio tab.
    lead = null,
    studios = 0,
    session = null,
    followNotice = 0,
    disposed = false;
  const listeners = new Set();
  const emit = () => listeners.forEach((fn) => fn(status()));
  const status = () => ({ available, info, remoteClients, lead, studios });
  const canSend = () => available && session?.configured && !disposed;
  const post = (path, body, type = 'application/json', headers = {}, signal) =>
    fetchImpl(path, { method: 'POST', headers: { ...HEADERS, 'Content-Type': type, ...headers }, body, keepalive: false, signal });

  function applyInfo(next) {
    info = next;
    available = info?.bridge === 1;
    remoteClients = available ? Number(info.remoteClients) || 0 : 0;
    previewWanted = available && !!(info.previewWanted ?? remoteClients);
  }
  function refreshInfo() {
    if (disposed) return Promise.resolve(false);
    if (!infoRead) infoRead = readInfo().finally(() => { infoRead = null; });
    return infoRead;
  }
  async function readInfo() {
    const version = infoVersion;
    let next = null;
    try {
      const r = await fetchImpl('/api/info', { cache: 'no-store' });
      if (r.ok) next = await r.json();
    } catch {}
    if (!disposed && version === infoVersion) {
      applyInfo(next);
      if (available) {
        connect();
        pushConfig();
      }
      emit();
    }
    return available;
  }
  async function pushConfig() {
    const current = session;
    if (!available || disposed || !current?.configPending || current.configBusy) return;
    current.configBusy = true;
    current.configPending = false;
    let next = null;
    try {
      const r = await post('/api/config', JSON.stringify(bridgeConfig(settings.values(), deskUniverses(), watch())), 'application/json',
        { 'X-Eidolarium-Studio': current.token, 'X-Eidolarium-Config-Revision': String(++current.revision) }, current.abort.signal);
      if (r.ok) next = await r.json();
    } catch {}
    current.configBusy = false;
    if (session !== current || disposed) return;
    if (!next) {
      current.configPending = true;
      return; // Retry on the next successful info check.
    }
    current.configured = true;
    infoVersion++;
    applyInfo(next);
    emit();
    // Several edits while a post was in flight need only the newest settings.
    if (current.configPending) pushConfig();
  }
  function clearRole() {
    session?.abort.abort();
    session = null;
    lead = null;
    studios = 0;
  }
  function connect() {
    if (disposed || events || typeof EventSource === 'undefined') return;
    const stream = (events = new EventSource('/api/events'));
    stream.onerror = () => {
      if (events !== stream || disposed) return;
      // Reconnecting gets a new role even when this was the leader before.
      clearRole();
      if (stream.readyState === 2) events = null;
      emit();
    };
    stream.onmessage = (e) => {
      if (events !== stream || disposed) return;
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg?.kind === 'role') {
        const was = lead;
        lead = !!msg.lead;
        studios = Number(msg.studios) || 0;
        if (lead && msg.token && session?.token !== msg.token) {
          session?.abort.abort();
          session = {
            token: msg.token, abort: new AbortController(), revision: 0,
            configured: false, configPending: true, configBusy: false,
            lastState: '', stateBusy: false, previewAt: 0, previewBusy: false,
          };
          pushConfig();
        } else if (!lead) {
          session?.abort.abort();
          session = null;
          // After a reload the launcher takes a moment to notice that the old page
          // is gone. Only say so when another tab is still in charge after that.
          if (was !== false && !followNotice)
            followNotice = setTimeout(() => {
              followNotice = 0;
              if (lead === false && !disposed)
                notify('Another studio tab is using the control bridge. Remote commands, lights and video sharing follow that tab.');
            }, FOLLOW_NOTICE_MS);
        }
        if (lead) {
          clearTimeout(followNotice);
          followNotice = 0;
        }
        emit();
        return;
      }
      if (msg?.kind === 'tempo') return onTempo(msg);
      if (msg?.kind === 'timecode') return onTimecode(msg);
      if (msg?.kind === 'desk') return onDesk(msg);
      if (msg?.kind === 'data') return onData(msg.values || {});
      if (msg?.kind === 'guests') return onGuests(msg.state);
      if (msg?.kind === 'chat') return onChat(msg);
      if (msg?.kind !== 'command' || !lead) return;
      if (msg.type === 'snapshot') return sendSnapshot(msg);
      if (msg.type === 'ask') return answerAsk(msg);
      const error = onCommand(msg);
      if (error) notify('Remote: ' + error);
    };
  }
  // A full-size still of the program for GET /api/snapshot.jpg and the MCP server.
  function sendSnapshot({ id, width }) {
    const current = session;
    if (!Number.isInteger(id) || !program?.width || !canSend()) return;
    const w = Math.max(64, Math.min(3840, Number(width) || program.width));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = Math.max(1, Math.round((w * program.height) / program.width));
    c.getContext('2d').drawImage(program, 0, 0, c.width, c.height);
    c.toBlob(
      (blob) => {
        if (blob && session === current && canSend())
          post('/api/snapshot?id=' + id, blob, 'image/jpeg', {}, current.abort.signal).catch(() => {});
      },
      'image/jpeg',
      0.88,
    );
  }
  // A question from an AI assistant (ai-assistant.js), answered with JSON.
  async function answerAsk(msg) {
    const current = session;
    let answer;
    try {
      answer = onAsk ? await onAsk(msg.question) : { error: 'This studio does not answer assistants.' };
    } catch (e) {
      answer = { error: e.message };
    }
    if (session === current && canSend())
      post('/api/answer?id=' + msg.id, JSON.stringify(answer || {}), 'application/json', {}, current.abort.signal).catch(() => {});
  }
  async function sendState() {
    if (!canSend()) return;
    const current = session;
    sendPreview(current);
    if (current.stateBusy) return;
    let text;
    try {
      text = JSON.stringify(getState());
    } catch {
      return;
    }
    if (text === current.lastState) return;
    current.stateBusy = true;
    try {
      const r = await post('/api/state', text, 'application/json', {}, current.abort.signal);
      if (r.ok) current.lastState = text;
    } catch {}
    current.stateBusy = false;
  }
  function sendPreview(current) {
    const fps = Number(settings.get('bridge.previewFps'));
    const now = performance.now();
    if (!previewWanted || !fps || current.previewBusy || now - current.previewAt < 1000 / fps || !program?.width) return;
    current.previewAt = now;
    current.previewBusy = true;
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = Math.max(1, Math.round((320 * program.height) / program.width));
    c.getContext('2d').drawImage(program, 0, 0, c.width, c.height);
    c.toBlob(
      async (blob) => {
        try {
          if (blob && session === current && canSend()) await post('/api/preview', blob, 'image/jpeg', {}, current.abort.signal);
        } catch {}
        current.previewBusy = false;
      },
      'image/jpeg',
      0.6,
    );
  }

  const unsubscribe = settings.subscribe((keys) => {
    if (!session || !keys.some((k) => CONFIG_KEYS.test(k))) return;
    session.configPending = true;
    pushConfig();
  });
  // Keeps checking even when the launcher is not there yet, so a launcher
  // started (or restarted) after this page loads is picked up.
  refreshInfo();
  const stateTimer = setInterval(sendState, 200);
  const infoTimer = setInterval(refreshInfo, 2500);

  return {
    status,
    subscribe(fn) {
      listeners.add(fn);
      fn(status());
      return () => listeners.delete(fn);
    },
    // Raw access for the lights, projector and video panels.
    post,
    /** Sends the settings again, for parts of them that are not in the settings store. */
    refreshConfig() {
      if (!session) return;
      session.configPending = true;
      pushConfig();
    },
    // A small request that still goes out while the page is closing (bodies up to 64 KB).
    postKeepalive: (path, body, type) =>
      fetchImpl(path, { method: 'POST', headers: { ...HEADERS, 'Content-Type': type }, body, keepalive: true }),
    get token() {
      return session?.token || '';
    },
    /** Lets light out of a network laser. Resolves to { ok, token, error }. */
    async armLaser(options) {
      if (!canSend()) return { ok: false, error: 'This studio tab is not in charge of the launcher. Close other studio tabs and try again.' };
      return (await post('/api/laser-arm', JSON.stringify(options), 'application/json', { 'X-Eidolarium-Studio': session.token })).json();
    },
    /** Goes out even while the page is closing. */
    stopLaser: () => available && fetchImpl('/api/laser-stop', { method: 'POST', headers: HEADERS, body: '{}', keepalive: true }).catch(() => {}),
    // Sends one OSC message for a cue (show control). Resolves to { ok, error }.
    async sendOsc(message) {
      if (!available) return { ok: false, error: 'The launcher is not running, so OSC cannot be sent.' };
      try {
        const r = await post('/api/osc-send', JSON.stringify(message), 'application/json', {});
        return await r.json();
      } catch (e) {
        return { ok: false, error: e.message };
      }
    },
    /** Publishes one MQTT message. Resolves to { ok, error }. */
    async publish(topic, value, retain = false) {
      if (!available) return { ok: false, error: 'The launcher is not running, so MQTT cannot be sent.' };
      try {
        return await (await post('/api/mqtt', JSON.stringify({ topic, value, retain }))).json();
      } catch (e) {
        return { ok: false, error: e.message };
      }
    },
    async sendTimecode(body) {
      if (!canSend()) return { ok: false, error: body.running === false ? '' : 'Art-Net timecode needs the launcher.' };
      return (await post('/api/timecode-out', JSON.stringify(body))).json();
    },
    // Tells the Link session about a tempo set here (tap or typed).
    sendTempo(bpm) {
      if (canSend()) post('/api/tempo', JSON.stringify({ bpm }), 'application/json', {}, session.abort.signal).catch(() => {});
    },
    get available() {
      return available;
    },
    // True when this tab is in charge of lights, video and remote state.
    get lead() {
      return Boolean(canSend());
    },
    refresh: refreshInfo,
    dispose() {
      disposed = true;
      clearTimeout(followNotice);
      clearRole();
      unsubscribe();
      clearInterval(stateTimer);
      clearInterval(infoTimer);
      events?.close();
    },
  };
}
