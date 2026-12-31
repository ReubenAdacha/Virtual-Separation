import { esc } from '../utils/helpers.js';

export function renderTray(host, types, byType, root, { onSelect, onDragStart }) {
  host.innerHTML = types.map((t) => `
    <button type="button" class="tray-item" data-type="${t}" aria-pressed="false" title="${esc(byType[t].description)}">
      <img src="${root}${byType[t].svg}" alt="" width="56" height="56" draggable="false">
      <span>${esc(byType[t].name)}</span>
    </button>`).join('');
  const items = () => [...host.querySelectorAll('.tray-item')];
  const rove = (to) => items().forEach((b) => { b.tabIndex = b === to ? 0 : -1; });
  rove(items()[0]);
  host.setAttribute('role', 'group'); host.setAttribute('aria-label', 'Equipment tray. Use the arrow keys to move between items.');
  host.addEventListener('focusin', (e) => { const b = e.target.closest('.tray-item'); if (b) rove(b); });
  host.addEventListener('keydown', (e) => {
    const list = items(), i = list.indexOf(document.activeElement);
    if (i < 0) return;
    const next = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (next == null) return;
    e.preventDefault(); const t = list[Math.max(0, Math.min(list.length - 1, next))]; rove(t); t.focus();
  });
  host.addEventListener('click', (e) => {
    const b = e.target.closest('.tray-item');
    if (b) onSelect(b.dataset.type);
  });
  host.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.tray-item');
    if (b && e.pointerType !== 'touch' && e.button === 0) onDragStart(b.dataset.type, e);
  });
}

export function markTray(host, selectedType) {
  host.querySelectorAll('.tray-item').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === selectedType)));
}
