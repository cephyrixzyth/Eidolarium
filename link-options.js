// What the studio's address asks for, for installations, signage players and
// kiosks: /?show=boot&cue=1&play=1&exhibit=1. Pure.
const yes = (v) => v !== null && !/^(0|no|off|false)$/i.test(v);

export function readLink(search) {
  const q = new URLSearchParams(search);
  // 'boot' is the file the launcher was started with; anything else an example.
  const show = /^\s*([a-z0-9-]{1,80})\s*$/i.exec(q.get('show') || '')?.[1] || '';
  const cue = Number(q.get('cue'));
  const exhibit = yes(q.get('exhibit'));
  const link = {
    show,
    scene: (q.get('scene') || '').trim().slice(0, 200),
    cue: Number.isInteger(cue) && cue > 0 ? cue : 0,
    play: q.has('play') ? yes(q.get('play')) : null,
    exhibit,
    // A show from a link never replaces the one saved in this browser.
    view: exhibit || Boolean(show) || yes(q.get('view')),
  };
  return link.show || link.scene || link.cue || link.play !== null || link.view ? link : null;
}
/** The scene a link names: by id, or by name whatever the case. */
export const linkedScene = (scenes, name) => scenes.find((s) => s.id === name) || scenes.find((s) => (s.realName ?? s.name).toLowerCase() === name.toLowerCase()) || null;
