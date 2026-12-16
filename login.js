// Sign-in page, and on a fresh server the form that creates the administrator.
import { accountRequest, safeNext } from './account-client.js';

const $ = (id) => document.getElementById(id);
const next = safeNext(new URLSearchParams(location.search).get('next'));
let setup = false;

function showSetup() {
  setup = true;
  $('title').textContent = 'Set up Prism Stage';
  $('intro').textContent =
    'Nobody has an account yet. Enter the setup code from the server log and choose the administrator name and password.';
  $('code-field').hidden = false;
  $('confirm-field').hidden = false;
  $('password').autocomplete = 'new-password';
  $('submit').textContent = 'Create administrator';
  $('code').focus();
}

async function start() {
  try {
    const status = await accountRequest('status');
    if (!status.enabled || status.user) return location.replace(next);
    if (status.setup) showSetup();
    else $('username').focus();
  } catch (e) {
    $('error').textContent = e.message;
  }
}

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const username = $('username').value.trim();
  const password = $('password').value;
  $('error').textContent = '';
  if (!username || !password) return ($('error').textContent = 'Enter your name and password.');
  if (setup && password !== $('confirm').value) return ($('error').textContent = 'The passwords differ.');
  $('submit').disabled = true;
  try {
    if (setup) await accountRequest('setup', { code: $('code').value, username, password });
    else await accountRequest('login', { username, password });
    location.replace(next);
  } catch (e) {
    $('error').textContent = e.message;
    $('password').select();
  } finally {
    $('submit').disabled = false;
  }
});

start();
