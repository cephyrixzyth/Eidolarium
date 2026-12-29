// Spout (Windows) and Syphon (macOS) input through the launcher (share_in.py), and
// OMT from the network (omt_link.py). Picker values are "spout:<sender>",
// "syphon:<server>" or "omt:<source>"; frames arrive exactly like NDI input (OMT also
// as YUV), so camera layers treat them as live video.
import { drawsYuv, openFrameStream } from './ndi-input.js';

export const SHARE_KINDS = { spout: 'Spout', syphon: 'Syphon', omt: 'OMT' };

export function shareChoice(kind, name) {
  return kind + ':' + name;
}

// { kind, name } for a Spout or Syphon picker value, otherwise null.
export function parseShareChoice(choice) {
  if (typeof choice !== 'string') return null;
  const split = choice.indexOf(':');
  const kind = choice.slice(0, split);
  const name = choice.slice(split + 1);
  return split > 0 && Object.hasOwn(SHARE_KINDS, kind) && name ? { kind, name } : null;
}

export function isShareChoice(choice) {
  return parseShareChoice(choice) !== null;
}

export function shareLabel(choice) {
  const parsed = parseShareChoice(choice);
  return parsed ? SHARE_KINDS[parsed.kind] + ': ' + parsed.name : '';
}

export function shareFrameUrl(kind, name, after = 0, yuv = false) {
  return (
    '/api/share-in/frame?kind=' +
    encodeURIComponent(kind) +
    '&source=' +
    encodeURIComponent(name) +
    '&after=' +
    Math.max(0, after | 0) +
    (yuv ? '&yuv=1' : '')
  );
}

// Senders the launcher can see, as picker values, or [] without the launcher
// or the Spout/Syphon modules.
export async function listShareSources(fetcher = globalThis.fetch) {
  try {
    const res = await fetcher('/api/share-in/sources', { cache: 'no-store' });
    if (!res.ok) return [];
    const info = await res.json();
    const out = [];
    for (const kind of Object.keys(SHARE_KINDS)) {
      const names = info?.[kind]?.sources;
      if (!Array.isArray(names)) continue;
      for (const name of names) if (typeof name === 'string' && name) out.push(shareChoice(kind, name));
    }
    return out;
  } catch {
    return [];
  }
}

export function openShareStream(choice, options) {
  const parsed = parseShareChoice(choice);
  if (!parsed) throw new Error('Choose a Spout, Syphon or OMT sender.');
  const { kind, name } = parsed;
  const yuv = kind === 'omt' && drawsYuv(options?.doc);
  return openFrameStream(
    (after) => shareFrameUrl(kind, name, after, yuv),
    'the ' + SHARE_KINDS[kind] + ' sender ' + name,
    options,
  );
}
