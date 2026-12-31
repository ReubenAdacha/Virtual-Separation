const PREFIX = 'rubylabx:';

export const storage = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; } catch { return false; }
  },
  remove(key) {
    try { localStorage.removeItem(PREFIX + key); } catch { /* ignore */ }
  },
};

/** True when the browser lets us save data (it can be off in some private modes). */
export function storageAvailable() {
  try { const k = `${PREFIX}probe`; localStorage.setItem(k, '1'); localStorage.removeItem(k); return true; } catch { return false; }
}
