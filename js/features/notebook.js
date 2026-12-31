import { storage } from './storage.js';

const KEY = 'notebook';
export const FIELDS = [
  ['title', 'Experiment title', 'input'], ['date', 'Date', 'date'], ['aim', 'Aim', 'textarea'], ['materials', 'Materials', 'textarea'],
  ['procedure', 'Procedure', 'textarea'], ['observations', 'Observations', 'textarea'], ['results', 'Results', 'textarea'], ['conclusion', 'Conclusion', 'textarea'],
];
const MAX = 20000;
export const listEntries = () => { const raw = storage.get(KEY, []); return Array.isArray(raw) ? raw.filter((e) => e && typeof e === 'object' && typeof e.id === 'string') : []; };

export function newEntry(partial = {}) {
  const now = new Date().toISOString();
  return { id: `n${Date.now()}${Math.floor(Math.random() * 1000)}`, module: null, attemptId: null, title: '', date: now.slice(0, 10), aim: '', materials: '', procedure: '', observations: '', results: '', conclusion: '', created: now, updated: now, ...partial };
}

export function saveEntry(entry) {
  const list = listEntries(), e = { ...entry, updated: new Date().toISOString() };
  FIELDS.forEach(([k]) => { e[k] = String(e[k] ?? '').slice(0, MAX); });
  const i = list.findIndex((x) => x.id === e.id);
  if (i >= 0) list[i] = e; else list.push(e);
  return storage.set(KEY, list.slice(-500)) ? e : null;
}

export function deleteEntry(id) { storage.set(KEY, listEntries().filter((e) => e.id !== id)); }

export function entryToText(e) {
  return `RUBY LABX LAB NOTEBOOK\n${'='.repeat(40)}\n${FIELDS.map(([k, label]) => `${label.toUpperCase()}\n${e[k] || '(blank)'}\n`).join('\n')}`;
}
