// "My shows": the signed-in person's shows kept on the server, plus their
// password, sign-out and (for administrators) the people who can sign in.
// Shows nothing when the server runs without sign-in.
import { uiLocale } from './languages.js';
import { accountRequest } from './account-client.js';
import { icon } from './icons.js';
import { mountLive } from './live-ui.js';
import { createWorkSync } from './work-sync.js';

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
};
const when = (seconds) =>
  new Date(seconds * 1000).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short' });
const size = (bytes) =>
  bytes < 1024
    ? bytes + ' B'
    : bytes < 1048576
      ? Math.round(bytes / 1024) + ' KB'
      : bytes < 1073741824
        ? (bytes / 1048576).toFixed(1) + ' MB'
        : (bytes / 1073741824).toFixed(1) + ' GB';

/**
 * showText(): the current show as JSON text. showName(): its name.
 * openText(text): opens a show (resolves true when opened). notify(message).
 * legacyText(): the show this browser kept before sign-in was turned on, or null.
 * working: { key, savedText, open } for the show being worked on (work-sync.js).
 * live: { show, take, playMidi, announce } for editing a show together (live-ui.js).
 */
export async function mountAccount({ showText, showName, openText, notify, legacyText = () => null, live: studio, working, request = accountRequest }) {
  let status;
  try {
    status = await request('status');
  } catch {
    return null;
  }
  if (!status.enabled || !status.user) return null;
  const user = status.user;

  const openButton = el('button', { id: 'account-shows', type: 'button', title: 'Shows saved in your account' });
  openButton.setAttribute('aria-label', 'My shows');
  openButton.innerHTML = icon('cloud');
  openButton.append(el('span', { textContent: 'My shows' }));
  document.getElementById('rail-show')?.prepend(openButton);
  const status$ = document.querySelector('.workspace-status');
  if (status$) status$.lastChild.textContent = ' Signed in as ' + user.name;

  const live = mountLive({
    ...studio,
    request,
    user,
    notify,
    studio: { show: studio.show, take: studio.take, uploading: studio.uploading, open: (show) => openText(JSON.stringify(show)) },
  });
  // The show being worked on, copied to the account as it changes.
  const syncBox = el('input', { type: 'checkbox', id: 'account-sync' });
  const syncLine = el('span', { className: 'account-meta' });
  const syncSection = el('p', { className: 'account-sync' }, el('label', {}, syncBox, ' Keep the show I am working on in my account'), ' ', syncLine);
  let syncBar = null;
  function askSync(theirs, choose) {
    syncBar?.remove();
    syncBar = null;
    if (!theirs) return;
    const theirsButton = el('button', { type: 'button', className: 'secondary' }, 'Open that one');
    const mineButton = el('button', { type: 'button', className: 'secondary' }, 'Keep the one here');
    theirsButton.onclick = () => choose('theirs');
    mineButton.onclick = () => choose('mine');
    syncBar = el(
      'div',
      { id: 'work-sync-bar', className: 'safe-mode-bar' },
      el('span', {}, 'You also worked on “' + (theirs.name || 'a show') + '” ' + (theirs.device ? 'in ' + theirs.device : 'in another browser') + ', ' + when(theirs.updated) + '. Which one do you want to go on with?'),
      ' ',
      theirsButton,
      ' ',
      mineButton,
    );
    syncBar.setAttribute('role', 'alert');
    document.body.prepend(syncBar);
  }
  const sync = createWorkSync({
    ...working,
    request,
    notify,
    ask: askSync,
    busy: () => live.active, // The server saves that show by itself.
    onStatus({ on, at, waiting, error }) {
      syncBox.checked = on;
      syncLine.textContent = !on ? '' : waiting ? 'Waiting for your choice above.' : error ? 'Not copied: ' + error : at ? 'Last copied ' + when(at) : '';
    },
  });
  syncBox.checked = sync.enabled;
  syncBox.onchange = () => sync.turn(syncBox.checked);
  addEventListener('pagehide', () => sync.goodbye());
  // The show of somebody else that was last opened here, for saving it back.
  let borrowed = null;
  const list = el('ul', { className: 'account-list' });
  const sharedList = el('ul', { className: 'account-list' });
  const sharedSection = el('section', { hidden: true }, el('h3', {}, 'Shared with me'), sharedList);
  const saveBack = el('button', { type: 'button', hidden: true });
  const message = el('p', { className: 'account-message', role: 'status' });
  const saveButton = el('button', { type: 'button', className: 'account-primary' });
  const legacyButton = el('button', { type: 'button', className: 'account-legacy', hidden: true });
  // Video clips are copied to the account as they are used (media-assets.js).
  const clipLine = el('span', { className: 'account-meta' });
  const pruneButton = el('button', { type: 'button', hidden: true }, 'Remove clips no saved show uses');
  const clipsSection = el('p', { className: 'account-clips', hidden: true }, clipLine, ' ', pruneButton);
  pruneButton.onclick = async () => {
    const keep = [...new Set(showText().match(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g) || [])];
    try {
      const result = await request('clips/prune', { keep });
      say(result.removed ? 'Removed ' + result.removed + ' unused clips (' + size(result.bytes) + ').' : 'Every clip is in use.');
      refreshClips();
    } catch (e) {
      say(e.message, true);
    }
  };
  async function refreshClips() {
    try {
      const { clips, bytes, quota } = await request('clips');
      clipsSection.hidden = false;
      clipLine.textContent =
        'Video clips on the server: ' + clips.length + ' (' + size(bytes) + ' of ' + size(quota) + ')';
      pruneButton.hidden = !clips.length;
    } catch {
      clipsSection.hidden = true;
    }
  }
  const say = (text, bad = false) => {
    message.textContent = text;
    message.classList.toggle('bad', bad);
  };

  // Password change
  const current = el('input', { type: 'password', autocomplete: 'current-password' });
  const fresh = el('input', { type: 'password', autocomplete: 'new-password', minLength: 8 });
  const again = el('input', { type: 'password', autocomplete: 'new-password' });
  const passwordForm = el(
    'form',
    { className: 'account-form', hidden: true },
    el('label', {}, 'Current password', current),
    el('label', {}, 'New password', fresh),
    el('label', {}, 'New password again', again),
    el('button', { type: 'submit' }, 'Change password'),
  );
  passwordForm.onsubmit = async (event) => {
    event.preventDefault();
    if (fresh.value !== again.value) return say('The new passwords differ.', true);
    try {
      await request('password', { current: current.value, password: fresh.value });
      passwordForm.reset();
      passwordForm.hidden = true;
      say('Password changed. Other devices are signed out.');
    } catch (e) {
      say(e.message, true);
    }
  };

  // Signed-in devices
  const devices = el('ul', { className: 'account-list' });
  const endOthers = el('button', { type: 'button' }, 'Sign out all other devices');
  const devicesSection = el('section', { className: 'account-devices', hidden: true }, el('h3', {}, 'Signed-in devices'), devices, endOthers);
  async function refreshDevices() {
    try {
      const { sessions } = await request('sessions');
      endOthers.hidden = sessions.length < 2;
      devices.replaceChildren(
        ...sessions.map((s) => {
          const end = el('button', { type: 'button', className: 'account-danger' }, 'Sign out');
          end.onclick = async () => {
            try {
              const result = await request('sessions/end', { id: s.id });
              if (result.current) return location.assign('/login.html');
              say('Signed out ' + (s.device || 'that device') + '.');
            } catch (e) {
              say(e.message, true);
            }
            refreshDevices();
          };
          return el(
            'li',
            {},
            el('span', { className: 'account-name' }, s.device || 'Browser', s.current ? el('small', {}, ' this device') : null),
            el('span', { className: 'account-meta' }, 'Last used ' + when(s.seen) + ' · signed in ' + when(s.created)),
            el('span', { className: 'account-actions' }, end),
          );
        }),
      );
    } catch (e) {
      say(e.message, true);
    }
  }
  endOthers.onclick = async () => {
    try {
      const { ended } = await request('sessions/end-others', {});
      say(ended === 1 ? 'Signed out 1 other device.' : 'Signed out ' + ended + ' other devices.');
      refreshDevices();
    } catch (e) {
      say(e.message, true);
    }
  };

  // People (administrators)
  const people = el('ul', { className: 'account-list' });
  const newName = el('input', { autocomplete: 'off', spellcheck: false, autocapitalize: 'none' });
  const newPassword = el('input', { type: 'password', autocomplete: 'new-password' });
  const newAdmin = el('input', { type: 'checkbox' });
  const addForm = el(
    'form',
    { className: 'account-form' },
    el('label', {}, 'Name', newName),
    el('label', {}, 'Password', newPassword),
    el('label', { className: 'account-check' }, newAdmin, ' Administrator'),
    el('button', { type: 'submit' }, 'Add person'),
  );
  addForm.onsubmit = async (event) => {
    event.preventDefault();
    try {
      await request('users/create', { username: newName.value.trim(), password: newPassword.value, admin: newAdmin.checked });
      say('Added ' + newName.value.trim() + '. Give them their name and password.');
      addForm.reset();
      refreshPeople();
    } catch (e) {
      say(e.message, true);
    }
  };
  const peopleSection = el('section', { className: 'account-people', hidden: true }, el('h3', {}, 'People'), people, addForm);
  async function refreshPeople() {
    try {
      const { users } = await request('users');
      const waiting = users.filter((u) => u.waiting).length;
      peopleToggle.textContent = 'Manage people' + (waiting ? ' (' + waiting + ' waiting)' : '');
      people.replaceChildren(
        ...users.map((u) => {
          const letIn = u.waiting ? el('button', { type: 'button', className: 'account-primary' }, 'Let in') : null;
          if (letIn)
            letIn.onclick = async () => {
              try {
                await request('users/approve', { username: u.name });
                say(u.name + ' can sign in now.');
              } catch (e) {
                say(e.message, true);
              }
              refreshPeople();
            };
          const reset = el('button', { type: 'button' }, 'New password');
          reset.onclick = async () => {
            const password = prompt('New password for ' + u.name + ' (at least 8 characters):');
            if (!password) return;
            try {
              await request('users/password', { username: u.name, password });
              say('Changed the password for ' + u.name + '. They are signed out everywhere.');
            } catch (e) {
              say(e.message, true);
            }
          };
          const remove = el('button', { type: 'button', className: 'account-danger' }, 'Remove');
          remove.onclick = async () => {
            if (!confirm('Remove ' + u.name + ' and all ' + u.shows + ' of their saved shows? This cannot be undone.')) return;
            try {
              await request('users/delete', { username: u.name });
              if (u.name.toLowerCase() === user.name.toLowerCase()) return location.assign('/login.html');
              say('Removed ' + u.name + '.');
              refreshPeople();
            } catch (e) {
              say(e.message, true);
            }
          };
          return el(
            'li',
            {},
            el('span', { className: 'account-name' }, u.name, u.admin ? el('small', {}, ' administrator') : u.waiting ? el('small', {}, ' waiting to be let in') : null),
            el('span', { className: 'account-meta' }, u.shows + (u.shows === 1 ? ' show' : ' shows') + ' · ' + size(u.bytes)),
            el('span', { className: 'account-actions' }, letIn, reset, remove),
          );
        }),
      );
    } catch (e) {
      say(e.message, true);
    }
  }

  const passwordToggle = el('button', { type: 'button' }, 'Change password');
  passwordToggle.onclick = () => {
    passwordForm.hidden = !passwordForm.hidden;
    if (!passwordForm.hidden) current.focus();
  };
  const devicesToggle = el('button', { type: 'button' }, 'Signed-in devices');
  devicesToggle.onclick = () => {
    devicesSection.hidden = !devicesSection.hidden;
    if (!devicesSection.hidden) refreshDevices();
  };
  const peopleToggle = user.admin ? el('button', { id: 'account-people-toggle', type: 'button' }, 'Manage people' + (status.waiting ? ' (' + status.waiting + ' waiting)' : '')) : null;
  if (peopleToggle)
    peopleToggle.onclick = () => {
      peopleSection.hidden = !peopleSection.hidden;
      if (!peopleSection.hidden) refreshPeople();
    };
  const signOut = el('button', { type: 'button' }, 'Sign out');
  signOut.onclick = async () => {
    try {
      await request('logout', {});
    } catch {}
    location.assign('/login.html');
  };
  const close = el('button', { type: 'button', className: 'account-close', ariaLabel: 'Close', textContent: '×' });

  const dialog = el(
    'dialog',
    { id: 'account-dialog', className: 'account-dialog' },
    el('header', {}, el('div', {}, el('h2', {}, 'My shows'), el('p', {}, 'Signed in as ' + user.name + (user.admin ? ' · administrator' : ''))), close),
    el('div', { className: 'account-save' }, saveButton, saveBack, legacyButton),
    message,
    list,
    sharedSection,
    syncSection,
    clipsSection,
    el('footer', {}, passwordToggle, devicesToggle, peopleToggle, signOut),
    passwordForm,
    devicesSection,
    peopleSection,
  );
  document.body.append(dialog);
  close.onclick = () => dialog.close();

  // Opens the show for everybody who has it, or joins the people already in it.
  async function together(s) {
    try {
      say('Joining…');
      if (!(await live.start(s.id))) return say('');
      borrowed = null;
      dialog.close();
      notify('You are editing “' + s.name + '” together. Changes are saved on the server as you make them.');
    } catch (e) {
      say('Could not join ' + s.name + '. ' + e.message, true);
    }
  }
  const inside = (s) => (s.live?.length ? ' · being edited by ' + s.live.join(', ') : '');
  const togetherButton = (s) => {
    const here = live.active && live.show === s.id;
    const b = el('button', { type: 'button', disabled: here }, here ? 'You are in it' : s.live?.length ? 'Join' : 'Edit together');
    b.onclick = () => together(s);
    return b;
  };
  // Who has one of my shows, and what they may do with it.
  function shareForm(s) {
    const box = el('div', { className: 'account-share' });
    const change = async (person, mode, said) => {
      try {
        s.shared = (await request('shared/set', { show: s.id, person, mode })).shared;
        say(said);
      } catch (e) {
        say(e.message, true);
      }
      draw();
    };
    const modes = () => {
      const pick = el('select', {}, new Option('can look', 'view'), new Option('can edit', 'edit'));
      return pick;
    };
    let names = [];
    function draw() {
      const rows = s.shared.map((h) => {
        const who = h.person || 'Everybody here';
        const pick = modes();
        pick.value = h.edit ? 'edit' : 'view';
        pick.setAttribute('aria-label', 'What ' + who + ' may do');
        pick.onchange = () => change(h.person, pick.value, who + (pick.value === 'edit' ? ' can edit ' : ' can look at ') + s.name + '.');
        const stop = el('button', { type: 'button', className: 'account-danger' }, 'Stop sharing');
        stop.onclick = () => change(h.person, 'off', 'No longer shared with ' + who + '.');
        return el('div', { className: 'account-share-row' }, el('span', {}, who), pick, stop);
      });
      const left = names.filter((n) => !s.shared.some((h) => h.person === n));
      const person = el('select', {}, ...left.map((n) => new Option(n, n)), s.shared.some((h) => !h.person) ? null : new Option('Everybody here', ''));
      person.setAttribute('aria-label', 'Share with');
      const mode = modes();
      mode.setAttribute('aria-label', 'What they may do');
      const add = el('button', { type: 'button' }, 'Share');
      add.onclick = () => change(person.value || null, mode.value, 'Shared with ' + (person.value || 'everybody here') + '. It is under My shows for them.');
      const link = el('button', { type: 'button', title: 'For people it is shared with. They sign in and go straight in.' }, 'Copy a link to it');
      link.onclick = async () => {
        const address = location.origin + location.pathname + '#join=' + s.id;
        try {
          await navigator.clipboard.writeText(address);
          say('Copied the link. It opens for the people the show is shared with.');
        } catch {
          say('The link is ' + address);
        }
      };
      box.replaceChildren(...rows, el('div', { className: 'account-share-row' }, person.options.length ? person : null, person.options.length ? mode : null, person.options.length ? add : null, link));
    }
    box.fill = async () => {
      try {
        names = (await request('shared/people')).people;
      } catch (e) {
        say(e.message, true);
      }
      draw();
    };
    return box;
  }
  function renderShared(shows) {
    sharedSection.hidden = !shows.length;
    sharedList.replaceChildren(
      ...shows.map((s) => {
        const open = el('button', { type: 'button' }, 'Open a copy');
        open.onclick = async () => {
          try {
            const text = await request('shows/open?id=' + s.id);
            await live.leave();
            if (!(await openText(text))) return;
            borrowed = s.edit ? s : null;
            dialog.close();
          } catch (e) {
            say('Could not open ' + s.name + '. ' + e.message, true);
          }
        };
        const drop = s.direct ? el('button', { type: 'button', className: 'account-danger' }, 'Remove') : null;
        if (drop)
          drop.onclick = async () => {
            if (!confirm('Take “' + s.name + '” off your list? ' + s.owner + ' can share it with you again.')) return;
            try {
              await request('shared/leave', { show: s.id });
              refresh();
            } catch (e) {
              say(e.message, true);
            }
          };
        return el(
          'li',
          {},
          el('span', { className: 'account-name' }, s.name, el('small', {}, ' from ' + s.owner)),
          el('span', { className: 'account-meta' }, (s.edit ? 'You can edit it' : 'You can look at it') + ' · ' + when(s.updated) + inside(s)),
          el('span', { className: 'account-actions' }, togetherButton(s), open, drop),
        );
      }),
    );
  }
  saveBack.onclick = async () => {
    try {
      const saved = await request('shared/save', { show: borrowed.id, text: showText(), base: borrowed.updated });
      borrowed.updated = saved.updated;
      say('Saved to ' + borrowed.owner + '’s “' + borrowed.name + '”.');
      refresh();
    } catch (e) {
      say(e.message, true);
    }
  };

  async function refresh() {
    refreshClips();
    saveBack.hidden = !borrowed || live.active;
    if (borrowed) saveBack.textContent = 'Save to ' + borrowed.owner + '’s “' + borrowed.name + '”';
    saveButton.textContent = 'Save “' + showName() + '” to my account';
    const legacy = legacyText();
    let legacyName = '';
    try {
      legacyName = legacy ? JSON.parse(legacy).name || 'Studio session' : '';
    } catch {}
    legacyButton.hidden = !legacyName || legacy === showText();
    legacyButton.textContent = 'Open “' + legacyName + '”, kept in this browser before sign-in';
    try {
      const { shows, shared = [] } = await request('shows');
      renderShared(shared);
      if (!shows.length) {
        list.replaceChildren(el('li', { className: 'account-empty' }, 'No shows saved yet. Save the current show to keep it on the server.'));
        return;
      }
      list.replaceChildren(
        ...shows.map((s) => {
          const open = el('button', { type: 'button' }, 'Open');
          open.onclick = async () => {
            try {
              const text = await request('shows/open?name=' + encodeURIComponent(s.name));
              await live.leave();
              if (!(await openText(text))) return;
              borrowed = null;
              dialog.close();
            } catch (e) {
              say('Could not open ' + s.name + '. ' + e.message, true);
            }
          };
          const remove = el('button', { type: 'button', className: 'account-danger' }, 'Delete');
          remove.onclick = async () => {
            if (!confirm('Delete “' + s.name + '” from your account? This cannot be undone.')) return;
            try {
              await request('shows/delete', { name: s.name });
              say('Deleted ' + s.name + '.');
              refresh();
            } catch (e) {
              say(e.message, true);
            }
          };
          const form = shareForm(s);
          form.hidden = true;
          const share = el('button', { type: 'button' }, 'Share');
          share.setAttribute('aria-expanded', 'false');
          share.onclick = () => {
            form.hidden = !form.hidden;
            share.setAttribute('aria-expanded', String(!form.hidden));
            if (!form.hidden) form.fill();
          };
          const people = s.shared.map((h) => h.person || 'everybody here');
          return el(
            'li',
            {},
            el('span', { className: 'account-name' }, s.name),
            el('span', { className: 'account-meta' }, when(s.updated) + ' · ' + size(s.bytes) + (people.length ? ' · shared with ' + people.join(', ') : '') + inside(s)),
            el('span', { className: 'account-actions' }, togetherButton(s), open, share, remove),
            form,
          );
        }),
      );
    } catch (e) {
      if (e.status === 401) return location.assign('/login.html?next=' + encodeURIComponent(location.pathname + location.hash));
      say(e.message, true);
    }
  }

  async function save() {
    const name = showName();
    const body = { name, show: showText() };
    try {
      try {
        await request('shows/save', body);
      } catch (e) {
        if (e.status !== 409 || !confirm('“' + name + '” is already saved in your account. Replace it?')) throw e;
        await request('shows/save', { ...body, overwrite: true });
      }
      say('Saved “' + name + '” to your account.');
      notify?.('Saved ' + name + ' to your account.');
      refresh();
      return true;
    } catch (e) {
      say(e.message, true);
      return false;
    }
  }
  saveButton.onclick = save;
  legacyButton.onclick = async () => {
    const text = legacyText();
    if (text && (await openText(text))) dialog.close();
  };

  const open = () => {
    if (dialog.open) return;
    say('');
    refresh();
    dialog.showModal();
  };
  openButton.onclick = open;
  // For the walkthrough: shows or puts away the people, for an administrator.
  function showPeople(on) {
    if (peopleToggle && peopleSection.hidden === on) peopleToggle.onclick();
  }
  // A link somebody sent to a show they share.
  async function followJoinLink() {
    const id = Number(/^#join=(\d{1,15})$/.exec(location.hash)?.[1] || 0);
    if (!id) return;
    history.replaceState(null, '', '#stage');
    dispatchEvent(new HashChangeEvent('hashchange'));
    openButton.onclick();
    const { shows, shared } = await request('shows');
    const found = [...shows, ...shared].find((s) => s.id === id);
    if (!found) return say('That show is not here, or it is not shared with you.', true);
    if (confirm('Edit “' + found.name + '” together? It takes the place of the show that is open here, which is kept under Restore previous.')) await together(found);
  }
  addEventListener('hashchange', () => followJoinLink().catch((e) => say(e.message, true)));
  followJoinLink().catch((e) => say(e.message, true));
  return { dialog, open, showPeople, refresh, save, user, live, sync };
}
