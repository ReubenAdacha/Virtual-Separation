export const SNAP_RADIUS = 70;

export class ValidationManager {
  constructor(slots, equipmentById, mask = false) {
    this.mask = mask; // challenge mode: no slot names or explanations
    this.slots = slots;
    this.byId = Object.fromEntries(slots.map((s) => [s.id, s]));
    this.equipment = equipmentById;
  }

  typeName(id) { return this.equipment[id]?.name ?? id; }

  /** Decide what happens if an item of `type` is dropped at (x, y). `placed` maps slotId → uid. */
  check(type, x, y, placed) {
    const near = this.slots
      .map((slot) => ({ slot, d: Math.hypot(slot.x - x, slot.y - y) }))
      .filter((c) => c.d <= SNAP_RADIUS)
      .sort((a, b) => a.d - b.d);
    if (!near.length) return { verdict: 'none' };

    let failure = null;
    for (const { slot } of near.filter((c) => c.slot.accepts.includes(type))) {
      if (placed[slot.id]) { failure ||= { verdict: 'occupied', slot, reason: this.mask ? 'That position is already filled.' : `"${slot.label}" is already filled. Remove the existing item first.` }; continue; }
      const missing = slot.requires.filter((id) => !placed[id]);
      if (missing.length) {
        failure ||= { verdict: 'missing-prereq', slot, reason: this.mask ? 'Something this item rests on has to be fitted first.' : `Build from the bottom up: fit ${missing.map((id) => `"${this.byId[id].label}"`).join(' and ')} before "${slot.label}".` };
        continue;
      }
      return { verdict: 'ok', slot };
    }
    if (failure) return failure;
    const slot = near[0].slot;
    return { verdict: 'wrong-type', slot, reason: this.mask ? `A ${this.typeName(type).toLowerCase()} does not belong in this position.` : `A ${this.typeName(type).toLowerCase()} does not belong at "${slot.label}". ${slot.why}` };
  }

  /** Check the whole setup. */
  validateAssembly(placed) {
    const issues = [];
    let filled = 0;
    const required = this.slots.filter((s) => s.required);
    for (const s of required) {
      if (placed[s.id]) filled += 1;
      else if (!this.mask) issues.push(`Missing "${s.label}". ${s.why}`);
    }
    if (this.mask && filled < required.length) issues.push(`${required.length - filled} required position${required.length - filled > 1 ? 's are' : ' is'} still empty.`);
    const unsupported = new Set();
    for (const s of this.slots) {
      if (!placed[s.id]) continue;
      const missing = s.requires.filter((id) => !placed[id]);
      if (missing.length) { unsupported.add(s.id); if (!this.mask) issues.push(`"${s.label}" has nothing to support it: "${missing.map((id) => this.byId[id].label).join('", "')}" is missing.`); }
    }
    return { complete: issues.length === 0, issues, filled, total: required.length, unsupported };
  }
}
