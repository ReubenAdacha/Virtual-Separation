import { esc } from '../utils/helpers.js';

export class MeasurementPanel {
  constructor(host, manager) {
    this.host = host;
    this.manager = manager;
    this.cells = new Map();
    this.host.innerHTML = manager.snapshot().map((m) => `<div><dt>${esc(m.label)}</dt><dd class="num" data-id="${m.id}"></dd></div>`).join('');
    this.host.querySelectorAll('dd').forEach((dd) => this.cells.set(dd.dataset.id, dd));
    this.update();
  }

  update() {
    for (const m of this.manager.snapshot()) {
      const text = `${m.value}${m.unit ? ` ${m.unit}` : ''}`;
      const cell = this.cells.get(m.id);
      if (cell && cell.textContent !== text) cell.textContent = text;
    }
  }
}
