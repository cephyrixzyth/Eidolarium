// Who made the pictures and clips taken from online libraries, and under which
// licence. Saved with the show, so the credits travel with it. Pure.
export const MAX_CREDITS = 200;
const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const link = (v) => (typeof v === 'string' && /^https?:\/\/[^\s"'<>]+$/.test(v) ? v.slice(0, 500) : '');

export function validateCredits(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).flatMap((c) => {
    const title = text(c?.title, 200),
      licence = text(c?.licence, 80);
    if (!title || !licence) return [];
    const out = { title, licence };
    for (const [key, value] of [['by', text(c.by, 200)], ['library', text(c.library, 60)], ['licenceUrl', link(c.licenceUrl)], ['page', link(c.page)]]) if (value) out[key] = value;
    const id = out.page || title + '|' + (out.by ?? '');
    if (seen.has(id)) return [];
    seen.add(id);
    return [out];
  }).slice(-MAX_CREDITS);
}
export const addCredit = (credits, credit) => validateCredits([...credits, credit]);

/** One line a credits list can use: "Title" by Name, licence, link. */
export const creditLine = (c) => '"' + c.title + '"' + (c.by ? ' by ' + c.by : '') + ', ' + c.licence + (c.library ? ', via ' + c.library : '') + (c.page ? ', ' + c.page : '');
export const creditsText = (credits) => credits.map(creditLine).join('\n') + (credits.length ? '\n' : '');
/** Share-alike and no-derivatives licences deserve a second look before mixing. */
export const licenceNote = (licence) =>
  /\bND\b/i.test(licence) ? 'No changes allowed: do not mix or crop it.' : /\bNC\b/i.test(licence) ? 'Not for paid shows.' : /\bSA\b/i.test(licence) ? 'What you make with it must be shared under the same licence.' : '';
