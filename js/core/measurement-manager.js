export class MeasurementManager {
  constructor() { this.defs = new Map(); }
  register(def) { this.defs.set(def.id, def); }
  unregister(id) { this.defs.delete(id); }
  snapshot() {
    return [...this.defs.values()].map((d) => ({ id: d.id, label: d.label, unit: d.unit ?? '', value: d.get() }));
  }
}

export function formatClock(seconds) {
  const s = Math.floor(seconds);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
