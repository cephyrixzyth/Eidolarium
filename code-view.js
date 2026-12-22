// The shader text being edited, for the "Live code" overlay: what is in the
// editor, where the caret is, and when it last changed.
export const codeView = { text: '', caret: 0, at: -1e9 };

/** The `rows` lines around the caret: { first, lines, caretLine, caretColumn }. */
export function codeWindow(view, rows) {
  const lines = view.text.split('\n');
  const before = view.text.slice(0, view.caret).split('\n');
  const line = before.length - 1;
  const first = Math.max(0, Math.min(line - Math.floor(rows / 2), lines.length - rows));
  return { first, lines: lines.slice(first, first + rows).map((l) => l.replace(/\t/g, '  ').slice(0, 160)), caretLine: line - first, caretColumn: before[line].replace(/\t/g, '  ').length };
}
