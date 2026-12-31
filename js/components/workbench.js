import { loadJSON, esc } from '../utils/helpers.js';
import { createStore } from '../core/state-manager.js';
import { EquipmentManager } from '../core/equipment-manager.js';
import { InteractionManager } from '../core/interaction-manager.js';
import { ValidationManager } from '../core/validation-manager.js';
import { MeasurementManager, formatClock } from '../core/measurement-manager.js';
import { AnimationManager } from '../core/animation-manager.js';
import { SimulationEngine } from '../core/simulation-engine.js';
import { ObservationConsole } from './observation-console.js';
import { MeasurementPanel } from './measurement-panel.js';
import { renderTray, markTray } from './equipment-tray.js';
import { renderControls, resetControls, defaultVariables, setLocked } from './control-panel.js';
import { showFeedback } from './feedback-modal.js';
import { storage } from '../features/storage.js';
import { runAssessment } from '../features/assessment.js';

const NS = 'http://www.w3.org/2000/svg';
const SIMS = {
  filtration: () => import('../simulations/filtration.js'),
  decantation: () => import('../simulations/decantation.js'),
  evaporation: () => import('../simulations/evaporation.js'),
  distillation: () => import('../simulations/distillation.js'),
  crystallization: () => import('../simulations/crystallization.js'),
  extraction: () => import('../simulations/extraction.js'),
  centrifugation: () => import('../simulations/centrifugation.js'),
};
const STATUS = { setup: 'Setting up', ready: 'Ready to run', running: 'Running', paused: 'Paused', complete: 'Complete' };
const STATUS_CLASS = { setup: 'is-warn', ready: 'is-ok', running: 'is-active', paused: 'is-warn', complete: 'is-ok' };

const newStats = () => ({ incorrectPlacements: 0, hints: 0, wrongType: 0, order: 0, occupied: 0, refusals: 0, loose: 0 });

export async function mountWorkbench(root, id, host, opts = {}) {
  const challenge = opts.challenge ?? null;
  const [exps, equip, wb, asmt] = await Promise.all([
    loadJSON(`${root}data/experiments.json`), loadJSON(`${root}data/equipment.json`), loadJSON(`${root}data/workbench.json`), loadJSON(`${root}data/assessments.json`)]);
  const exp = exps[id];
  const slots = wb[id];
  const byType = Object.fromEntries(equip.map((e) => [e.id, e]));
  const needed = [...new Set(slots.flatMap((s) => s.accepts))];
  const types = [...needed, ...asmt[id].distractors.filter((d) => !needed.includes(d))];
  const phase = id === 'filtration' ? 4 : 5;

  host.innerHTML = `
  <div class="bench${challenge ? ' challenge' : ''}">
    <div class="bench-bar">
      <div class="bench-title"><strong>${esc(exp.title)}</strong><span class="status" data-status></span></div>
      <div class="bench-actions">
        <button class="btn btn-primary btn-sm" data-act="run">Run</button>
        <button class="btn btn-secondary btn-sm" data-act="pause">Pause</button>
        <button class="btn btn-secondary btn-sm" data-act="check">Check setup</button>
        <button class="btn btn-secondary btn-sm" data-act="reset">Reset</button>
        <button class="btn btn-secondary btn-sm" data-act="save">Save</button>
        <button class="btn btn-secondary btn-sm" data-act="hint">Hint</button>
        <button class="btn btn-secondary btn-sm" data-act="help">Help</button>
        <a class="btn btn-secondary btn-sm" href="${root}modules.html">Exit</a>
      </div>
    </div>
    <div class="bench-grid">
      <details class="panel tray" open><summary>Equipment</summary>
        <p class="hint">Drag items onto the bench, or select an item and then choose its position (touch and keyboard).</p>
        <div class="tray-list"></div></details>
      <div class="bench-main">
        <div class="stage-scroll" role="region" aria-label="Experiment workspace. On small screens it scrolls sideways.">
        <div class="stage-wrap">
          <svg class="stage" viewBox="0 0 800 500" role="group" aria-label="Experiment workspace" focusable="false">
            <g class="slots"></g><g class="items"></g></svg>
          <canvas class="stage-canvas" aria-hidden="true"></canvas>
        </div></div>
        <div class="selection-bar" aria-live="polite">
          <span class="sel-text">Nothing selected.</span>
          <span class="sel-actions">
            <button class="btn btn-secondary btn-sm" data-sel="rotate" disabled>Rotate</button>
            <button class="btn btn-secondary btn-sm" data-sel="inspect" disabled>Inspect</button>
            <button class="btn btn-secondary btn-sm" data-sel="remove" disabled>Remove</button>
          </span>
        </div>
      </div>
      <div class="bench-side">
        <details class="panel" open><summary>Controls</summary><div class="controls"></div></details>
        <section class="panel"><h3>Measurements</h3><dl class="measures"></dl></section>
      </div>
    </div>
    <section class="panel"><h3>Observation console</h3><div class="console" role="log" aria-live="polite" tabindex="0" aria-label="Observation console"><ol class="console-list" role="list"></ol></div></section>
    <section class="panel"><h3>Results</h3><div data-results><p class="hint">${SIMS[id] ? 'Results appear when you finish the experiment.' : `Results, charts and assessment appear here once the simulation model is added in Phase ${phase}.`}</p></div></section>
  </div>`;

  const $ = (s) => host.querySelector(s);
  const svg = $('.stage');
  const store = createStore({ status: 'setup', placed: {}, selectedType: null, selectedUid: null, variables: defaultVariables(exp.variables), stats: newStats() });
  const validator = new ValidationManager(slots, byType, !!challenge);
  let startedAt = null;
  const notebookSeed = () => {
    const counts = {}; equipMgr.all().forEach((i) => { counts[i.name] = (counts[i.name] || 0) + 1; });
    return { title: challenge ? `${exp.title}: ${challenge.title}` : exp.title, date: new Date().toISOString().slice(0, 10), aim: challenge ? challenge.goal : exp.aim,
      materials: Object.entries(counts).map(([n, c]) => (c > 1 ? `${n} (×${c})` : n)).join('\n'), procedure: (exp.procedure ?? []).map((t, i) => `${i + 1}. ${t}`).join('\n'),
      observations: [...host.querySelectorAll('.console-list li')].map((li) => li.innerText.replace(/\s*\n\s*/g, ' ')).slice(-60).join('\n') };
  };
  const equipMgr = new EquipmentManager($('.items'), equip, root);
  await equipMgr.preload(types);

  // slots
  $('.slots').innerHTML = slots.map((s) => `
    <g class="slot" data-id="${s.id}" tabindex="-1" role="button" aria-label="${challenge ? 'Position' : esc(s.label)}, empty">
      <rect x="${s.x - 55}" y="${s.y - 55}" width="110" height="110" rx="12"/>
      <text x="${s.x}" y="${s.y - 61}" text-anchor="middle">${esc(s.label)}${s.required ? '' : ' (optional)'}</text></g>`).join('');

  let lastTick = 0;
  const engine = new SimulationEngine({ store, animation: null, onTick: () => { const n = performance.now(); if (n - lastTick > 100 || store.get().status !== 'running') { lastTick = n; panel.update(); } } });
  const con = new ObservationConsole($('.console-list'), () => engine.time);
  const log = (t, m) => con.log(t, m);

  const measures = new MeasurementManager();
  measures.register({ id: 'time', label: 'Time', get: () => formatClock(engine.time) });
  measures.register({ id: 'status', label: 'Status', get: () => STATUS[derivedStatus()] });
  measures.register({ id: 'setup', label: 'Required apparatus', get: () => { const a = validator.validateAssembly(store.get().placed); return `${a.filled} / ${a.total}`; } });
  measures.register({ id: 'errors', label: 'Fitting errors', get: () => store.get().stats.incorrectPlacements });
  engine.animation = new AnimationManager($('.stage-canvas'), $('.stage-wrap'));
  const scroller = $('.stage-scroll'); // only a tab stop when it really scrolls sideways
  new ResizeObserver(() => { if (scroller.scrollWidth > scroller.clientWidth + 1) scroller.tabIndex = 0; else scroller.removeAttribute('tabindex'); }).observe(scroller);
  let sim = null;
  if (SIMS[id]) {
    sim = (await SIMS[id]()).createSimulation({ root, store, equip: equipMgr, validator, log, engine, animation: engine.animation, exp, sideHost: $('.bench-side'), resultsHost: $('[data-results]'),
      assess: (payload) => runAssessment({ root, id, host: $('[data-results]'), payload, stats: store.get().stats, wallSec: startedAt ? (performance.now() - startedAt) / 1000 : 0, labSec: sim.getState?.().lab ?? 0, challenge, seed: notebookSeed }) });
    engine.attach(sim);
    host.__sim = sim;
    measures.unregister('time');
    sim.measurements.forEach((d) => measures.register(d));
  }
  const panel = new MeasurementPanel($('.measures'), measures);

  const locked = () => store.get().status !== 'setup';
  const inter = new InteractionManager({ svg, equip: equipMgr, validator, store, log, isLocked: locked, onChange: () => refresh() });

  renderTray($('.tray-list'), types, byType, root, { onSelect: (t) => inter.selectType(store.get().selectedType === t ? null : t), onDragStart: (t, e) => inter.startTrayDrag(t, e) });
  renderControls($('.controls'), exp.variables, store);
  if (challenge) {
    const keys = Object.keys(challenge.presets);
    store.set((st) => ({ variables: { ...st.variables, ...challenge.presets } }));
    keys.forEach((k) => { const el = $(`#ctl-${k}`); if (el) { el.value = challenge.presets[k]; el.dispatchEvent(new Event('input', { bubbles: true })); } });
  }

  function derivedStatus() {
    const { status, placed } = store.get();
    return status === 'setup' && validator.validateAssembly(placed).complete ? 'ready' : status;
  }

  function refresh() {
    const s = store.get();
    const ds = derivedStatus();
    const pill = $('[data-status]');
    pill.textContent = STATUS[ds];
    pill.className = `status ${STATUS_CLASS[ds]}`;
    $('[data-act=run]').disabled = s.status !== 'setup';
    const pause = $('[data-act=pause]');
    pause.disabled = !(s.status === 'running' || s.status === 'paused');
    pause.textContent = s.status === 'paused' ? 'Resume' : 'Pause';
    $('[data-act=reset]').disabled = false;
    host.querySelectorAll('.slot').forEach((el) => {
      const uid = s.placed[el.dataset.id];
      const label = challenge ? 'Position' : slots.find((x) => x.id === el.dataset.id).label;
      el.dataset.filled = uid ? 'true' : 'false';
      el.setAttribute('aria-label', `${label}, ${uid ? 'filled' : 'empty'}`);
    });
    markTray($('.tray-list'), s.selectedType);
    setLocked($('.controls'), s.status !== 'setup');
    if (challenge) challenge.lock.forEach((k) => { const el = $(`#ctl-${k}`); if (el) el.disabled = true; });
    if (s.status !== 'running') engine.animation.render(0);
    const inst = s.selectedUid && equipMgr.get(s.selectedUid);
    $('.sel-text').textContent = inst ? `Selected: ${inst.name}` : s.selectedType ? `Placing: ${byType[s.selectedType].name}. Choose a slot, or drag it onto the bench.` : 'Nothing selected.';
    host.querySelectorAll('[data-sel]').forEach((b) => { b.disabled = !inst; });
    panel.update();
  }
  store.subscribe(refresh);

  // toolbar
  const run = () => {
    const a = validator.validateAssembly(store.get().placed);
    const pre = sim?.preflight?.() ?? [];
    if (a.complete && pre.length) { store.set((st) => ({ stats: { ...st.stats, refusals: st.stats.refusals + 1 } })); showFeedback({ title: 'Before you start', tone: 'warn', intro: 'Prepare the experiment first:', items: pre }); log('warn', pre[0]); return; }
    if (!a.complete) {
      store.set((st) => ({ stats: { ...st.stats, refusals: st.stats.refusals + 1 } }));
      showFeedback({ title: 'The setup is not ready', tone: 'warn', intro: 'Fix these before starting the experiment:', items: a.issues });
      log('warn', `Cannot start: ${a.issues.length} problem${a.issues.length > 1 ? 's' : ''} with the setup.`);
      return;
    }
    store.set((st) => ({ stats: { ...st.stats, loose: equipMgr.all().filter((i) => !i.slotId).length } }));
    startedAt = performance.now();
    log('ok', 'Apparatus verified. Starting the experiment.');
    if (!sim) log('info', `The ${exp.title.toLowerCase()} process model arrives in Phase ${phase}; for now only the timer runs.`);
    engine.start();
  };
  const actions = {
    run,
    pause: () => (store.get().status === 'paused' ? (engine.resume(), log('info', 'Resumed.')) : (engine.pause(), log('info', 'Paused.'))),
    check: () => {
      const a = validator.validateAssembly(store.get().placed);
      showFeedback(a.complete
        ? { title: 'Setup looks correct', tone: 'ok', intro: 'All required apparatus is fitted in a valid order. You can run the experiment.' }
        : { title: 'Setup incomplete', tone: 'warn', intro: `${a.filled} of ${a.total} required items are fitted.`, items: a.issues });
    },
    reset: () => {
      engine.reset(); equipMgr.clear(); inter.select(null);
      store.set({ placed: {}, selectedType: null, selectedUid: null, stats: newStats() });
      startedAt = null;
      resetControls($('.controls'), exp.variables, store);
      con.clear(); log('info', 'Bench reset. Your saved layout is unchanged.');
    },
    save: () => {
      const items = equipMgr.all().map(({ type, x, y, rot, slotId }) => ({ type, x, y, rot, slotId }));
      log(storage.set(`bench:${id}`, { items, variables: store.get().variables }) ? 'ok' : 'error',
        storage.get(`bench:${id}`) ? 'Layout saved on this device.' : 'Could not save: browser storage is unavailable.');
    },
    hint: () => {
      store.set((st) => ({ stats: { ...st.stats, hints: st.stats.hints + 1 } }));
      const a = validator.validateAssembly(store.get().placed);
      let text = !a.complete && store.get().status === 'setup' ? (challenge ? `${a.issues[0]} Check what each piece of equipment does.` : `${a.issues[0]}`) : sim?.hint?.() ?? 'Follow the observation console: it explains what is happening.';
      showFeedback({ title: 'Hint', tone: 'info', intro: text, items: [`Hints used: ${store.get().stats.hints} (each costs ${challenge ? 2 : 1} point${challenge ? 's' : ''} in the procedure score).`] });
      log('info', `Hint: ${text}`);
    },
    help: () => showFeedback({ title: 'How to use the workbench', tone: 'info', items: [
      'Drag equipment from the tray to a dashed slot. Items snap in when the position is valid.',
      'Touch or keyboard: tap or press Enter on a tray item, then tap or press Enter on a slot.',
      'Selected item: R rotates, Delete removes, arrow keys move items that are not fitted.',
      'Build from the bottom up. The console explains why a fitting is rejected.',
      'Check setup tells you what is missing. Run locks the apparatus until you reset.',
      'Simulations are simplified models and do not replace supervised practical work.'] }),
  };
  host.querySelector('.bench-actions').addEventListener('click', (e) => actions[e.target.closest('[data-act]')?.dataset.act]?.());
  host.querySelector('.selection-bar').addEventListener('click', (e) => {
    const inst = equipMgr.get(store.get().selectedUid);
    const act = e.target.closest('[data-sel]')?.dataset.sel;
    if (!inst || !act) return;
    if (act === 'rotate') inter.rotate(inst);
    if (act === 'remove') inter.removeItem(inst);
    if (act === 'inspect') { const d = byType[inst.type]; showFeedback({ title: d.name, tone: 'info', intro: d.description, items: [`Function: ${d.function}`, `How it works: ${d.principle}`, `Correct use: ${d.usage}`, `Safety: ${d.safety}`] }); }
  });

  // restore saved bench
  const saved = challenge ? null : storage.get(`bench:${id}`);
  if (saved?.items?.length) { inter.restore(saved.items); log('info', 'Restored your saved layout.'); }
  else log('info', challenge ? `Challenge: ${challenge.title}. Work out the setup yourself; hints cost extra.` : `Welcome. Aim: ${exp.aim} Build the apparatus, then press Run.`);
  if (matchMedia('(max-width: 60rem)').matches) host.querySelectorAll('.bench-side > details').forEach((d) => d.removeAttribute('open'));
  refresh();
}
