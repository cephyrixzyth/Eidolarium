// Talks to the server's sign-in and saved-show endpoints (accounts.py).
import { OLD_USER_COOKIE } from './legacy-names.js';

/** GET when `body` is omitted, otherwise a JSON POST. Resolves with the parsed reply. */
export async function accountRequest(path, body, { fetchImpl = globalThis.fetch, keepalive = false } = {}) {
  const init = body === undefined
    ? { credentials: 'same-origin', cache: 'no-store' }
    : {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Account': '1' },
        body: JSON.stringify(body),
        ...(keepalive && { keepalive }),
      };
  let response;
  try {
    response = await fetchImpl('/account/' + path, init);
  } catch {
    throw new Error('The server could not be reached.');
  }
  const text = await response.text();
  if (!response.ok) {
    let message = '';
    try {
      message = JSON.parse(text).error;
    } catch {}
    const error = new Error(message || 'The server answered ' + response.status + '.');
    error.status = response.status;
    throw error;
  }
  return path.startsWith('shows/open') ? text : JSON.parse(text || '{}');
}

/** Only same-site paths, so a crafted sign-in link cannot send people elsewhere. */
export function safeNext(value) {
  // Browsers drop tabs and newlines, so '/<tab>/other.site' would become '//other.site'.
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(value))
    return '/';
  return value;
}

/** The signed-in name the server set for this page, or '' when sign-in is off. */
export function signedInName(cookie = globalThis.document?.cookie ?? '') {
  const jar = new Map();
  for (const part of cookie.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (!jar.has(key)) jar.set(key, rest.join('='));
  }
  const name = jar.get('eidolarium_user') ?? jar.get(OLD_USER_COOKIE) ?? '';
  return /^[A-Za-z0-9][A-Za-z0-9._-]{1,31}$/.test(name) ? name : '';
}

/** Keeps each person's in-browser copy apart on a shared computer. */
export function personalKey(key, name = signedInName()) {
  return name ? key + '@' + name.toLowerCase() : key;
}
