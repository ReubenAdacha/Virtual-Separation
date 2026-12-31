import { loadJSON, esc } from '../utils/helpers.js';

export async function renderEquipmentLibrary(root) {
  const grid = document.getElementById('equipment-grid');
  const search = document.getElementById('equipment-search');
  const count = document.getElementById('equipment-count');
  if (!grid) return;
  try {
    const [equip, mods] = await Promise.all([loadJSON(`${root}data/equipment.json`), loadJSON(`${root}data/modules.json`)]);
    const names = Object.fromEntries(mods.map((m) => [m.id, m]));
    const card = (e) => `
      <article class="card equip-card" id="${e.id}">
        <img src="${root}${e.svg}" alt="${esc(e.name)} illustration" width="120" height="120">
        <h3>${esc(e.name)}</h3><p>${esc(e.description)}</p>
        <details><summary>Function, use and safety</summary>
          <dl><dt>Function</dt><dd>${esc(e.function)}</dd><dt>How it works</dt><dd>${esc(e.principle)}</dd>
          <dt>Correct use</dt><dd>${esc(e.usage)}</dd><dt>Safety</dt><dd>${esc(e.safety)}</dd></dl></details>
        <p class="tags">${e.modules.map((m) => `<a class="tag" href="${root}${names[m].page}">${esc(names[m].name)}</a>`).join('')}</p>
      </article>`;
    const show = () => {
      const q = (search.value || '').trim().toLowerCase();
      const list = equip.filter((e) => !q || [e.name, e.description, e.function, ...e.modules].join(' ').toLowerCase().includes(q));
      grid.innerHTML = list.map(card).join('') || '<p class="card">No equipment matches that search.</p>';
      count.textContent = `${list.length} of ${equip.length} items`;
      if (location.hash && !q) document.getElementById(location.hash.slice(1))?.querySelector('details')?.setAttribute('open', '');
    };
    search.addEventListener('input', show);
    show();
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  } catch {
    grid.innerHTML = '<p class="card">Equipment could not load. Please check your internet connection and reload the page.</p>';
  }
}
