import { initTheme } from './theme.js';
import { renderHeader, renderFooter } from './navigation.js';
import { renderModuleContent } from './components/module-content.js';
import { renderEquipmentLibrary } from './components/equipment-library.js';
import { renderChallenges } from './components/challenges-page.js';
import { renderNotebook } from './components/notebook-page.js';
import { renderProgress } from './components/progress-page.js';
import { renderDashboard } from './components/dashboard-page.js';
import { summarise } from './features/progress.js';
import { initScrollRegions } from './utils/accessibility.js';

initTheme();

const root = document.body.dataset.root || '';
const page = document.body.dataset.page || '';

async function renderModuleGrid() {
  const grid = document.getElementById('module-grid');
  if (!grid) return;
  try {
    const res = await fetch(`${root}data/modules.json`);
    if (!res.ok) throw new Error(res.status);
    const modules = await res.json();
    const sum = summarise();
    grid.innerHTML = modules.map((m) => `
      <a class="card module-card" href="${root}${m.page}">
        <h3><span class="idx" aria-hidden="true">${m.order}</span>${m.name}</h3>
        <p>${m.summary}</p>
        <div class="progress" role="progressbar" aria-label="${m.name} best score" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${sum.per[m.id].best ?? 0}"><span style="width:${sum.per[m.id].best ?? 0}%"></span></div>
        <p class="hint">${sum.per[m.id].count ? `Best score ${sum.per[m.id].best}${sum.per[m.id].passed ? ' · completed' : ''}` : 'Not started'}</p>
      </a>`).join('');
  } catch {
    grid.innerHTML = '<p class="card">Modules could not load. Please check your internet connection and reload the page.</p>';
  }
}

function init() {
  initScrollRegions();
  renderHeader(root, page);
  renderFooter();
  renderModuleGrid();
  const mod = document.body.dataset.module;
  if (mod) renderModuleContent(root, mod);
  if (page === 'equipment') renderEquipmentLibrary(root);
  if (page === 'challenges') renderChallenges(root);
  if (page === 'notebook') renderNotebook(root);
  if (page === 'progress') renderProgress(root);
  if (page === 'dashboard') renderDashboard(root);
}

document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', init) : init();
