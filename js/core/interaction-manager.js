import { STAGE_W, STAGE_H } from './animation-manager.js';

const DRAG_THRESHOLD = 5;
const MARGIN = 55;

export class InteractionManager {
  constructor({ svg, equip, validator, store, log, isLocked, onChange }) {
    Object.assign(this, { svg, equip, validator, store, log, isLocked, onChange });
    this.drag = null;
    svg.addEventListener('pointerdown', (e) => {
      const g = e.target.closest('.eq');
      if (g) this.#down(e, equip.get(g.dataset.uid));
      else if (!e.target.closest('.slot')) this.select(null);
    });
    svg.addEventListener('click', (e) => {
      const hit = document.elementsFromPoint(e.clientX, e.clientY).map((n) => n.closest?.('.slot')).filter(Boolean);
      if (!hit.length) return;
      const { selectedType, placed } = this.store.get();
      const fits = hit.find((el) => { const sl = this.validator.byId[el.dataset.id]; return sl.accepts.includes(selectedType) && !placed[sl.id]; });
      this.placeSelectedAt((fits ?? hit[0]).dataset.id);
    });
    svg.addEventListener('keydown', (e) => this.#key(e));
    const rove = (to) => this.svg.querySelectorAll('.slot').forEach((sl) => { sl.tabIndex = sl === to ? 0 : -1; });
    this.rove = rove; rove(svg.querySelector('.slot'));
    svg.addEventListener('focusin', (e) => { const sl = e.target.closest?.('.slot'); if (sl) rove(sl); });
  }

  toPoint(e) {
    const pt = this.svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = this.svg.getScreenCTM();
    return m ? pt.matrixTransform(m.inverse()) : { x: 0, y: 0 };
  }

  get placed() { return this.store.get().placed; }
  #setPlaced(placed) { this.store.set({ placed }); this.onChange?.(); }
  #without(uid) { return Object.fromEntries(Object.entries(this.placed).filter(([, v]) => v !== uid)); }
  #lockedMsg() { this.log('warn', 'The apparatus is locked while the experiment is running. Reset to change the setup.'); }

  select(inst) {
    const prev = this.store.get().selectedUid;
    if (prev && this.equip.get(prev)) this.equip.setSelected(this.equip.get(prev), false);
    if (inst) this.equip.setSelected(inst, true);
    this.store.set({ selectedUid: inst?.uid ?? null });
  }

  selectType(type) { this.store.set({ selectedType: type }); }

  // ---------- dragging ----------
  startTrayDrag(type, e) {
    if (this.isLocked()) return;
    const pending = { type, id: e.pointerId, x0: e.clientX, y0: e.clientY };
    const move = (ev) => {
      if (ev.pointerId !== pending.id || Math.hypot(ev.clientX - pending.x0, ev.clientY - pending.y0) < DRAG_THRESHOLD) return;
      cleanup();
      const p = this.toPoint(ev);
      const inst = this.equip.create(type, p.x, p.y);
      this.select(inst);
      this.#beginDrag(inst, ev, null, true);
    };
    const cleanup = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', cleanup); window.removeEventListener('pointercancel', cleanup); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  }

  #down(e, inst) {
    if (!inst || e.button > 0) return;
    this.select(inst);
    if (this.isLocked()) { this.#lockedMsg(); return; }
    this.#beginDrag(inst, e, { x: inst.x, y: inst.y, rot: inst.rot, slotId: inst.slotId }, false);
  }

  #beginDrag(inst, e, origin, moved) {
    const p = this.toPoint(e);
    const d = { inst, origin, moved, id: e.pointerId, dx: p.x - inst.x, dy: p.y - inst.y, sx: e.clientX, sy: e.clientY };
    this.drag = d;
    inst.el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (ev.pointerId !== d.id) return;
      if (!d.moved && Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) < DRAG_THRESHOLD) return;
      d.moved = true;
      inst.el.dataset.dragging = 'true';
      const q = this.toPoint(ev);
      inst.x = Math.min(STAGE_W - MARGIN, Math.max(MARGIN, q.x - d.dx));
      inst.y = Math.min(STAGE_H - MARGIN, Math.max(MARGIN, q.y - d.dy));
      this.equip.update(inst);
      this.#hint(this.validator.check(inst.type, inst.x, inst.y, this.#without(inst.uid)));
    };
    const end = (ev) => {
      if (ev.pointerId !== d.id) return;
      inst.el.removeEventListener('pointermove', move);
      inst.el.removeEventListener('pointerup', end);
      inst.el.removeEventListener('pointercancel', end);
      delete inst.el.dataset.dragging;
      this.#hint(null);
      this.drag = null;
      if (d.moved) this.#resolve(inst, d.origin, ev.type === 'pointercancel');
    };
    inst.el.addEventListener('pointermove', move);
    inst.el.addEventListener('pointerup', end);
    inst.el.addEventListener('pointercancel', end);
  }

  #hint(result) {
    this.svg.querySelectorAll('.slot').forEach((s) => delete s.dataset.hint);
    if (result?.slot) this.svg.querySelector(`.slot[data-id="${result.slot.id}"]`).dataset.hint = result.verdict === 'ok' ? 'ok' : 'bad';
  }

  // ---------- placement ----------
  #resolve(inst, origin, cancelled = false) {
    const placed = this.#without(inst.uid);
    const v = cancelled ? { verdict: 'none' } : this.validator.check(inst.type, inst.x, inst.y, placed);
    if (v.verdict === 'ok') {
      inst.x = v.slot.x; inst.y = v.slot.y; inst.slotId = v.slot.id;
      this.equip.update(inst);
      this.equip.setState(inst, 'ok');
      this.#setPlaced({ ...placed, [v.slot.id]: inst.uid });
      this.log('ok', this.validator.mask ? `${inst.name} fitted.` : `${inst.name} fitted at "${v.slot.label}". ${v.slot.why}`);
    } else if (v.verdict === 'none') {
      inst.slotId = null;
      this.equip.setState(inst, 'default');
      this.#setPlaced(placed);
      if (origin?.slotId) this.log('info', this.validator.mask ? `${inst.name} removed from its position.` : `${inst.name} removed from "${this.validator.byId[origin.slotId].label}".`);
    } else {
      const key = { 'wrong-type': 'wrongType', 'missing-prereq': 'order', occupied: 'occupied' }[v.verdict];
      this.store.set((s) => ({ stats: { ...s.stats, incorrectPlacements: s.stats.incorrectPlacements + 1, [key]: s.stats[key] + 1 } }));
      this.log('error', v.reason);
      this.equip.setState(inst, 'bad');
      setTimeout(() => this.#restore(inst, origin), 650);
    }
  }

  #restore(inst, origin) {
    if (!this.equip.get(inst.uid)) return;
    const placed = this.#without(inst.uid); // current placements, not a stale snapshot
    if (!origin) { this.equip.remove(inst); if (this.store.get().selectedUid === inst.uid) this.select(null); this.#setPlaced(placed); return; }
    Object.assign(inst, { x: origin.x, y: origin.y, rot: origin.rot, slotId: origin.slotId });
    this.equip.update(inst);
    this.equip.setState(inst, origin.slotId ? 'ok' : 'default');
    this.#setPlaced(origin.slotId ? { ...placed, [origin.slotId]: inst.uid } : placed);
  }

  placeSelectedAt(slotId) {
    const { selectedType } = this.store.get();
    if (this.isLocked()) { this.#lockedMsg(); return; }
    if (!selectedType) { this.log('info', 'Select equipment in the tray first, then choose where it goes.'); return; }
    const slot = this.validator.byId[slotId];
    const inst = this.equip.create(selectedType, slot.x, slot.y);
    this.#resolve(inst, null);
    this.select(this.equip.get(inst.uid) ?? null);
  }

  restore(entries) {
    const placed = {};
    for (const it of entries) {
      const slot = it.slotId && this.validator.byId[it.slotId];
      const inst = this.equip.create(it.type, slot ? slot.x : it.x, slot ? slot.y : it.y, it.rot);
      inst.slotId = it.slotId;
      if (it.slotId) { placed[it.slotId] = inst.uid; this.equip.setState(inst, 'ok'); }
    }
    this.#setPlaced(placed);
  }

  // ---------- actions on the selection ----------
  rotate(inst) {
    if (this.isLocked()) return this.#lockedMsg();
    inst.rot = (inst.rot + 90) % 360;
    this.equip.update(inst);
  }

  removeItem(inst) {
    if (this.isLocked()) return this.#lockedMsg();
    this.#setPlaced(this.#without(inst.uid));
    this.equip.remove(inst);
    this.select(null);
    this.log('info', `${inst.name} removed from the bench.`);
  }

  #key(e) {
    const slot = e.target.closest?.('.slot');
    if (slot && ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const list = [...this.svg.querySelectorAll('.slot')], i = list.indexOf(slot);
      const n = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(list.length - 1, i + 1) : Math.max(0, i - 1);
      this.rove(list[n]); list[n].focus(); return;
    }
    if (slot && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.placeSelectedAt(slot.dataset.id); return; }
    const g = e.target.closest?.('.eq');
    if (!g) return;
    const inst = this.equip.get(g.dataset.uid);
    const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.select(inst); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.removeItem(inst); }
    else if (e.key.toLowerCase() === 'r') { e.preventDefault(); this.rotate(inst); }
    else if (step) {
      e.preventDefault();
      if (this.isLocked()) return this.#lockedMsg();
      if (inst.slotId) { this.log('info', 'This item is fitted in place. Press Delete to remove it, then place it again.'); return; }
      inst.x = Math.min(STAGE_W - MARGIN, Math.max(MARGIN, inst.x + step[0]));
      inst.y = Math.min(STAGE_H - MARGIN, Math.max(MARGIN, inst.y + step[1]));
      this.equip.update(inst);
      this.#resolve(inst, { x: inst.x, y: inst.y, rot: inst.rot, slotId: null });
    }
  }
}
