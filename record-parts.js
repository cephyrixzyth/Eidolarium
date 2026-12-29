// Records several pictures at once, each to a file of its own: the program with
// and without text, the upright picture, single layers and outputs, the camera,
// and the sound. All of them begin at the same moment, so in an editor they
// line up when they are all put at the start.
import { recordSize, startLiveRecording } from './recording.js';

export const PARTS_KEY = 'eidolarium.recordParts.v1';
export const MAX_PARTS = 12;

export const cleanParts = (raw) =>
  Array.isArray(raw) ? [...new Set(raw.filter((id) => typeof id === 'string' && /^[a-z]+(:\d{1,3})?$/.test(id)))].slice(0, MAX_PARTS) : [];

/** Text that is safe in a file name on every system. */
export const fileText = (text) =>
  String(text)
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'part';

/** Blocks of planes ([left, right]) as a 16-bit WAV file. */
export function wavFile(blocks, sampleRate, channels = 2) {
  const frames = blocks.reduce((n, b) => n + b[0].length, 0),
    head = new DataView(new ArrayBuffer(44)),
    bytes = frames * channels * 2;
  const put = (at, text) => [...text].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  put(0, 'RIFF');
  head.setUint32(4, 36 + bytes, true);
  put(8, 'WAVEfmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, channels, true);
  head.setUint32(24, sampleRate, true);
  head.setUint32(28, sampleRate * channels * 2, true);
  head.setUint16(32, channels * 2, true);
  head.setUint16(34, 16, true);
  put(36, 'data');
  head.setUint32(40, bytes, true);
  const samples = blocks.map((planes) => {
    const out = new Int16Array(planes[0].length * channels);
    for (let c = 0; c < channels; c++) {
      const plane = planes[c] || planes[0];
      for (let i = 0; i < plane.length; i++) out[i * channels + c] = Math.round(Math.min(1, Math.max(-1, plane[i])) * 32767);
    }
    return out;
  });
  return new Blob([head, ...samples], { type: 'audio/wav' });
}

/** Draws a picture whole into the canvas of a recording, with black beside it. */
function put(ctx, image) {
  const { width: W, height: H } = ctx.canvas,
    w = image?.videoWidth || image?.width || 0,
    h = image?.videoHeight || image?.height || 0;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  if (!w || !h || (image.readyState !== undefined && image.readyState < 2)) return;
  const k = Math.min(W / w, H / h);
  ctx.drawImage(image, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k);
}

const SOUND_LIMIT = 512 * 1024 * 1024;

/**
 * sources(): [{ id, label, image(), use?(on) }]; a source without image() is the
 * sound. save(blob, filename). fallback(): the program, whose size an idle source gets.
 */
export function createPartRecorder({ sources, fallback, input, save, name, notify, getOptions, onChange = () => {}, start = startLiveRecording }) {
  let running = null, // { parts, title, sound }
    state = 'off';
  const change = (next) => {
    state = next;
    onChange();
  };

  function soundPart(source) {
    let blocks = [],
      bytes = 0,
      pcm = null,
      from = 0;
    return {
      source,
      async open() {
        pcm = await input.recordPcm((planes, frame) => {
          const skip = Math.max(0, from - frame);
          if (!from || skip >= planes[0].length || bytes > SOUND_LIMIT) return;
          blocks.push(planes.map((p) => p.slice(skip)));
          bytes += (planes[0].length - skip) * 4;
        });
        if (!pcm) throw new Error('This browser cannot record the sound to a file of its own.');
      },
      begin() {
        from = Math.max(1, Math.round(pcm.context.currentTime * pcm.sampleRate));
      },
      frame() {},
      async stop() {
        pcm?.release();
        return blocks.length ? wavFile(blocks, pcm.sampleRate) : null;
      },
      abort() {
        pcm?.release();
        blocks = [];
      },
      end: 'wav',
    };
  }

  function picturePart(source, run, options) {
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d', { alpha: false });
    let session = null,
      count = 1;
    const part = {
      source,
      end: 'webm',
      async open() {
        source.use?.(true);
        const image = source.image(),
          w = image?.videoWidth || image?.width || 0,
          h = image?.videoHeight || image?.height || 0,
          whole = fallback();
        [canvas.width, canvas.height] = recordSize(w > 2 ? { width: w, height: h } : { width: whole.width, height: whole.height }, options.size);
        await part.again();
      },
      async again() {
        session = await start({
          canvas,
          fps: options.fps,
          bitrate: options.bitrate,
          format: options.format === 'vp9' ? 'vp9' : 'auto',
          input,
          withAudio: run.sound,
          hold: true,
          // Full: this file is saved and the next one goes on.
          onLimit: () => {
            part.turning = part.next().catch((e) => notify('Recording ' + source.label + ' stopped: ' + e.message));
          },
          onError: (e) => {
            notify('Recording ' + source.label + ' stopped: ' + (e?.message || 'the encoder failed') + '.');
          },
        });
        if (!session) throw new Error('This browser cannot record several pictures at once. Use Chrome or Edge.');
      },
      begin: (now) => session.begin(now),
      frame(now) {
        if (session?.state !== 'recording') return;
        put(ctx, source.image());
        session.frame(now);
      },
      async next() {
        const full = session;
        session = null;
        const blob = await full.stop();
        if (blob) await save(blob, run.title + ' - ' + fileText(source.label) + ' (' + count++ + ').webm');
        if (running !== run) return;
        await part.again();
        if (running !== run) return session.abort();
        session.begin(performance.now());
      },
      async stop() {
        await part.turning;
        const blob = await session?.stop();
        source.use?.(false);
        return blob;
      },
      abort() {
        session?.abort();
        source.use?.(false);
      },
      suffix: () => (count > 1 ? ' (' + count + ')' : ''),
    };
    return part;
  }

  return {
    get state() {
      return state;
    },
    get count() {
      return running?.parts.length || 0;
    },
    /** Starts recording the sources with these ids. */
    async start(ids, { sound = false } = {}) {
      if (state !== 'off') return false;
      const chosen = sources().filter((s) => ids.includes(s.id)).slice(0, MAX_PARTS);
      if (!chosen.length) {
        notify('Tick what to record first.');
        return false;
      }
      const options = getOptions(),
        run = { title: fileText(name()), sound, parts: [], period: 1000 / options.fps, next: 0 };
      change('starting');
      run.parts = chosen.map((s) => (s.image ? picturePart(s, run, options) : soundPart(s)));
      const opened = await Promise.allSettled(run.parts.map((p) => p.open()));
      const failed = opened.find((r) => r.status === 'rejected');
      if (failed || state !== 'starting') {
        for (const p of run.parts) p.abort();
        if (failed) notify(failed.reason.message);
        change('off');
        return false;
      }
      running = run;
      const now = performance.now();
      for (const p of run.parts) p.begin(now);
      change('recording');
      return true;
    },
    /** Ends every file and saves it. Answers how many were saved. */
    async stop() {
      if (state !== 'recording') return 0;
      const run = running;
      running = null;
      change('saving');
      let saved = 0;
      const done = await Promise.allSettled(run.parts.map((p) => p.stop()));
      for (const [i, r] of done.entries()) {
        const p = run.parts[i];
        // Stopped just as one file was full: that one is saved, and nothing followed.
        if (!r.value && p.suffix?.()) continue;
        if (r.status === 'rejected' || !r.value) {
          notify(p.source.label + ' has no recording' + (r.reason ? ': ' + r.reason.message : '') + '.');
          continue;
        }
        try {
          await save(r.value, run.title + ' - ' + fileText(p.source.label) + (p.suffix?.() || '') + '.' + p.end);
          saved++;
        } catch (e) {
          notify('Could not save ' + p.source.label + '. ' + e.message);
        }
      }
      change('off');
      return saved;
    },
    frame(now = performance.now()) {
      if (!running || now < running.next) return;
      running.next = Math.max(now, running.next + running.period);
      for (const p of running.parts) p.frame(now);
    },
    dispose() {
      for (const p of running?.parts || []) p.abort();
      running = null;
      state = 'off';
    },
  };
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

/** The list under Program recording: what gets a file of its own, and its button. */
export function mountRecordParts({ host, recorder, sources, withSound, notify, folder, storage = globalThis.localStorage }) {
  let picked = [];
  try {
    picked = cleanParts(JSON.parse(storage?.getItem(PARTS_KEY) || '[]'));
  } catch {
    /* Unreadable: nothing is ticked. */
  }
  const list = el('div', { className: 'record-parts-list' }),
    button = el('button', { type: 'button', className: 'secondary', id: 'record-parts-go' }),
    where = el('button', { type: 'button', className: 'quiet', id: 'record-parts-folder', hidden: !folder.available }),
    box = el('details', { className: 'record-parts', id: 'record-parts' }, el('summary', { textContent: 'Files of their own' }), list, el('div', {}, button, where));
  host.append(box);
  let drawn = '';
  function render() {
    const now = sources(),
      busy = recorder.state !== 'off';
    const look = JSON.stringify([now.map((s) => [s.id, s.label]), picked, recorder.state, folder.name]);
    if (look === drawn) return;
    drawn = look;
    list.replaceChildren(
      ...now.map((s) => {
        const tick = el('input', { type: 'checkbox', checked: picked.includes(s.id), disabled: busy });
        tick.dataset.part = s.id;
        tick.onchange = () => {
          picked = cleanParts(tick.checked ? [...picked, s.id] : picked.filter((id) => id !== s.id));
          if (tick.checked && !picked.includes(s.id)) notify('Up to ' + MAX_PARTS + ' files at once.');
          try {
            storage?.setItem(PARTS_KEY, JSON.stringify(picked));
          } catch {
            /* Private mode: kept until the page closes. */
          }
          render();
        };
        return el('label', {}, tick, ' ' + s.label);
      }),
    );
    const n = now.filter((s) => picked.includes(s.id)).length;
    button.textContent = { off: n > 1 ? 'Record ' + n + ' files' : 'Record these files', starting: 'Starting…', recording: 'Stop and save ' + recorder.count + (recorder.count === 1 ? ' file' : ' files'), saving: 'Saving…' }[recorder.state];
    button.disabled = recorder.state === 'starting' || recorder.state === 'saving' || (!n && !busy);
    button.setAttribute('aria-pressed', String(recorder.state === 'recording'));
    where.textContent = folder.name ? 'Into ' + folder.name : 'Choose a folder';
    where.disabled = busy;
  }
  button.onclick = async () => {
    if (recorder.state === 'recording') {
      const n = await recorder.stop();
      if (n) notify(n + (n === 1 ? ' file' : ' files') + ' saved' + (folder.name ? ' in ' + folder.name : '') + '.');
    } else await recorder.start(sources().filter((s) => picked.includes(s.id)).map((s) => s.id), { sound: withSound() });
  };
  where.onclick = async () => {
    try {
      await folder.choose();
    } catch (e) {
      if (e.name !== 'AbortError') notify('The folder could not be opened. ' + e.message);
    }
    render();
  };
  box.addEventListener('toggle', render);
  render();
  const timer = setInterval(() => box.open && box.offsetParent && render(), 1000);
  return { render, dispose: () => clearInterval(timer) };
}

/** Where the files go: the downloads folder, or one that was chosen for this visit. */
export function createSaveFolder({ download, picker = globalThis.showDirectoryPicker?.bind(globalThis) }) {
  let dir = null;
  const free = async (filename) => {
    const [, stem, end] = filename.match(/^(.*?)(\.[^.]+)$/) || [null, filename, ''];
    for (let i = 1; i < 1000; i++) {
      const name = i === 1 ? filename : stem + ' ' + i + end;
      try {
        await dir.getFileHandle(name);
      } catch (e) {
        if (e.name === 'NotFoundError') return name;
        throw e;
      }
    }
    return filename;
  };
  return {
    available: !!picker,
    get name() {
      return dir?.name || '';
    },
    async choose() {
      dir = await picker({ id: 'eidolarium-recordings', mode: 'readwrite' });
    },
    async save(blob, filename) {
      if (!dir) {
        download(blob, filename);
        // Browsers drop downloads that come all at once.
        return new Promise((resolve) => setTimeout(resolve, 250));
      }
      try {
        const file = await (await dir.getFileHandle(await free(filename), { create: true })).createWritable();
        await file.write(blob);
        await file.close();
      } catch {
        download(blob, filename); // The folder is gone or full: never lose a recording.
      }
    },
  };
}
