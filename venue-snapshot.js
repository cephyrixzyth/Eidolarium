// A plan for a client as one read-only web page: the room can be turned and
// walked through, nothing can be changed, and nothing is loaded from anywhere.
// With a password the room is encrypted in the file itself.

const toText = (b) => {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
};
const squeeze = async (text) => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
export const ROUNDS = 310000;
async function keyFrom(password, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
}
// room: { title: {…}, modes: [{ id, name, list, legend }], picture, plate }
export async function sealRoom(room, password = '') {
  const data = await squeeze(JSON.stringify(room));
  if (!password) return { data: toText(data) };
  if (!globalThis.crypto?.subtle) throw new Error('A password needs a secure page: open the studio from this computer or over HTTPS.');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt), data));
  return { data: toText(locked), salt: toText(salt), iv: toText(iv), rounds: ROUNDS };
}

// Runs inside the page. tools are the drawing functions of venue-view.js, which the
// file carries as text and a page on a server loads (plan-view.js).
export async function boot(sealed, { createRoomView, unpackList, orbitCamera, steerRoom, drawLabels }) {
  const $ = (id) => document.getElementById(id), from = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const open = async (bytes) => JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
  const show = async (room) => {
    $('lock').hidden = true;
    $('room').hidden = false;
    const canvas = $('view'), over = $('labels'), state = room.start;
    let view;
    try {
      view = createRoomView(canvas);
    } catch (e) {
      $('room').textContent = e.message;
      return;
    }
    const lists = room.modes.map((m) => unpackList(m.list));
    let queued = 0;
    const paint = () => {
      queued = 0;
      const k = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * k), h = Math.round(canvas.clientHeight * k);
      if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height, over.width, over.height] = [w, h, w, h];
      const camera = orbitCamera(state), ctx = over.getContext('2d');
      view.draw(camera);
      ctx.clearRect(0, 0, w, h);
      if ($('names').checked) drawLabels(ctx, camera, view.list.labels, w, h, k);
    };
    const draw = () => (queued ||= requestAnimationFrame(paint));
    const pick = (i) => {
      view.setList(lists[i]);
      const legend = room.modes[i].legend;
      $('legend').replaceChildren(
        ...(legend.ramp
          ? [document.createTextNode(Math.round(legend.low) + ' '), Object.assign(document.createElement('i'), { className: 'ramp' }), document.createTextNode(' ' + Math.round(legend.high) + ' ' + legend.unit)]
          : legend.rows.map(([colour, text]) => {
              const s = document.createElement('span'), dot = document.createElement('i');
              dot.style.background = colour;
              s.append(dot, text);
              return s;
            })),
      );
      if (legend.ramp) $('legend').querySelector('.ramp').style.background = 'linear-gradient(90deg,' + legend.ramp.join() + ')';
      draw();
    };
    $('mode').append(...room.modes.map((m, i) => new Option(m.name, i)));
    $('mode').onchange = () => pick(+$('mode').value);
    $('names').onchange = draw;
    $('walk').onclick = () => {
      state.walk = state.walk ? null : [...room.eye];
      state.flat = false;
      state.turn = state.walk ? [0, 0, 0] : [-32, -22, 0];
      $('walk').textContent = state.walk ? 'Look from outside' : 'Walk in the room';
      canvas.focus();
      draw();
    };
    for (const [k, v] of Object.entries(room.title)) if (v) $('title').append(Object.assign(document.createElement(k === 'project' ? 'h1' : 'span'), { textContent: v }));
    if (room.picture) {
      const image = new Image();
      image.src = room.picture;
      await image.decode().catch(() => {});
      view.setPicture(0, image);
    }
    if (room.plate) await view.setPlate(room.plate).catch(() => {});
    steerRoom(canvas, state, draw);
    addEventListener('resize', draw);
    pick(+$('mode').value);
  };
  if (!sealed.salt) return show(await open(from(sealed.data)));
  $('lock').hidden = false;
  $('lock').onsubmit = async (e) => {
    e.preventDefault();
    $('wrong').textContent = 'Opening…';
    try {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode($('password').value), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: from(sealed.salt), iterations: sealed.rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      await show(await open(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: from(sealed.iv) }, key, from(sealed.data)))));
    } catch {
      $('wrong').textContent = 'That password does not open this plan.';
    }
  };
}

export const STYLE = `*{box-sizing:border-box}body{margin:0;background:#101216;color:#e8eaf0;font:14px/1.4 system-ui,sans-serif;height:100vh}[hidden]{display:none!important}
#room{display:flex;flex-direction:column;height:100vh}header,footer{display:flex;flex-wrap:wrap;gap:.5rem 1.2rem;align-items:baseline;padding:.6rem 1rem}h1{font-size:1.15rem;margin:0}#title{display:flex;flex-wrap:wrap;gap:.3rem 1.2rem;align-items:baseline;flex:1;color:#aab0bc}#title h1{color:#fff}
.stage{position:relative;flex:1;min-height:0}canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}#labels{pointer-events:none}button,select,input{font:inherit;color:inherit;background:#23272f;border:1px solid #454b57;border-radius:6px;padding:.3rem .6rem}
#legend{display:flex;flex-wrap:wrap;gap:.3rem 1rem;flex:1}#legend i{display:inline-block;width:.8rem;height:.8rem;border-radius:3px;margin-right:.35rem;vertical-align:-1px}#legend .ramp{width:9rem;margin:0 .5rem}#lock{max-width:22rem;margin:20vh auto;display:grid;gap:.7rem;padding:1rem}footer{color:#aab0bc}`;
export const BODY = `<form id="lock" hidden><h1>This plan has a password</h1><input id="password" type="password" aria-label="Password" autocomplete="off" autofocus><button>Open</button><p id="wrong" role="alert"></p></form>
<div id="room" hidden><header><div id="title"></div><label>Show <select id="mode"></select></label><label><input type="checkbox" id="names" checked> Names</label><button type="button" id="walk">Walk in the room</button></header>
<div class="stage"><canvas id="view" tabindex="0" aria-label="The room. Drag to turn, scroll to come closer, W A S D to walk."></canvas><canvas id="labels" aria-hidden="true"></canvas></div>
<footer><div id="legend"></div><span>Drag to turn, right-drag to slide, scroll to come closer, W A S D to walk. Read only.</span></footer></div>`;
export function snapshotPage(sealed, viewSource, name = 'Plan') {
  const safe = String(name).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';'), inside = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>${safe}</title><style>${STYLE}</style></head><body>
${BODY}
<script type="module">${inside(viewSource.replace(/^export /gm, ''))}
(${inside(boot.toString())})(${JSON.stringify(sealed)}, { createRoomView, unpackList, orbitCamera, steerRoom, drawLabels });</script></body></html>`;
}
