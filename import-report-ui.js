// The import report dialog: what came through when a preset was imported.
const SECTIONS = [
  ['kept', 'Came through'],
  ['changed', 'Works differently here'],
  ['dropped', 'Not used by the studio'],
];
let dialog;
export function showImportReport(name, report) {
  if (!report) return;
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.className = 'sm-dialog import-report';
    dialog.id = 'import-report';
    dialog.setAttribute('aria-labelledby', 'import-report-title');
    document.body.append(dialog);
  }
  const head = document.createElement('div');
  head.className = 'sm-dialog-head';
  const title = document.createElement('strong');
  title.id = 'import-report-title';
  title.textContent = 'Import report: ' + name;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'secondary';
  close.textContent = 'Close';
  close.onclick = () => dialog.close();
  head.append(title, close);
  const format = document.createElement('p');
  format.className = 'import-report-format';
  format.textContent = report.format;
  const body = [head, format];
  for (const [key, label] of SECTIONS) {
    const items = report[key] || [];
    if (!items.length) continue;
    const section = document.createElement('section');
    section.dataset.section = key;
    const h = document.createElement('h3');
    h.textContent = label;
    const list = document.createElement('ul');
    list.append(
      ...items.map((text) => {
        const li = document.createElement('li');
        li.textContent = text;
        return li;
      }),
    );
    section.append(h, list);
    body.push(section);
  }
  dialog.replaceChildren(...body);
  if (!dialog.open) dialog.showModal();
}
