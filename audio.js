import { renderTestSignal } from './test-signal.js';
import { WEIGHTINGS, applyWeighting, weightingTable } from './audio-weighting.js';
import {
  FFT_SIZES,
  bandRanges,
  crossovers,
  createOnsetDetector,
  EXTRA_BANDS,
  bandLevel,
  logSpectrum,
  pushHistory,
  LOG_BANDS,
  HISTORY_ROWS,
} from './audio-analysis.js';
import { createDrumDetector } from './drum-triggers.js';
import { TONE_FFT, TONE_KEYS, createMusicTones } from './music-tones.js';
import { createMusicStructure, STRUCTURE_KEYS } from './music-structure.js';
import { createStems } from './stems.js';
import { openBridgeAudio } from './ndi-audio.js';

// Microphone audio is analyzed locally. Only an explicitly selected track is routed to speakers.
/** A playable audio address (http or https only), or ''. */
export function audioUrl(link) {
  try {
    const u = new URL(String(link ?? '').trim());
    return ['http:', 'https:'].includes(u.protocol) && u.href.length <= 2000 ? u.href : '';
  } catch {
    return '';
  }
}

export function createInput(player, onEnded) {
  let context,
    analyser,
    monitor,
    source,
    trackNode,
    stream,
    url,
    mode = 'pulse',
    streamUrl = '',
    request = 0,
    recordModule = null;
  let pendingNdi, activeNdi, releasePeer, ndiName = '';
  let bins = new Uint8Array(512);
  let waveform = new Uint8Array(1024);
  const signal = {
    bass: 0,
    mid: 0,
    treble: 0,
    level: 0,
    hit: 0,
    presence: 0,
    spectrum: bins,
    sampleRate: 44100,
    waveform,
    // Fixed bands for LFOs (see EXTRA_BANDS), a log-frequency spectrum and its
    // scrolling history for shaders (eidolariumSpectrum, eidolariumSpectrumHistory).
    sub: 0,
    lowMid: 0,
    highMid: 0,
    air: 0,
    // Kick, snare and hat triggers: each jumps to 1 on a hit and decays.
    kick: 0,
    snare: 0,
    hat: 0,
    // What the music is made of and where it is going (music-structure.js).
    ...Object.fromEntries(STRUCTURE_KEYS.map((k) => [k, 0])),
    // The chord, the key and the mood (music-tones.js).
    ...Object.fromEntries(TONE_KEYS.map((k) => [k, 0])),
    tones: null,
    logSpectrum: new Uint8Array(LOG_BANDS),
    history: new Uint8Array(LOG_BANDS * HISTORY_ROWS),
  };
  // Analysis options from Settings; configure() applies them live.
  const options = { fftSize: 1024, smoothing: 0.68, edges: [250, 2500, 12000], hitSensitivity: 1.5, weighting: 'none', monitor: 0 };
  const onset = createOnsetDetector();
  const drums = createDrumDetector();
  const structure = createMusicStructure();
  const hearTones = createMusicTones(),
    toneBins = new Float32Array(TONE_FFT / 2);
  let toneAnalyser = null,
    sides = null; // left and right by themselves
  const stereo = { left: new Uint8Array(1024).fill(128), right: new Uint8Array(1024).fill(128) };
  const stems = createStems();
  let lastSampleT = NaN;
  function applyAnalyser() {
    if (!analyser) return;
    if (analyser.fftSize !== options.fftSize) analyser.fftSize = options.fftSize;
    analyser.smoothingTimeConstant = options.smoothing;
    // Presets read spectrum/waveform by reference each frame, so swap the arrays in place.
    if (bins.length !== options.fftSize / 2) {
      bins = new Uint8Array(options.fftSize / 2);
      waveform = new Uint8Array(options.fftSize);
      signal.spectrum = bins;
      signal.waveform = waveform;
    }
  }
  function disconnect() {
    const stopPeer = releasePeer;
    releasePeer = null;
    stopPeer?.();
    activeNdi?.abort();
    activeNdi = null;
    ndiName = '';
    if (source) {
      source.disconnect();
      source = null;
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    player.pause();
    player.removeAttribute('src');
    if (url) {
      URL.revokeObjectURL(url);
      url = null;
    }
  }
  function begin() {
    pendingNdi?.abort();
    pendingNdi = null;
    return ++request;
  }
  function set(modeName) {
    begin();
    disconnect();
    mode = modeName;
  }
  async function init() {
    context ||= new (window.AudioContext || window.webkitAudioContext)();
    if (!analyser) {
      analyser = context.createAnalyser();
      applyAnalyser();
      // Chords need a finer look than the beat does.
      toneAnalyser = context.createAnalyser();
      toneAnalyser.fftSize = TONE_FFT;
      toneAnalyser.smoothingTimeConstant = 0;
      analyser.connect(toneAnalyser);
      if (context.createChannelSplitter) {
        // One channel only sounds on both sides, so it is made two before it is split.
        const both = Object.assign(context.createGain(), { channelCount: 2, channelCountMode: 'explicit' }),
          split = context.createChannelSplitter(2);
        analyser.connect(both).connect(split);
        sides = [0, 1].map((i) => {
          const a = context.createAnalyser();
          a.fftSize = 1024;
          split.connect(a, i);
          return a;
        });
      }
    }
    // Play-through: live inputs (microphone, tab, NDI, computer audio) to the speakers.
    if (!monitor && context.createGain) {
      monitor = context.createGain();
      monitor.gain.value = options.monitor;
      monitor.connect(context.destination);
    }
    await context.resume();
  }
  // useMic and useTrack resolve true when their source became active, or false when a
  // later selection superseded them while they waited, so callers never announce a stale source.
  async function useMic(deviceId = '') {
    const token = begin();
    if (!navigator.mediaDevices?.getUserMedia)
      throw new Error('Microphone input requires localhost or HTTPS and browser permission.');
    let next;
    try {
      await init();
      if (token !== request) return false;
      const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
      if (deviceId) audio.deviceId = { exact: deviceId };
      try {
        next = await navigator.mediaDevices.getUserMedia({ audio });
      } catch (e) {
        // A remembered device that was unplugged falls back to the default input.
        if (!deviceId || (e?.name !== 'OverconstrainedError' && e?.name !== 'NotFoundError')) throw e;
        delete audio.deviceId;
        next = await navigator.mediaDevices.getUserMedia({ audio });
      }
    } catch (e) {
      if (token !== request) return false;
      throw e;
    }
    return attachStream(next, token, 'mic');
  }
  // Open the display picker during the user gesture. Some browsers keep audio
  // tied to the display capture, so release both tracks together on disconnect.
  async function useSystem() {
    const token = begin();
    if (!navigator.mediaDevices?.getDisplayMedia)
      throw new Error('Tab sharing is unavailable here. Try Chrome on localhost or HTTPS, or select a loopback device under Microphone / line in.');
    let next;
    try {
      const ready = init().then(() => null, (error) => ({ error }));
      next = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'browser' },
        audio: true,
        systemAudio: 'include',
        selfBrowserSurface: 'exclude',
      });
      if (token !== request) {
        next.getTracks().forEach((track) => track.stop());
        return false;
      }
      if (!next.getAudioTracks().length)
        throw new Error('The browser shared video only. In Chrome, choose a tab or screen and enable its audio checkbox. Otherwise select a loopback device under Microphone / line in.');
      const failure = await ready;
      if (failure) throw failure.error;
    } catch (e) {
      next?.getTracks().forEach((track) => track.stop());
      if (token !== request) return false;
      throw e;
    }
    return attachStream(next, token, 'system');
  }
  // Audio that arrived with a screen or tab capture started as a live video source.
  // The caller hands over its own copy of the audio track, so stopping it here
  // leaves the video capture running.
  async function useShared(next) {
    const token = begin();
    try {
      await init();
    } catch (e) {
      next.getTracks().forEach((track) => track.stop());
      if (token !== request) return false;
      throw e;
    }
    return attachStream(next, token, 'system');
  }
  // The video capture that supplied shared audio has stopped.
  function releaseShared(next) {
    if (!next || stream !== next) return false;
    set('off');
    onEnded('Shared tab audio stopped.');
    return true;
  }
  function attachStream(next, token, kind) {
    if (token !== request) {
      next.getTracks().forEach((t) => t.stop());
      return false;
    }
    disconnect();
    stream = next;
    source = context.createMediaStreamSource(next);
    source.connect(analyser);
    // Shared tab and system audio already play where they come from.
    if (monitor && kind !== 'shared' && kind !== 'system') source.connect(monitor);
    mode = kind;
    const onTrackEnded = () => {
      if (stream === next) {
        set('off');
        onEnded();
      }
    };
    next.getAudioTracks()[0]?.addEventListener('ended', onTrackEnded);
    if (kind === 'system') next.getVideoTracks()[0]?.addEventListener('ended', onTrackEnded);
    return true;
  }
  async function prepareAudiotheca() {
    const token = begin();
    await init();
    return (next, closePeer) => {
      if (!attachStream(next, token, 'audiotheca')) return false;
      releasePeer = closePeer;
      return true;
    };
  }
  async function useBridgeInput(kind, name = '') {
    const token = begin();
    // The launcher receives one audio source at a time. End its old pull loop
    // before asking it to switch so the two loops cannot fight over the receiver.
    if (mode === kind) {
      disconnect();
      mode = 'off';
    }
    const controller = new AbortController();
    pendingNdi = controller;
    try {
      await init();
      if (token !== request) return false;
      const [label, path, said] = {
        ndi: [name.startsWith('omt:') ? 'OMT source ' + name.slice(4) : 'NDI source ' + name, '/api/audio-in/frame?source=' + encodeURIComponent(name), name.startsWith('omt:') ? 'OMT audio stopped.' : 'NDI audio stopped.'],
        link: ['the Link channel ' + name, '/api/link-audio/frame?source=' + encodeURIComponent(name), 'Link audio stopped.'],
        desktop: ['the Windows default output', '/api/desktop-audio/frame?source=default', 'Computer audio stopped.'],
      }[kind];
      const node = await openBridgeAudio(context, path, label, controller, () => {
        if (activeNdi !== controller) return;
        disconnect();
        mode = 'off';
        onEnded(said);
      });
      if (token !== request) return false;
      disconnect();
      source = node;
      source.connect(analyser);
      // Computer audio already plays on this computer; audio from the network may not.
      if (monitor && kind !== 'desktop') source.connect(monitor);
      activeNdi = controller;
      ndiName = name;
      mode = kind;
      return true;
    } catch (e) {
      if (token !== request) return false;
      throw e;
    } finally {
      if (pendingNdi === controller) pendingNdi = null;
      if (activeNdi !== controller) controller.abort();
    }
  }
  // The key and the voice of the track (key-shift-worklet.js). Unchanged, the track goes straight through.
  let shaper = null,
    shapeModule = null,
    shape = { key: 0, voice: 1 };
  function routeTrack() {
    trackNode.disconnect();
    shaper?.disconnect();
    const plain = !shaper || (!shape.key && shape.voice >= 1);
    if (!plain) trackNode.connect(shaper);
    for (const to of [analyser, context.destination]) (plain ? trackNode : shaper).connect(to);
  }
  async function shapeTrack({ key = 0, voice = 1 }) {
    shape = { key: Math.max(-12, Math.min(12, key)), voice: Math.max(0, Math.min(1, voice)) };
    if (!context || !trackNode || mode !== 'track') return;
    if (!shaper && (shape.key || shape.voice < 1)) {
      if (!context.audioWorklet) throw new Error('Changing the key needs localhost or HTTPS.');
      shapeModule ||= context.audioWorklet.addModule(new URL('./key-shift-worklet.js', import.meta.url));
      await shapeModule;
      shaper ||= new AudioWorkletNode(context, 'key-shift', { outputChannelCount: [2] });
    }
    shaper?.port.postMessage(shape);
    if (mode === 'track') routeTrack();
  }
  async function useTrack(file) {
    shape = { key: 0, voice: 1 };
    const token = begin();
    try {
      await init();
    } catch (e) {
      if (token !== request) return false;
      throw e;
    }
    if (token !== request) return false;
    disconnect();
    stems.clear();
    url = URL.createObjectURL(file);
    trackNode ||= context.createMediaElementSource(player);
    source = trackNode;
    routeTrack();
    player.src = url;
    player.loop = true;
    mode = 'track';
    try {
      await player.play();
    } catch (e) {
      // Switching sources pauses the player, which rejects this play() as interrupted.
      if (token !== request) return false;
      set('off');
      throw e;
    }
    return token === request;
  }
  // An internet radio stream or any audio URL. The server must allow
  // cross-origin reads (CORS), or the browser hands the analyser silence.
  async function useUrl(link) {
    const clean = audioUrl(link);
    if (!clean) throw new Error('Enter an http or https address of an audio stream.');
    const token = begin();
    try {
      await init();
    } catch (e) {
      if (token !== request) return false;
      throw e;
    }
    if (token !== request) return false;
    disconnect();
    player.crossOrigin = 'anonymous';
    trackNode ||= context.createMediaElementSource(player);
    source = trackNode;
    source.connect(analyser);
    source.connect(context.destination);
    player.src = clean;
    player.loop = false;
    mode = 'url';
    streamUrl = clean;
    const stopped = () => {
      if (token === request && mode === 'url') {
        set('off');
        onEnded('The audio stream stopped.');
      }
    };
    player.addEventListener('ended', stopped, { once: true });
    player.addEventListener('error', stopped, { once: true });
    try {
      await player.play();
    } catch (e) {
      if (token !== request) return false;
      set('off');
      throw new Error('That address did not play: ' + (e.message || 'no audio') + '.');
    }
    return token === request;
  }
  function avg([start, end]) {
    let sum = 0;
    for (let i = start; i < end; i++) sum += bins[i];
    return sum / ((end - start) * 255);
  }
  function sample(t) {
    const live = ['mic', 'track', 'url', 'system', 'ndi', 'link', 'desktop', 'audiotheca'].includes(mode);
    signal.sampleRate = live ? context.sampleRate : 44100;
    const fresh = t !== lastSampleT;
    lastSampleT = t;
    if (mode === 'pulse') {
      const beat = Math.pow(1 - ((t * 1.25) % 1), 3);
      Object.assign(signal, {
        bass: 0.16 + 0.62 * beat,
        mid: 0.22 + 0.17 * Math.sin(t * 1.4),
        treble: 0.08 + 0.11 * (1 + Math.sin(t * 2.7)),
        level: 0.17 + 0.45 * beat,
      });
      // The internal pulse is synthesized at two known frequencies.
      bins.fill(0);
      bins[7] = Math.round(signal.bass * 220);
      bins[21] = Math.round(signal.mid * 150);
      for (let i = 0; i < waveform.length; i++)
        waveform[i] =
          128 +
          Math.round(
            45 * signal.bass * Math.sin(i * 0.043 + t * 2.7) + 26 * signal.mid * Math.sin(i * 0.13 + t),
          );
    } else if (mode === 'test') {
      signal.level = renderTestSignal(t, bins, waveform, signal.sampleRate);
      const ranges = bandRanges(crossovers(...options.edges, signal.sampleRate / 2), bins.length * 2, signal.sampleRate);
      signal.bass = avg(ranges.bass);
      signal.mid = avg(ranges.mid);
      signal.treble = avg(ranges.treble);
    } else if (mode === 'off') {
      Object.assign(signal, { bass: 0, mid: 0, treble: 0, level: 0 });
      waveform.fill(128);
      bins.fill(0);
    } else {
      analyser.getByteFrequencyData(bins);
      applyWeighting(bins, weightingTable(options.weighting, bins.length, context.sampleRate, analyser.maxDecibels - analyser.minDecibels));
      analyser.getByteTimeDomainData(waveform);
      const ranges = bandRanges(
        crossovers(...options.edges, context.sampleRate / 2),
        analyser.fftSize,
        context.sampleRate,
      );
      signal.bass = avg(ranges.bass);
      signal.mid = avg(ranges.mid);
      signal.treble = avg(ranges.treble);
      let squares = 0;
      for (const x of waveform) squares += ((x - 128) / 128) ** 2;
      signal.level = Math.min(1, 2 * Math.sqrt(squares / waveform.length));
    }
    const fft = bins.length * 2;
    for (const [name, [low, high]] of Object.entries(EXTRA_BANDS))
      signal[name] = bandLevel(bins, low, high, fft, signal.sampleRate);
    // Hits follow the bass-weighted level; several readers in one frame share one update.
    if (fresh) {
      logSpectrum(bins, fft, signal.sampleRate, signal.logSpectrum);
      pushHistory(signal.history, signal.logSpectrum);
      const o = onset(Math.max(signal.bass, signal.level), t, { sensitivity: options.hitSensitivity });
      signal.hit = o.hit;
      signal.presence = o.presence;
      const d = drums(bins, fft, signal.sampleRate, t, options.hitSensitivity);
      signal.kick = d.kick;
      signal.snare = d.snare;
      signal.hat = d.hat;
      const s = structure(signal.logSpectrum, t);
      for (const k of STRUCTURE_KEYS) signal[k] = s[k];
      if (toneAnalyser && !['pulse', 'test', 'off'].includes(mode)) toneAnalyser.getFloatFrequencyData(toneBins);
      else toneBins.fill(-Infinity);
      signal.tones = hearTones(toneBins, signal.sampleRate, signal, t);
      for (const k of TONE_KEYS) signal[k] = signal.tones[k];
      if (sides && !['pulse', 'test', 'off'].includes(mode)) {
        sides[0].getByteTimeDomainData(stereo.left);
        sides[1].getByteTimeDomainData(stereo.right);
      } else {
        // The made-up signals are a little wide, to try a stereo display with.
        const n = waveform.length;
        for (let i = 0; i < 1024; i++) (stereo.left[i] = waveform[i % n]), (stereo.right[i] = waveform[(i + 9) % n]);
      }
      signal.stereo = stereo;
      if (mode === 'track') stems.apply(signal, player.currentTime);
    }
    return signal;
  }
  return {
    set,
    useMic,
    useSystem,
    useShared,
    releaseShared,
    prepareAudiotheca,
    useNdi(name) { return useBridgeInput('ndi', name); },
    useLink(name) { return useBridgeInput('link', name); },
    useDesktop() { return useBridgeInput('desktop'); },
    useTrack,
    shapeTrack,
    player,
    useUrl,
    get streamUrl() {
      return mode === 'url' ? streamUrl : '';
    },
    sample,
    // Applies analysis settings: FFT size, analyser smoothing, crossovers, hit sensitivity.
    configure(next = {}) {
      if (FFT_SIZES.includes(Number(next.fftSize))) options.fftSize = Number(next.fftSize);
      if (Number.isFinite(next.smoothing)) options.smoothing = Math.min(0.99, Math.max(0, next.smoothing));
      if (Array.isArray(next.edges) && next.edges.length === 3 && next.edges.every(Number.isFinite))
        options.edges = next.edges.slice();
      if (Number.isFinite(next.hitSensitivity)) options.hitSensitivity = next.hitSensitivity;
      if (WEIGHTINGS.some(([w]) => w === next.weighting)) options.weighting = next.weighting;
      if (Number.isFinite(next.monitor)) {
        options.monitor = Math.min(1, Math.max(0, next.monitor));
        if (monitor) monitor.gain.value = options.monitor;
      }
      applyAnalyser();
    },
    // Audio inputs the browser can name (labels appear once microphone access was granted).
    async listInputs() {
      if (!navigator.mediaDevices?.enumerateDevices) return [];
      const all = await navigator.mediaDevices.enumerateDevices();
      return all
        .filter((d) => d.kind === 'audioinput')
        .map((d, i) => ({ id: d.deviceId, label: d.label || 'Input ' + (i + 1) }));
    },
    // Adds stem files (drums, bass, vocals) of the playing track. Resolves the
    // names of files that could not be used, with the reason.
    async addStems(files) {
      if (mode !== 'track') throw new Error('Play the track first, then add its stems.');
      const token = request;
      const problems = [];
      for (const file of files) {
        try {
          const stem = await stems.add(file, (data) => context.decodeAudioData(data));
          if (!stem) problems.push(file.name + ': the name does not say drums, bass or vocals');
        } catch {
          problems.push(file.name + ': the browser could not decode it');
        }
        // Another track was chosen while this one's stems were being read.
        if (token !== request) {
          stems.clear();
          return [];
        }
      }
      return problems;
    },
    /** Level curves made from the playing track itself (song-split.js). */
    putStems(levels, name) {
      if (mode === 'track') stems.put(levels, name);
    },
    async decode(data) {
      await init();
      return context.decodeAudioData(data);
    },
    clearStems() {
      stems.clear();
    },
    get stems() {
      return mode === 'track' ? stems.names : [];
    },
    get deviceId() {
      return stream?.getAudioTracks()[0]?.getSettings?.().deviceId || '';
    },
    get ndiName() {
      return ndiName;
    },
    // Raw samples of the recording input for the live WebCodecs recorder.
    // onChunk(planes, frame) receives Float32 channel planes and the audio
    // context frame of their first sample. Resolves null where AudioWorklet
    // is unavailable.
    // Loads the recording tap ahead of time so pressing Record does not wait for it.
    prepareRecord() {
      if (!context?.audioWorklet) return Promise.resolve();
      recordModule ||= context.audioWorklet.addModule(new URL('./record-worklet.js', import.meta.url));
      return recordModule.catch(() => {
        recordModule = null;
      });
    },
    async recordPcm(onChunk) {
      if (!['mic', 'track', 'url', 'system', 'ndi', 'link', 'desktop', 'audiotheca'].includes(mode) || !analyser)
        throw new Error('Select a live audio input or local audio file to record its sound.');
      if (!context.audioWorklet || typeof AudioWorkletNode === 'undefined') return null;
      recordModule ||= context.audioWorklet.addModule(new URL('./record-worklet.js', import.meta.url));
      await recordModule;
      const source = analyser,
        tap = new AudioWorkletNode(context, 'eidolarium-record-tap', {
          numberOfOutputs: 0,
          channelCount: 2,
          channelCountMode: 'explicit',
          channelInterpretation: 'speakers',
        });
      tap.port.onmessage = (e) => onChunk(e.data.planes, e.data.frame);
      source.connect(tap);
      return {
        context,
        sampleRate: context.sampleRate,
        channels: 2,
        release() {
          tap.port.onmessage = null;
          try {
            source.disconnect(tap);
          } catch {
            /* The analyser may already be gone. */
          }
        },
      };
    },
    recordTrack() {
      if (!['mic', 'track', 'url', 'system', 'ndi', 'link', 'desktop', 'audiotheca'].includes(mode) || !analyser)
        throw new Error('Select a live audio input or local audio file to record its sound.');
      const destination = context.createMediaStreamDestination();
      analyser.connect(destination);
      const track = destination.stream.getAudioTracks()[0];
      return {
        track,
        release() {
          analyser.disconnect(destination);
          track.stop();
        },
      };
    },
    get mode() {
      return mode;
    },
    // Seconds into the audio file that plays, or null for any other input.
    get trackTime() {
      return mode === 'track' ? player.currentTime : null;
    },
    get trackLength() {
      return mode === 'track' && Number.isFinite(player.duration) ? player.duration : 0;
    },
    dispose() {
      set('off');
      context?.close();
    },
  };
}
