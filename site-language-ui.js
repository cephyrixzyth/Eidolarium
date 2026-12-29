// Settings › Language for everyone: what the studio, the sign-in page, the phone
// remote and the guest page speak until somebody picks their own. With sign-in on
// an administrator chooses it; without, whoever sits at the studio's own computer.
import { LANGUAGES, keepSiteLanguage, keptSiteLanguage } from './interface-language.js';
import { accountRequest } from './account-client.js';

export async function mountSiteLanguage({ addPanel, account, bridge, notify, onChange, request = accountRequest }) {
  const person = await account;
  if (person && !person.user.admin) return;
  let send = (language) => request('language', { language });
  if (!person) {
    // Nobody signs in: the launcher on this computer keeps it, when there is one.
    await new Promise((there) => {
      const stop = bridge.subscribe(({ available }) => available && (queueMicrotask(() => stop()), there()));
    });
    send = async (language) => {
      const r = await bridge.post('/api/language', JSON.stringify({ language }), 'application/json');
      const data = await r.json().catch(() => null);
      if (!r.ok || !data) throw new Error(data?.error || 'The launcher did not answer.');
      return data;
    };
  }
  const { content } = addPanel({
    id: 'site-language',
    title: 'Language for everyone',
    description: 'What the studio, the sign-in page and the phone pages speak at first. Anybody can still pick another language for themselves under Interface, and phones show their own language when it is there.',
    before: 'interface',
  });
  const el = (tag, className, props) => Object.assign(document.createElement(tag), { className, ...props }),
    row = el('div', 'st-row'),
    text = el('div', 'st-text'),
    field = el('div', 'st-field'),
    list = el('select', '', { id: 'site-language' });
  text.append(el('label', 'st-label', { htmlFor: 'site-language', textContent: 'Language for everyone' }));
  list.append(...LANGUAGES.map(([code, text]) => new Option(text, code)), new Option('The language of each browser', 'auto'));
  const show = () => (list.value = keptSiteLanguage() || 'en-US');
  show();
  list.onchange = async () => {
    list.disabled = true;
    try {
      keepSiteLanguage((await send(list.value)).language);
      onChange();
      notify('The language for everyone is changed.');
    } catch (e) {
      notify(e.message);
    }
    show();
    list.disabled = false;
  };
  row.dataset.search = 'language for everyone default';
  field.append(list);
  row.append(text, field);
  content.append(row);
  return { show };
}
