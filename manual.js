import { slug } from './help-topics.js';
const topics = [
  ['start', 'Start here'],
  ['workshop', 'Scene workshop'],
  ['preset-library', 'Preset library'],
  ['kinetic-studies', 'Kinetic studies'],
  ['projection-app-review', 'Projection & AV app review'],
  ['local-reference-lab', 'Mac trials & local findings'],
  ['cue-performance', 'Running a cue list'],
  ['feedback-lantern', 'Feedback Lantern'],
  ['flame-lab', 'Flame fractals'],
  ['ring-field-labs', 'Zone rings & 3D fields'],
  ['milk-lab', 'MilkDrop mixer'],
  ['guide-path', 'Guide paths'],
  ['shaders-and-simulation', 'Shaders & diffusion'],
  ['media-lab', 'Media & sprites'],
  ['midi', 'MIDI performance'],
  ['projection-calibration', 'Projection calibration'],
  ['plan', 'Plan a room in 3D'],
  ['performing', 'Performing'],
  ['together', 'Working together'],
  ['single-machine', 'One computer & settings'],
  ['control-bridge', 'Remote control & lights'],
  ['integrations', 'Tempo & video sharing'],
  ['installs', 'Installations & scripts'],
  ['resolume-import', 'Resolume import'],
];
const nav = document.querySelector('nav'),
  article = document.querySelector('article');
const make = (tag, text) => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  return e;
};
for (const [id, name] of topics) {
  const a = make('a', name);
  a.href = '#' + id;
  nav.append(a);
}
function inline(host, line) {
  const tokens = /(\*\*([^*]+)\*\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^\s)]+)\))|(\*([^*\s][^*]*)\*)/g;
  let last = 0;
  for (const t of line.matchAll(tokens)) {
    host.append(line.slice(last, t.index));
    last = t.index + t[0].length;
    if (t[2]) host.append(make('strong', t[2]));
    else if (t[4]) host.append(make('code', t[4]));
    else if (t[9]) host.append(make('em', t[9]));
    else {
      const a = make('a', t[6]);
      const u = new URL(t[7], new URL('docs/', location.href));
      if (['http:', 'https:'].includes(u.protocol)) a.href = u.href;
      if (u.origin === location.origin) {
        const topic = topics.find(([id]) => u.pathname.endsWith('/docs/' + id + '.md'));
        if (topic) a.href = '#' + topic[0] + (u.hash ? '/' + u.hash.slice(1) : '');
        if (u.pathname.includes('/examples/') || u.pathname.endsWith('.zip')) a.download = '';
      }
      host.append(a);
    }
  }
  host.append(line.slice(last));
}
let token = 0;
// #chapter or #chapter/section-heading.
async function read() {
  const [chapter, section] = location.hash.slice(1).split('/');
  const id = topics.find((t) => t[0] === chapter)?.[0] || 'workshop',
    rev = ++token;
  for (const a of nav.children) {
    if (a.hash === '#' + id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  try {
    const res = await fetch('docs/' + id + '.md');
    if (!res.ok) throw Error('The selected chapter could not be read.');
    const raw = (await res.text()).replaceAll('\r\n', '\n'); // A Git copy on Windows has CRLF
    if (rev !== token) return;
    const body = new DocumentFragment();
    let list;
    for (const block of raw.trim().split(/\n\s*\n/)) {
      const lines = block.split('\n');
      const picture = /^!\[([^\]]+)\]\(([^\s)]+)\)$/.exec(block);
      if (picture) {
        const url = new URL(picture[2], new URL('docs/', location.href));
        if (url.origin === location.origin) {
          const img = make('img');
          img.className = 'manual-figure';
          img.src = url.href;
          img.alt = picture[1];
          img.loading = 'lazy';
          body.append(img);
          continue;
        }
      }
      if (lines.length > 2 && /^\|[ \t:|-]+\|$/.test(lines[1])) {
        const wrap = make('div'),
          table = make('table');
        wrap.className = 'manual-table';
        for (const [i, line] of lines.entries()) {
          if (i === 1) continue;
          const row = table.insertRow();
          for (const cell of line.replace(/^\||\|$/g, '').split('|')) {
            const node = make(i === 0 ? 'th' : 'td');
            if (i === 0) node.scope = 'col';
            inline(node, cell.trim());
            row.append(node);
          }
        }
        wrap.append(table);
        body.append(wrap);
        continue;
      }
      list = null;
      for (const line of block.split('\n')) {
        if (!line.trim()) continue;
        const head = /^(#{1,3}) (.+)/.exec(line),
          item = /^(\d+\.|-) (.+)/.exec(line);
        let elem,
          content = line;
        if (head) {
          elem = make('h' + head[1].length);
          content = head[2];
          elem.id = slug(content.replace(/[*`]/g, ''));
          body.append(elem);
        } else if (item) {
          const tag = item[1] === '-' ? 'ul' : 'ol';
          if (list?.localName !== tag) {
            list = make(tag);
            body.append(list);
          }
          elem = make('li');
          content = item[2];
          list.append(elem);
        } else {
          elem = make('p');
          body.append(elem);
        }
        inline(elem, content);
      }
    }
    article.replaceChildren(body);
    document.title = article.querySelector('h1').textContent + ' · Eidolarium';
    const at = section && document.getElementById(decodeURIComponent(section));
    if (at) at.scrollIntoView();
    else window.scrollTo(0, 0);
  } catch (e) {
    if (rev === token) article.textContent = e.message;
  }
}
addEventListener('hashchange', read);
read();
