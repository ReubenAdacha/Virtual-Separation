const NS = 'http://www.w3.org/2000/svg';
export const ITEM = 110;
const HALF = ITEM / 2;

export class EquipmentManager {
  constructor(layer, equipment, root) {
    this.layer = layer;
    this.byType = Object.fromEntries(equipment.map((e) => [e.id, e]));
    this.root = root;
    this.items = new Map();
    this.art = new Map();
    this.count = 0;
  }

  async preload(types) {
    await Promise.all([...new Set(types)].map(async (t) => {
      const text = await fetch(this.root + this.byType[t].svg).then((r) => r.text());
      this.art.set(t, new DOMParser().parseFromString(text, 'image/svg+xml').documentElement);
    }));
  }

  create(type, x, y, rot = 0) {
    const uid = `eq${++this.count}`;
    const name = this.byType[type].name;
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'eq');
    Object.assign(g.dataset, { uid, type, state: 'default' });
    g.setAttribute('tabindex', '0');
    g.setAttribute('role', 'button');
    g.setAttribute('aria-label', name);
    const hit = document.createElementNS(NS, 'rect'); // invisible grab area so thin items can be picked up by touch
    hit.setAttribute('class', 'eq-hit'); hit.setAttribute('width', ITEM); hit.setAttribute('height', ITEM + 18); hit.setAttribute('fill', 'transparent'); hit.setAttribute('pointer-events', 'all');
    const body = document.createElementNS(NS, 'g');
    const art = document.importNode(this.art.get(type), true);
    art.querySelector('#equipment')?.removeAttribute('id');
    art.setAttribute('width', ITEM); art.setAttribute('height', ITEM);
    body.append(art);
    const label = document.createElementNS(NS, 'text');
    label.setAttribute('class', 'eq-label');
    label.setAttribute('x', HALF); label.setAttribute('y', ITEM + 14);
    label.setAttribute('text-anchor', 'middle');
    label.textContent = name;
    g.append(hit, body, label);
    this.layer.append(g);
    const inst = { uid, type, name, x, y, rot, slotId: null, el: g, body };
    this.items.set(uid, inst);
    this.update(inst);
    return inst;
  }

  update(inst) {
    inst.el.setAttribute('transform', `translate(${inst.x + (inst.dx || 0) - HALF} ${inst.y + (inst.dy || 0) - HALF})`);
    inst.body.setAttribute('transform', `rotate(${inst.rot + (inst.tilt || 0)} ${HALF} ${HALF})`);
  }

  setState(inst, state) { inst.el.dataset.state = state; }
  setSelected(inst, on) { if (on) inst.el.dataset.selected = 'true'; else delete inst.el.dataset.selected; }
  get(uid) { return this.items.get(uid); }
  remove(inst) { inst.el.remove(); this.items.delete(inst.uid); }
  clear() { [...this.items.values()].forEach((i) => this.remove(i)); }
  all() { return [...this.items.values()]; }
}
