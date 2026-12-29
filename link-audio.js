// Audio channels that other apps share in an Ableton Link session. The launcher
// receives them (link_audio.py) and audio.js plays them into the analyser.
export const LINK_PREFIX = 'link:';
export const linkChoice = (name) => LINK_PREFIX + name;

// The channels heard so far, or null without the launcher.
export async function listLinkChannels(fetcher = globalThis.fetch) {
  try {
    const res = await fetcher('/api/link-audio/sources', { cache: 'no-store', headers: { 'X-Eidolarium-Bridge': '1' } });
    if (!res.ok) return null;
    const { sources } = await res.json();
    return Array.isArray(sources) ? sources.filter((s) => typeof s === 'string' && s) : null;
  } catch {
    return null;
  }
}
