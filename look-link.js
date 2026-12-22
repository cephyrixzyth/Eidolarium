// Share links: a look packed into the part of an address after #, which no
// server ever sees. Whoever opens the link in their Eidolarium is asked before
// anything is added. Video clips and pictures stay out: they are only names in
// the look, as in an artwork file.
const MARK = 'look=';
// Chat apps and browsers cut or refuse much longer addresses.
export const LINK_LIMIT = 32000;
const TEXT_LIMIT = 4 * 1024 * 1024;

const to64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const from64 = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function packLook(doc) {
  const stream = new Blob([JSON.stringify(doc)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return MARK + to64(new Uint8Array(await new Response(stream).arrayBuffer()));
}

export async function lookLink(doc, base) {
  const link = base + '#' + (await packLook(doc));
  if (link.length > LINK_LIMIT) throw new Error('This look is too large for a link. Send it as an artwork file instead.');
  return link;
}

/** Copies a link to a look, or shows it where the clipboard is closed. */
export async function shareLook(doc, notify) {
  try {
    const link = await lookLink(doc, location.origin + location.pathname);
    try {
      await navigator.clipboard.writeText(link);
      notify('Copied a link to ' + doc.name + '. Whoever opens it in their Eidolarium can add the look.');
    } catch {
      history.replaceState(null, '', link);
      notify('The browser keeps the clipboard closed. The link is in the address bar now: copy it from there.');
    }
  } catch (e) {
    notify(e.message);
  }
}

export const isLookLink = (text) => /(^|#)look=[A-Za-z0-9_-]+\s*$/.test(String(text));

/** The artwork document in a link or in its part after #. */
export async function readLook(text) {
  const packed = /(?:^|#)look=([A-Za-z0-9_-]+)\s*$/.exec(String(text))?.[1];
  if (!packed) throw new Error('That is not a look link.');
  let json = '';
  try {
    const reader = new Blob([from64(packed)]).stream().pipeThrough(new DecompressionStream('deflate-raw')).pipeThrough(new TextDecoderStream()).getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      json += r.value;
      // A tiny link can unpack to gigabytes.
      if (json.length > TEXT_LIMIT) {
        reader.cancel().catch(() => {});
        throw new Error('large');
      }
    }
    const doc = JSON.parse(json);
    if (!doc || typeof doc !== 'object' || typeof doc.name !== 'string' || !doc.model) throw new Error('shape');
    return doc;
  } catch {
    throw new Error('The look link is damaged or cut short.');
  }
}

/** Asks before a look from a link is added. Resolves to true or false. */
export function askToAdd(doc) {
  const dialog = document.createElement('dialog');
  dialog.className = 'look-ask';
  const title = document.createElement('h2');
  title.textContent = 'Add “' + doc.name.slice(0, 96) + '”?';
  const text = document.createElement('p');
  const layers = Array.isArray(doc.model.layers) ? doc.model.layers.length : 0;
  text.textContent = 'This link holds a look with ' + layers + (layers === 1 ? ' layer' : ' layers') + '. It joins the scene library of this show and goes on screen.';
  const row = document.createElement('div');
  row.className = 'ws-buttons';
  const make = (label, cls, value) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.onclick = () => dialog.close(value);
    row.append(b);
  };
  make('Add look', 'primary', 'yes');
  make('Not now', 'secondary', '');
  dialog.append(title, text, row);
  document.body.append(dialog);
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === 'yes');
    };
  });
}
