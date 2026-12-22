// The looks that were on just before, with their controls, so a scene found by
// chance (autopilot, random) can be brought back. Kept until the page closes.
export function recentLooks(limit = 24) {
  let list = [];
  return {
    /** Remembers the look that is being left. The same scene moves to the front. */
    left(scene, controls) {
      list = [{ scene, controls: { ...controls } }, ...list.filter((l) => l.scene !== scene)].slice(0, limit);
    },
    list: () => list.map((l) => ({ ...l, controls: { ...l.controls } })),
  };
}

export function mountRecentLooks({ host, recents, nameOf, take, notify }) {
  const select = document.createElement('select');
  select.id = 'recent-looks';
  select.setAttribute('aria-label', 'Recent looks');
  select.title = 'Bring back a look that was on before, with its controls';
  const bring = (look) => {
    try {
      take(look.scene, look.controls);
    } catch (e) {
      notify(e.message);
    }
  };
  let shown = [];
  select.onchange = () => {
    const look = shown[Number(select.value)];
    select.value = '';
    if (look) bring(look);
  };
  host.append(select);
  const sync = () => {
    // A look whose scene has since been deleted can't come back.
    shown = recents.list().filter((l) => nameOf(l.scene));
    select.replaceChildren(new Option('Recent looks', ''), ...shown.map((l, i) => new Option(nameOf(l.scene), String(i))));
    select.disabled = !shown.length;
  };
  sync();
  return { sync };
}
