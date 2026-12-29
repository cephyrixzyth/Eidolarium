// Sign-in page, and on a fresh server the form that creates the administrator.
import { accountRequest, safeNext } from './account-client.js';
import { ENGLISH, chooseLanguage, createInterfaceLanguage, keepSiteLanguage } from './interface-language.js';

const $ = (id) => document.getElementById(id);
const next = safeNext(new URLSearchParams(location.search).get('next'));
let setup = false;
let joining = false; // making an account of one's own
let signup = 'off';

function showSetup() {
  setup = true;
  $('title').textContent = 'Set up Eidolarium';
  $('intro').textContent =
    'Nobody has an account yet. Enter the setup code from the server log and choose the administrator name and password.';
  $('code-field').hidden = false;
  $('confirm-field').hidden = false;
  $('password').autocomplete = 'new-password';
  $('submit').textContent = 'Create administrator';
  $('code').focus();
}

function showJoin(on) {
  joining = on;
  $('title').textContent = on ? 'Create an account' : 'Sign in';
  $('intro').textContent = !on
    ? 'Sign in to open the studio and your saved shows.'
    : signup === 'approve'
      ? 'Choose a name and a password of at least 8 characters. An administrator lets you in after that.'
      : 'Choose a name and a password of at least 8 characters.';
  $('confirm-field').hidden = !on;
  $('password').autocomplete = on ? 'new-password' : 'current-password';
  $('submit').textContent = on ? 'Create account' : 'Sign in';
  $('join').textContent = on ? 'I have an account' : 'Create an account';
  $('error').textContent = $('done').textContent = '';
  $('username').focus();
}
$('join').onclick = () => showJoin(!joining);

// In the language this browser's studio was set to, or the one for everyone.
function speak(site) {
  let own = '';
  try {
    own = JSON.parse(localStorage.getItem('eidolarium.settings.v1'))?.['ui.language'];
  } catch {
    /* nothing chosen here */
  }
  const code = chooseLanguage(own, site);
  if (code !== ENGLISH) createInterfaceLanguage().set(code).catch(() => {});
}
async function start() {
  try {
    const status = await accountRequest('status');
    speak(keepSiteLanguage(status.language));
    if (!status.enabled || status.user) return location.replace(next);
    if (status.setup) return showSetup();
    signup = status.signup || 'off';
    $('join').hidden = signup === 'off';
    $('username').focus();
  } catch (e) {
    $('error').textContent = e.message;
  }
}

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const username = $('username').value.trim();
  const password = $('password').value;
  $('error').textContent = $('done').textContent = '';
  if (!username || !password) return ($('error').textContent = 'Enter your name and password.');
  if ((setup || joining) && password !== $('confirm').value) return ($('error').textContent = 'The passwords differ.');
  $('submit').disabled = true;
  try {
    if (setup) await accountRequest('setup', { code: $('code').value, username, password });
    else if (joining) {
      const { waiting } = await accountRequest('signup', { username, password });
      if (waiting) {
        showJoin(false);
        $('form').reset();
        $('done').textContent = 'Your account is made. You can sign in as soon as an administrator has let you in.';
        return;
      }
    } else await accountRequest('login', { username, password });
    location.replace(next);
  } catch (e) {
    $('error').textContent = e.message;
    $('password').select();
  } finally {
    $('submit').disabled = false;
  }
});

start();
