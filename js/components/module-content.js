import { loadJSON, esc } from '../utils/helpers.js';

export async function renderModuleContent(root, id) {
  const host = document.getElementById('module-content');
  if (!host) return;
  try {
    const [exps, equip, mods] = await Promise.all([
      loadJSON(`${root}data/experiments.json`), loadJSON(`${root}data/equipment.json`), loadJSON(`${root}data/modules.json`)]);
    const x = exps[id];
    if (!x) throw new Error('Unknown module');
    const cid = new URLSearchParams(location.search).get('challenge');
    if (cid) {
      const ch = (await loadJSON(`${root}data/challenges.json`)).find((c) => c.id === cid && c.module === id);
      if (ch) {
        document.title = `${ch.title} · Ruby LabX`;
        host.innerHTML = `
          <header class="page-head"><p class="eyebrow">Practical challenge · ${esc(ch.level)}</p><h1>${esc(ch.title)}</h1><p class="lead">${esc(ch.scenario)}</p></header>
          <section class="card prose"><h2>Your goal</h2><p>${esc(ch.goal)}</p><h3>You succeed when</h3><ul>${ch.criteria.map((c) => `<li>${esc(c.label)} ${c.op === '>=' ? 'at least' : 'at most'} <strong class="num">${c.value}</strong></li>`).join('')}</ul>
          <p class="hint">There are no step-by-step instructions: choose your equipment, build the apparatus and set the variables yourself. Positions are unlabelled, the tray holds extra equipment you may not need, and each hint costs 2 points.</p></section>
          <section class="lab" aria-labelledby="lab-h"><h2 id="lab-h">Virtual laboratory</h2><div id="workbench" class="workbench-host"></div></section>
          <nav class="btn-row" aria-label="Challenge navigation"><a class="btn btn-secondary" href="${root}challenges.html">All challenges</a><a class="btn btn-secondary" href="${root}modules/${id}.html">Open the learning page</a></nav>`;
        const { mountWorkbench } = await import('./workbench.js');
        await mountWorkbench(root, id, document.getElementById('workbench'), { challenge: ch });
        return;
      }
    }
    const byId = Object.fromEntries(equip.map((e) => [e.id, e]));
    const idx = mods.findIndex((m) => m.id === id);
    const next = mods[idx + 1];
    document.title = `${x.title} · Ruby LabX`;
    host.innerHTML = `
      <header class="page-head"><h1>${esc(x.title)}</h1><p class="lead">${esc(x.intro)}</p><p><strong>Experiment:</strong> ${esc(x.aim)}</p></header>
      <div class="grid grid-2">
        <section class="card prose"><h2>Learning objectives</h2><ul>${x.objectives.map((o) => `<li>${esc(o)}</li>`).join('')}</ul></section>
        <section class="card prose"><h2>Safety</h2><ul>${x.safety.map((o) => `<li>${esc(o)}</li>`).join('')}</ul></section>
      </div>
      <section class="card prose"><h2>Scientific principles</h2>${x.theory.map((p) => `<p>${esc(p)}</p>`).join('')}</section>
      <section aria-labelledby="eq-h"><h2 id="eq-h">Equipment</h2>
        <div class="grid grid-equip">${x.equipment.map((e) => byId[e] ? `<a class="card equip-mini" href="${root}equipment.html#${e}"><img src="${root}${byId[e].svg}" alt="" width="96" height="96"><strong>${esc(byId[e].name)}</strong></a>` : '').join('')}</div></section>
      <section class="card prose"><h2>Procedure</h2><ol class="steps">${x.procedure.map((p) => `<li>${esc(p)}</li>`).join('')}</ol></section>
      <section class="lab" aria-labelledby="lab-h"><h2 id="lab-h">Virtual laboratory</h2><div id="workbench" class="workbench-host"></div></section>
      <section class="card"><h2>Variables you will control</h2>
        <div class="table-wrap"><table class="table"><thead><tr><th>Variable</th><th>Range</th><th>Default</th></tr></thead><tbody>
        ${x.variables.map((v) => `<tr><td>${esc(v.name)}</td>${v.options ? `<td>${v.options.map((o) => esc(o.label)).join(' / ')}</td><td>${esc(v.options[0].label)}</td>` : `<td class="num">${v.min}–${v.max} ${esc(v.unit)}</td><td class="num">${v.default} ${esc(v.unit)}</td>`}</tr>`).join('')}</tbody></table></div></section>
      <section class="card prose"><h2>How the simulation works</h2><p>${esc(x.model)}</p><h3>Limitations</h3><p>${esc(x.limits)}</p>
        <p>These are simplified models. They do not replace supervised practical work.</p></section>
      <nav class="btn-row" aria-label="Module navigation"><a class="btn btn-secondary" href="${root}modules.html">All modules</a>${next ? `<a class="btn btn-secondary" href="${root}${next.page}">Next: ${esc(next.name)}</a>` : ''}</nav>`;
    const { mountWorkbench } = await import('./workbench.js');
    await mountWorkbench(root, id, document.getElementById('workbench'));
  } catch (err) {
    host.innerHTML = '<p class="card">This module could not load. Please check your internet connection and reload the page.</p>';
  }
}
