import { esc } from '../utils/helpers.js';

export class ObservationConsole {
  constructor(host, getTime) {
    this.list = host;
    this.getTime = getTime;
  }

  log(type, message) {
    const li = document.createElement('li');
    li.dataset.type = type;
    const t = Math.floor(this.getTime());
    li.innerHTML = `<span class="num">${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}</span><span class="kind">${{ ok: 'OK', warn: 'Warning', error: 'Error', info: 'Note' }[type] ?? 'Note'}</span><span>${esc(message)}</span>`;
    this.list.append(li);
    while (this.list.children.length > 200) this.list.firstElementChild.remove();
    const box = this.list.parentElement; box.scrollTop = box.scrollHeight;
  }

  clear() { this.list.replaceChildren(); }
}
