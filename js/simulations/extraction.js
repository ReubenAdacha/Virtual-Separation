import { formatClock } from '../core/measurement-manager.js';
import { extractionRecovery } from '../utils/calculations.js';
import { renderResults } from '../core/results-manager.js';
import { BEAKER, BEAKER_CAP, SPECKS, toStage, poly, levelFill, trace, bbox } from '../utils/drawing.js';

const SOLV = { // density g/mL, K = [caffeine]organic / [caffeine]water (illustrative), vapour pressure kPa, settling time constant s, emulsion tendency
  dcm: { name: 'Dichloromethane', rho: 1.33, K: 4.6, pv: 47, tau: 10, emu: 1.0, miscible: false },
  etoac: { name: 'Ethyl acetate', rho: 0.902, K: 1.6, pv: 9.7, tau: 8, emu: 0.6, miscible: false },
  ether: { name: 'Diethyl ether', rho: 0.713, K: 0.7, pv: 59, tau: 6, emu: 0.5, miscible: false },
  hexane: { name: 'Hexane', rho: 0.655, K: 0.02, pv: 16, tau: 5, emu: 0.2, miscible: false },
  ethanol: { name: 'Ethanol', rho: 0.789, K: 0, pv: 6, tau: 1, emu: 0, miscible: true },
};
const FUNNEL = [[80, 28], [98, 31], [110, 45], [113, 62], [108, 82], [102, 100], [88, 125], [88, 138], [72, 138], [72, 125], [58, 100], [52, 82], [47, 62], [50, 45], [62, 31]];
const CYL = [[60, 20], [100, 20], [100, 135], [60, 135]];
const CAP = 250, DRAIN = 4, P_POP = 40;
const AQ = [25, 118, 210], ORG = [236, 206, 90];
const colour = (rgb, a = 0.55) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
const blend = (aqV, orgV) => { const t = orgV / Math.max(aqV + orgV, 1e-9); return colour(AQ.map((c, i) => Math.round(c + (ORG[i] - c) * t))); };

export function createSimulation(ctx) {
  const { root, store, equip, log, engine, animation, sideHost, resultsHost } = ctx;
  const V = () => store.get().variables;
  let lastUi = 0; // update the side panel about 8 times a second, not every frame
  const uiTick = () => { const n = performance.now(); if (n - lastUi > 120) { lastUi = n; updateUI(); } };
  const inst = (slot) => equip.get(store.get().placed[slot]);
  let m = null, key = '', loaded = false;
  const sol = () => SOLV[V().solvent];
  const once = (k, type, msg) => { if (m && !m.flags[k]) { m.flags[k] = true; log(type, msg); } };
  const ph = () => ({ v: 0, c: 0 });

  function build() {
    return { started: false, finished: false, lab: 0, aq: { v: 0, c: 0 }, org: { v: 0, c: 0 }, total: 1.0, stopper: false, P: 0, S: 1, emu: 0, shakeT: 0, shakeAll: 0,
      shaking: false, draining: false, vents: 0, pops: 0, cycles: 0, solvTotal: 0, portions: [], spilled: 0, errors: { early: 0, late: 0 }, hadOrg: false,
      recv: { lower: { aq: ph(), org: ph() }, upper: { aq: ph(), org: ph() } }, spillC: 0, flags: {}, series: [], outcome: null, q: 0, drainPhase: 'aq' };
  }
  const lowerIsOrg = () => sol().rho > 1;
  const phases = () => (lowerIsOrg() ? { lower: m.org, upper: m.aq, lowerName: 'org', upperName: 'aq' } : { lower: m.aq, upper: m.org, lowerName: 'aq', upperName: 'org' });
  const orgC = () => m.org.c + m.recv.lower.org.c + m.recv.upper.org.c;
  const aqC = () => m.aq.c + m.recv.lower.aq.c + m.recv.upper.aq.c;
  const funnelVol = () => m.aq.v + m.org.v;
  const fracFor = (K, vo, va) => (K * vo) / (K * vo + va);

  // ---------- panel ----------
  const panel = document.createElement('section');
  panel.className = 'panel pour-panel';
  panel.innerHTML = `<h3>Separatory funnel</h3><p class="hint" data-hint></p>
    <button type="button" class="btn btn-primary" data-load>Add the aqueous solution</button>
    <button type="button" class="btn btn-secondary btn-sm" data-solvent>Add solvent</button>
    <button type="button" class="btn btn-secondary btn-sm" data-stopper aria-pressed="false">Fit the stopper</button>
    <button type="button" class="btn btn-primary pour-btn" data-shake aria-pressed="false">Hold to shake</button>
    <button type="button" class="btn btn-secondary btn-sm" data-vent>Vent the funnel</button>
    <button type="button" class="btn btn-primary pour-btn" data-drain aria-pressed="false">Hold to open the stopcock</button>
    <button type="button" class="btn btn-secondary btn-sm" data-top>Pour the rest out of the top</button>
    <button type="button" class="btn btn-secondary btn-sm" data-return>Pour the water layer back in</button>
    <p class="gauge-text" data-state></p>
    <button type="button" class="btn btn-secondary btn-sm" data-finish>Finish and see results</button>`;
  sideHost.prepend(panel);
  const q = (s) => panel.querySelector(s);
  const holdBtn = (sel, setter, check) => {
    const b = q(sel); let hold = false;
    b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); hold = true; b.setPointerCapture(e.pointerId); setter(true); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => b.addEventListener(t, () => { if (hold) { hold = false; setter(false); } }));
    b.addEventListener('click', (e) => { if (e.detail === 0) setter(!check()); });
  };
  const active = () => store.get().status === 'running' && m?.started && !m.finished;
  function setShake(on) {
    if (on) { if (!active()) return; if (!m.stopper) { log('warn', 'Fit the stopper before shaking, or the contents will spill out.'); return; } if (m.org.v <= 0) { log('info', 'There is no solvent in the funnel yet.'); return; } if (sol().miscible) once('misc', 'warn', `${sol().name} mixes completely with water, so shaking does nothing: there are no layers to separate.`); }
    m.shaking = on; q('[data-shake]').setAttribute('aria-pressed', String(on));
    if (on) { m.S = 0; m.flags.settled = false; }
  }
  function setDrain(on) {
    if (on) {
      if (!active() || funnelVol() <= 0) return;
      if (m.stopper) { log('warn', 'Remove the stopper first: with it on, a vacuum forms and the liquid will not run out.'); return; }
      if (m.shaking) return;
    }
    m.draining = on; q('[data-drain]').setAttribute('aria-pressed', String(on));
  }
  holdBtn('[data-shake]', setShake, () => m.shaking);
  holdBtn('[data-drain]', setDrain, () => m.draining);
  q('[data-load]').addEventListener('click', () => {
    if (store.get().status !== 'setup' || loaded) return;
    if (!inst('funnel') || !inst('cylinder')) { log('warn', 'Fit the separatory funnel and the measuring cylinder first.'); return; }
    loaded = true; m.aq = { v: 100, c: 1.0 }; log('ok', '100 mL of water containing 1.00 g of dissolved caffeine was poured into the funnel (stopcock closed).'); updateUI();
  });
  q('[data-solvent]').addEventListener('click', () => {
    if (!active()) return;
    if (m.stopper) { log('warn', 'Take the stopper out before adding solvent.'); return; }
    if (m.org.v > 0 && m.org.v + m.aq.v > 0) { /* adding to a funnel that already has solvent is allowed */ }
    if (funnelVol() > 230) { log('warn', 'The funnel is more than three quarters full. Do not add more.'); return; }
    const v = V()['solvent-volume-per-extraction'], s = sol();
    m.org.v += v; m.solvTotal += v; m.portions.push(v); m.hadOrg = true; m.S = s.miscible ? 0 : 1;
    log('ok', `${v} mL of ${s.name.toLowerCase()} added. ${s.miscible ? 'It mixes with the water: only one layer.' : `It forms the ${lowerIsOrg() ? 'lower' : 'upper'} layer (density ${s.rho} g/mL, water 1.00 g/mL).`}`);
    updateUI();
  });
  q('[data-stopper]').addEventListener('click', () => { if (!active()) return; m.stopper = !m.stopper; q('[data-stopper]').setAttribute('aria-pressed', String(m.stopper)); q('[data-stopper]').textContent = m.stopper ? 'Take the stopper out' : 'Fit the stopper'; log('info', m.stopper ? 'Stopper fitted.' : 'Stopper removed.'); updateUI(); });
  q('[data-vent]').addEventListener('click', () => {
    if (!active()) return;
    if (!m.stopper) { log('info', 'The stopper is out, so there is no pressure to release.'); return; }
    m.vents++; log(m.P > 3 ? 'ok' : 'info', m.P > 3 ? `Vented: ${m.P.toFixed(0)} kPa of pressure released with a hiss. Hold the funnel upside down with the stopcock pointing away from people.` : 'Vented (little pressure had built up).'); m.P = 0; updateUI();
  });
  function movePhase(from, to, take) { const f = from.v > 0 ? take / from.v : 0, c = from.c * f; from.v -= take; from.c -= c; to.v += take; to.c += c; }
  q('[data-top]').addEventListener('click', () => {
    if (!active() || funnelVol() <= 0) return;
    if (m.stopper) { log('warn', 'Remove the stopper first.'); return; }
    ['aq', 'org'].forEach((k) => { if (m[k].v > 0) movePhase(m[k], m.recv.upper[k], m[k].v); });
    log('info', 'The remaining liquid was poured out through the top of the funnel into the right-hand beaker (pouring the upper layer out of the top avoids contaminating it with traces of the lower layer).'); cycleCheck(); updateUI();
  });
  q('[data-return]').addEventListener('click', () => {
    if (!active() || funnelVol() > 0.1) { if (active()) log('info', 'Empty the funnel first.'); return; }
    for (const r of ['lower', 'upper']) { if (m.recv[r].aq.v > 0.1) { movePhase(m.recv[r].aq, m.aq, m.recv[r].aq.v); log('info', 'The water layer was poured back into the funnel for another extraction.'); updateUI(); return; } }
    log('info', 'No water layer is waiting in a beaker.');
  });
  q('[data-finish]').addEventListener('click', () => finish());

  function cycleCheck() {
    if (m.hadOrg && m.org.v < 0.1 && !m.flags.cycleDone) {
      m.flags.cycleDone = true; m.cycles++; m.series.push({ x: m.cycles, y: aqC() });
      log('ok', `Extraction ${m.cycles} complete: ${aqC().toFixed(3)} g of caffeine is still in the water.`);
      m.hadOrg = false; setTimeout(() => { if (m) m.flags.cycleDone = false; }, 0);
    }
  }

  function updateUI() {
    if (!m) return;
    const s = store.get().status, run = active();
    q('[data-load]').disabled = s !== 'setup' || loaded;
    q('[data-solvent]').disabled = !run; q('[data-stopper]').disabled = !run; q('[data-vent]').disabled = !run;
    q('[data-shake]').disabled = !run; q('[data-drain]').disabled = !run; q('[data-top]').disabled = !run; q('[data-return]').disabled = !run;
    q('[data-finish]').disabled = !(m.started && !m.finished && (s === 'running' || s === 'paused'));
    q('[data-state]').textContent = !m.started ? (loaded ? 'The aqueous solution is in the funnel.' : 'The aqueous solution is in the cylinder.')
      : m.finished ? 'Finished.' : `Pressure ${m.P.toFixed(0)} kPa · layers ${(m.S * 100).toFixed(0)}% separated${m.emu > 0.1 ? ` · emulsion ${(m.emu * 100).toFixed(0)}%` : ''}`;
    q('[data-hint]').textContent = m.finished ? 'Reset to run again.' : s === 'setup' ? 'Pick a solvent, add the solution to the funnel, then press Run.'
      : 'Add solvent, fit the stopper, shake, vent often, wait for clear layers, remove the stopper and drain the lower layer. Stop at the interface.';
  }

  // ---------- model ----------
  function step(h) {
    const s = sol(), I = V()['shaking-intensity'];
    m.lab += h; m.q = 0;
    if (m.shaking && m.stopper && m.org.v > 0 && !s.miscible) {
      const total = m.aq.c + m.org.c, target = total * fracFor(s.K, m.org.v, m.aq.v), d = (target - m.org.c) * (1 - Math.exp(-0.02 * I * h));
      m.org.c += d; m.aq.c -= d; m.shakeT += h; m.shakeAll += h;
      m.P += s.pv * 0.008 * I * h;
      m.emu = Math.min(1, Math.max(0, (m.shakeT * I * I / 25 - 40) / 60) * s.emu);
      m.S = 0;
      if (m.P > 20) once('high', 'warn', 'Pressure is building. Stop shaking and vent the funnel.');
      if (m.P > P_POP) {
        m.P = 0; m.stopper = false; m.pops++; m.shaking = false; q('[data-shake]').setAttribute('aria-pressed', 'false'); q('[data-stopper]').textContent = 'Fit the stopper';
        const lost = m.org.v * 0.2; m.spilled += lost; m.spillC += m.org.c * 0.2; m.org.c -= m.org.c * 0.2; m.org.v -= lost;
        log('error', `The stopper blew out! The pressure was never vented, and ${lost.toFixed(1)} mL of the solvent layer sprayed out. Always vent after shaking.`); m.flags.high = false;
      }
    } else if (!m.shaking && m.org.v > 0 && !s.miscible && m.S < 1) {
      const tau = s.tau * (1 + 6 * m.emu);
      m.S = 1 - (1 - m.S) * Math.exp(-h / tau);
      if (m.S > 0.95 && !m.flags.settled) { m.flags.settled = true; log('ok', 'The layers have separated cleanly.'); }
      if (m.S >= 0.999) { m.S = 1; m.shakeT = 0; m.emu = Math.max(0, m.emu - 0.0); }
    }
    if (!s.miscible && m.emu > 0.3 && m.S < 0.5) once('emu', 'warn', 'An emulsion has formed: tiny droplets of one liquid are suspended in the other. Swirl gently and wait, and shake less vigorously next time.');
    // draining
    if (m.draining && m.stopper === false && funnelVol() > 0) {
      const { lower, upper } = phases(), dv = Math.min(DRAIN * h, funnelVol());
      const upVol = upper.v, lowVol = lower.v, fUp = upVol / Math.max(upVol + lowVol, 1e-9);
      let shareUp = (1 - m.S) * fUp, fromUp = dv * shareUp, fromLow = dv - fromUp;
      if (fromLow > lowVol) { fromUp += fromLow - lowVol; fromLow = lowVol; }
      const ln = phases().lowerName, un = phases().upperName;
      if (fromLow > 0) movePhase(lower, m.recv.lower[ln], fromLow);
      if (fromUp > 0) { movePhase(upper, m.recv.lower[un], Math.min(fromUp, upper.v)); }
      m.q = dv / h;
      if (lowVol <= 1e-6 && fromUp > 0 && m.S >= 0.99) { once('late', 'error', 'The stopcock stayed open past the interface: the upper layer is now running into the beaker with the lower layer. Close it as the interface reaches the stopcock.'); m.errors.late++; }
      if (m.S < 0.9 && dv > 0) once('early', 'warn', 'You are draining before the layers have separated, so the two liquids are coming out mixed.');
      if (lower.v <= 1e-6 && upper.v <= 1e-6) { m.draining = false; q('[data-drain]').setAttribute('aria-pressed', 'false'); }
      cycleCheck();
    }
  }
  function update(dt) {
    if (!m?.started || m.finished) return;
    let left = dt * V()['simulation-speed'];
    while (left > 1e-9) { const h = Math.min(left, 0.25); left -= h; step(h); }
    uiTick();
  }
  function start() { m = Object.assign(m ?? build(), { started: true }); log('ok', `Experiment started. ${sol().name} will be used (K for caffeine ≈ ${sol().K || '–'}).`); updateUI(); }

  const theory = (K, Vs, n, Va = 100) => extractionRecovery(K, Vs, n, Va) * 100;
  async function finish() {
    if (!m?.started || m.finished) return;
    m.finished = true; m.shaking = false; m.draining = false; engine.complete();
    const s = sol(), oc = orgC(), ac = aqC(), eff = (oc / m.total) * 100, n = Math.max(m.cycles, m.portions.length ? 1 : 0);
    const totalS = m.solvTotal, perc = m.portions.length ? totalS / m.portions.length : 0;
    const crossAq = m.recv.lower.org.c, d = [];
    if (s.miscible) d.push('Ethanol is miscible with water, so no layers formed and nothing was extracted. Extraction needs a solvent that is immiscible with water and dissolves the solute better than water does.');
    else if (s.K < 0.1) d.push(`Hexane holds very little caffeine (K ≈ ${s.K}): the solute prefers the water, so almost none was extracted. K is the ratio of the concentrations in the two layers.`);
    else d.push(`With K ≈ ${s.K}, each extraction moves the fraction K·Vs/(K·Vs + Vw) of the caffeine into the ${s.name.toLowerCase()} (here ${(fracFor(s.K, perc || 30, 100) * 100).toFixed(0)}% per ${perc.toFixed(0)} mL portion).`);
    if (!s.miscible && totalS > 0) d.push(`Theory for ${totalS} mL in a single extraction: ${theory(s.K, totalS, 1).toFixed(0)}% recovered. Split into ${Math.max(1, m.portions.length)} equal portions: ${theory(s.K, totalS, Math.max(1, m.portions.length)).toFixed(0)}%. Several small extractions beat one large one with the same total volume.`);
    if (m.pops) d.push(`The stopper blew out ${m.pops} time${m.pops > 1 ? 's' : ''} because the pressure was not vented. Volatile solvents build up vapour pressure when shaken.`);
    if (m.flags.emu) d.push('You made an emulsion by shaking too hard or too long. Gentle inversions mix the layers enough, and an emulsion needs extra settling time (or salt) to break.');
    if (m.errors.late) d.push('You let the stopcock run past the interface, so some of the upper layer ended up with the lower layer. Close the stopcock as the interface reaches it.');
    if (m.flags.early) d.push('You drained before the layers had separated, so each beaker holds a mixture of both liquids.');
    if (!s.miscible && s.K >= 0.1 && m.portions.length && eff < 0.9 * theory(s.K, totalS, m.portions.length) && !m.pops && !m.errors.late && !m.flags.early) d.push(`Your recovery (${eff.toFixed(0)}%) is below the equilibrium value (${theory(s.K, totalS, m.portions.length).toFixed(0)}%). The caffeine had not finished redistributing between the layers: shake a little longer, but gently, and vent.`);
    if (m.vents === 0 && m.shakeAll > 0 && !m.pops) d.push('You never vented the funnel, which is risky with volatile solvents.');
    if (d.length < 3 && !s.miscible && s.K >= 0.5 && !m.pops && !m.errors.late && !m.flags.early) d.push('Good technique: the layers separated before draining, the funnel was vented, and the interface was handled cleanly.');
    m.outcome = { eff };
    log('ok', 'Extraction finished. Results are below.');
    const series = []; for (let k = 1; k <= 5; k++) series.push({ x: k, y: theory(s.K, Math.max(totalS, 30), k) });
    const F = [];
    if (s.miscible) F.push({ cat: 'variables', pts: 10, text: 'Ethanol mixes with water, so it cannot be used as an extraction solvent.' });
    else if (s.K < 0.1) F.push({ cat: 'variables', pts: 8, text: 'Hexane holds almost no caffeine, so the extraction could not work.' });
    if (m.pops) F.push({ cat: 'safety', pts: Math.min(12, 6 * m.pops), text: `The stopper blew out ${m.pops} time${m.pops > 1 ? 's' : ''} because the funnel was not vented.` });
    if (m.vents === 0 && m.shakeAll > 0 && !m.pops) F.push({ cat: 'safety', pts: 3, text: 'You never vented the funnel.' });
    if (m.errors.late) F.push({ cat: 'procedure', pts: 5, text: 'You left the stopcock open past the interface.' });
    if (m.flags.early) F.push({ cat: 'procedure', pts: 5, text: 'You drained before the layers had separated.' });
    if (m.flags.emu) F.push({ cat: 'procedure', pts: 4, text: 'You shook so hard that an emulsion formed.' });
    const best = !s.miscible && m.portions.length ? theory(s.K, totalS, m.portions.length) : 0;
    const assessment = { faults: F, outcome: s.miscible || best <= 0 ? 0 : Math.min(1, eff / best), metrics: { extractedPct: eff, solventMl: totalS, pops: m.pops, emulsion: m.flags.emu ? 1 : 0 }, summary: `${eff.toFixed(0)}% of the caffeine extracted (equilibrium theory for your portions: ${best.toFixed(0)}%)` };
    await renderResults(resultsHost, root, {
      rows: [
        { label: 'Solvent', value: s.name, note: `density ${s.rho} g/mL; K ≈ ${s.K || '–'}; ${lowerIsOrg() ? 'lower' : 'upper'} layer` },
        { label: 'Solvent used', value: `${totalS} mL`, note: `${m.portions.length} portion${m.portions.length === 1 ? '' : 's'}: ${m.portions.join(' + ') || '–'} mL` },
        { label: 'Caffeine in the organic layers', value: `${oc.toFixed(3)} g`, note: `${eff.toFixed(1)}% of the 1.00 g` },
        { label: 'Caffeine left in the water', value: `${ac.toFixed(3)} g`, note: `${((ac / m.total) * 100).toFixed(1)}%` },
        { label: 'Theory (same portions)', value: `${m.portions.length ? theory(s.K, totalS, m.portions.length).toFixed(1) : '0.0'} %`, note: 'if every extraction reached equilibrium' },
        { label: 'Theory (one extraction)', value: `${theory(s.K, Math.max(totalS, 0), 1).toFixed(1)} %`, note: `with all ${totalS} mL at once` },
        { label: 'Solvent lost', value: `${m.spilled.toFixed(1)} mL`, note: m.pops ? `${m.pops} stopper blow-out${m.pops > 1 ? 's' : ''}` : '' },
        { label: 'Times vented', value: `${m.vents}`, note: `total shaking ${formatClock(m.shakeAll)}` },
        { label: 'Caffeine lost in spills', value: `${m.spillC.toFixed(3)} g` },
        { label: 'Caffeine unaccounted for', value: `${Math.abs(m.total - oc - ac - m.spillC).toFixed(3)} g`, note: 'mass-balance check; should be 0' },
      ],
      diagnosis: d,
      charts: [
        { title: 'Caffeine left in the water against extraction number', xLabel: 'Extraction number', yLabel: 'Caffeine in water (g)', color: '#D4145A', data: [{ x: 0, y: m.total }, ...m.series] },
        { title: 'Theoretical recovery against number of extractions (same total solvent)', xLabel: 'Number of equal portions', yLabel: 'Recovered (%)', color: '#1976D2', data: series },
      ],
    });
    await ctx.assess?.(assessment);
    updateUI();
  }

  // ---------- drawing ----------
  function fillBeaker(c, b, ph0, now) {
    if (!b) return;
    const tot = ph0.aq.v + ph0.org.v; if (tot < 0.2) return;
    const f = levelFill(poly(b, BEAKER), tot / BEAKER_CAP);
    if (f) { trace(c, f.poly); c.fillStyle = blend(ph0.aq.v, ph0.org.v); c.fill(); const minor = Math.min(ph0.aq.v, ph0.org.v) / tot; if (minor > 0.02) { c.fillStyle = `rgba(255,255,255,${Math.min(0.45, minor * 1.2)})`; c.fill(); } }
  }
  function draw(c, W, H) {
    const fun = inst('funnel'), stop = inst('stopper'), cyl = inst('cylinder');
    if (!m) { m = build(); key = JSON.stringify(V(), ['solvent']); }
    const now = animation.reducedMotion ? 0 : performance.now() / 1000;
    [inst('lower'), inst('upper'), cyl].forEach((b) => b?.el.querySelector('[data-part=liquid]')?.setAttribute('display', 'none'));
    if (cyl && !loaded && !m.started) { const f = levelFill(poly(cyl, CYL), 100 / CAP); if (f) { trace(c, f.poly); c.fillStyle = colour(AQ); c.fill(); } }
    if (fun) {
      const j = m.shaking && !animation.reducedMotion ? Math.sin(now * 28) : 0, tdx = j * 3, tilt = j * 7;
      if ((fun.dx || 0) !== tdx || (fun.tilt || 0) !== tilt) { fun.dx = tdx; fun.tilt = tilt; equip.update(fun); }
      const { lower, upper, lowerName } = phases(), lowV = lower.v, upV = upper.v, P = poly(fun, FUNNEL);
      const all = levelFill(P, (lowV + upV) / CAP);
      if (all) {
        const upName = lowerName === 'org' ? 'aq' : 'org';
        trace(c, all.poly); c.fillStyle = colour(upName === 'org' ? ORG : AQ); c.fill();
        const low = levelFill(P, lowV / CAP); if (low) { trace(c, low.poly); c.fillStyle = colour(lowerName === 'org' ? ORG : AQ); c.fill(); }
        const disp = (1 - m.S) * (m.aq.v > 0 && m.org.v > 0 ? 1 : 0);
        if (disp > 0.02) { c.save(); trace(c, all.poly); c.fillStyle = `rgba(255,255,255,${0.55 * disp})`; c.fill(); c.clip(); c.fillStyle = 'rgba(255,255,255,.7)'; const [x0, , x1, y1] = bbox(all.poly); for (let i = 0; i < Math.round(30 * disp); i++) { const [u, w] = SPECKS[i]; c.beginPath(); c.arc(x0 + u * (x1 - x0), all.level + w * (y1 - all.level) + Math.sin(now * 3 + i) * 1.2, 1.5, 0, 6.3); c.fill(); } c.restore(); }
        if (low && lowV > 0 && upV > 0 && m.S > 0.9) { const x = bbox(low.poly); c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x[0], low.level); c.lineTo(x[2], low.level); c.stroke(); }
      }
      // stopper
      if (stop) { const dx = m.stopper ? 0 : 46, dy = m.stopper ? 0 : -34; if ((stop.dx || 0) !== dx) { stop.dx = dx; stop.dy = dy; equip.update(stop); } }
      // stream from the stopcock
      const rl = inst('lower');
      if (m.q > 0.01 && rl) {
        const a = toStage(fun, 80, 138), recLevel = levelFill(poly(rl, BEAKER), (m.recv.lower.aq.v + m.recv.lower.org.v) / BEAKER_CAP)?.level ?? poly(rl, BEAKER)[2][1];
        c.strokeStyle = colour(lowerName === 'org' ? ORG : AQ, 0.9); c.lineWidth = 2.6; c.lineCap = 'round'; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(a.x, recLevel); c.stroke();
      }
    }
    fillBeaker(c, inst('lower'), m.recv.lower, now); fillBeaker(c, inst('upper'), m.recv.upper, now);
  }
  function hintText() {
    if (!loaded) return 'Add the aqueous solution to the funnel first.';
    if (!m.started) return 'Choose a solvent that does not mix with water and dissolves caffeine well, then press Run.';
    if (m.finished) return 'Reset to try again.';
    if (m.org.v === 0 && m.aq.v > 0) return 'Add solvent (with the stopper out).';
    if (m.P > 15) return 'The pressure is building. Vent the funnel.';
    if (m.shaking) return 'Shake gently and for long enough; vent often.';
    if (!m.stopper && m.S >= 0.99 && m.shakeAll === 0) return 'Fit the stopper, then shake gently, venting often.';
    if (m.S < 0.95 && m.org.v > 0 && !sol().miscible) return 'Wait for the layers to separate completely.';
    if (m.stopper) return 'Take the stopper out, then drain the lower layer slowly.';
    if (funnelVol() > 0) return 'Open the stopcock and close it as the interface reaches the bottom.';
    return 'Pour the water layer back for another extraction, or finish.';
  }
  animation.addLayer(draw);
  let prev = store.get().status;
  store.subscribe((s) => { if (prev === 'setup' && s.status === 'running') start(); prev = s.status; updateUI(); });

  return {
    hint: () => hintText(),
    preflight() { return loaded ? [] : ['Pour the aqueous solution into the separatory funnel first.']; },
    update,
    reset() { loaded = false; m = build(); q('[data-stopper]').textContent = 'Fit the stopper'; q('[data-stopper]').setAttribute('aria-pressed', 'false'); resultsHost._charts?.forEach((x) => x.destroy()); resultsHost.innerHTML = '<p class="hint">Results appear when you finish the experiment.</p>'; updateUI(); },
    measurements: [
      { id: 'lab', label: 'Lab time', get: () => (m ? formatClock(m.lab) : '00:00') },
      { id: 'aq', label: 'Water layer', unit: 'mL', get: () => (m ? m.aq.v.toFixed(0) : '0') },
      { id: 'org', label: 'Solvent layer', unit: 'mL', get: () => (m ? m.org.v.toFixed(0) : '0') },
      { id: 'caq', label: 'Caffeine in water', unit: 'g', get: () => (m ? aqC().toFixed(3) : '0') },
      { id: 'cor', label: 'Caffeine in solvent', unit: 'g', get: () => (m ? orgC().toFixed(3) : '0') },
      { id: 'P', label: 'Pressure', unit: 'kPa', get: () => (m ? m.P.toFixed(0) : '0') },
      { id: 'S', label: 'Layers separated', unit: '%', get: () => (m && m.org.v > 0 ? (m.S * 100).toFixed(0) : '–') },
      { id: 'K', label: 'Partition coefficient K', get: () => (V().solvent ? (sol().miscible ? 'n/a' : String(sol().K)) : '–') },
    ],
    getState: () => m,
  };
}
