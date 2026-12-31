import { esc } from '../utils/helpers.js';

export const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function defaultVariables(vars) {
  return Object.fromEntries(vars.map((v) => [slug(v.name), v.options ? v.options[0].value : v.default]));
}

const lockAttr = (v) => (v.lock ? ' data-lock' : '');

export function renderControls(host, vars, store) {
  host.innerHTML = vars.map((v) => {
    const id = `ctl-${slug(v.name)}`;
    if (v.options) {
      return `<div class="control"><label for="${id}">${esc(v.name)}</label>
        <select id="${id}" data-key="${slug(v.name)}" data-default="${v.options[0].value}"${lockAttr(v)}>${v.options.map((o) => `<option value="${o.value}">${esc(o.label)}</option>`).join('')}</select></div>`;
    }
    const step = v.max - v.min <= 3 ? 0.005 : v.max - v.min <= 30 ? 0.1 : v.max - v.min <= 300 ? 1 : 10;
    return `<div class="control"><label for="${id}">${esc(v.name)}</label>
      <input id="${id}" type="range" min="${v.min}" max="${v.max}" step="${step}" value="${v.default}" data-key="${slug(v.name)}" data-default="${v.default}"${lockAttr(v)}>
      <output for="${id}" class="num">${v.default} ${esc(v.unit)}</output></div>`;
  }).join('');
  host.addEventListener('input', (e) => {
    const input = e.target.closest('input[type=range], select');
    if (!input) return;
    const v = vars.find((x) => slug(x.name) === input.dataset.key);
    const value = input.tagName === 'SELECT' ? input.value : Number(input.value);
    if (input.tagName !== 'SELECT') input.nextElementSibling.textContent = `${input.value} ${v.unit}`;
    store.set((s) => ({ variables: { ...s.variables, [input.dataset.key]: value } }));
  });
}

export function resetControls(host, vars, store) {
  host.querySelectorAll('input[type=range], select').forEach((i) => {
    i.value = i.dataset.default;
    if (i.tagName !== 'SELECT') {
      const v = vars.find((x) => slug(x.name) === i.dataset.key);
      i.nextElementSibling.textContent = `${i.dataset.default} ${v.unit}`;
    }
  });
  store.set({ variables: defaultVariables(vars) });
}

export function setLocked(host, locked) {
  host.querySelectorAll('[data-lock]').forEach((i) => { i.disabled = locked; });
}
