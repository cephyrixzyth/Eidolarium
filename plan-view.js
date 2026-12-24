// What a client's link opens (plan_links.py): the same read-only room as the page
// file, with the plan read from this server. The key stands after the "#" of the
// address, so it is in no server log, and goes to the server in a header.
import * as tools from './venue-view.js';
import { BODY, STYLE, boot } from './venue-snapshot.js';

const state = document.getElementById('state');
async function open() {
  const key = location.hash.slice(1);
  let reply;
  try {
    reply = await fetch('/account/plan-view', { headers: { 'X-Eidolarium-Plan': /^[\w-]{1,64}$/.test(key) ? key : '' }, credentials: 'omit', cache: 'no-store' });
  } catch {
    throw new Error('The server could not be reached. Try again later.');
  }
  const answer = await reply.json().catch(() => ({}));
  if (!reply.ok || !answer.plan) throw new Error(reply.status === 404 && answer.error ? answer.error : 'This plan cannot be opened here.');
  document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }));
  document.body.innerHTML = BODY;
  await boot(answer.plan, tools);
  const name = document.querySelector('#title h1')?.textContent;
  if (name) document.title = name;
}
open().catch((e) => {
  if (state.isConnected) state.textContent = e.message;
  else document.body.textContent = e.message;
});
// Another key in the same tab.
addEventListener('hashchange', () => location.reload());
