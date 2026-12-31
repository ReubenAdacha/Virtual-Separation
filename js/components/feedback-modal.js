import { esc } from '../utils/helpers.js';

let dialog;

function ensure() {
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.className = 'lab-dialog';
  dialog.innerHTML = '<form method="dialog"><h3 data-title></h3><div data-body></div><button class="btn btn-primary" value="close">Close</button></form>';
  document.body.append(dialog);
  return dialog;
}

/** tone: 'ok' | 'warn' | 'error' | 'info'. items: list of strings. */
export function showFeedback({ title, tone = 'info', intro = '', items = [] }) {
  const d = ensure();
  d.dataset.tone = tone;
  d.querySelector('[data-title]').textContent = title;
  d.querySelector('[data-body]').innerHTML =
    (intro ? `<p>${esc(intro)}</p>` : '') + (items.length ? `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '');
  if (!d.open) d.showModal();
}
