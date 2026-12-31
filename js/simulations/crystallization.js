import { BA_WATER, interpolateSolubility, saturationTemperature, crystalStep, crystalSizeMm } from '../utils/calculations.js';
import { formatClock } from '../core/measurement-manager.js';
import { renderResults } from '../core/results-manager.js';
import { BEAKER, BEAKER_CAP, SPECKS, SAND, toStage, poly, levelFill, trace, bbox, mixRGBA } from '../utils/drawing.js';

const SOLVENTS = { // g of benzoic acid per litre of solvent; water from tabulated data, others illustrative
  water: { name: 'water', table: BA_WATER, bp: 100 },
  ethanol: { name: 'ethanol', table: [[0, 300], [25, 360], [78, 800]], bp: 78 },
  hexane: { name: 'hexane', table: [[0, 0.5], [25, 1.5], [69, 12]], bp: 69 },
};
const CONE = [[25, 30], [135, 30], [87, 90], [73, 90]];
const CYL = [[60, 20], [100, 20], [100, 135], [60, 135]];
const T_AMB = 22, PAPER_HOLD = 2, SUPPLY = 250;

export function createSimulation(ctx) {
  const { root, store, equip, log, engine, animation, sideHost, resultsHost } = ctx;
  const V = () => store.get().variables;
  let lastUi = 0; // update the side panel about 8 times a second, not every frame
  const uiTick = () => { const n = performance.now(); if (n - lastUi > 120) { lastUi = n; updateUI(); } };
  const inst = (slot) => equip.get(store.get().placed[slot]);
  let m = null, key = '', loaded = false, ice = false, tweened = false;
  const sol = () => SOLVENTS[V().solvent];
  const cap = () => (interpolateSolubility(sol().table, m.T) / 1000) * m.Vl;
  const once = (k, type, msg) => { if (m && !m.flags[k]) { m.flags[k] = true; log(type, msg); } };

  function build() {
    const v = V(), M = v['sample-mass'];
    return { started: false, finished: false, lab: 0, phase: 'load', vessel: 'beaker', T: T_AMB, Vl: v['initial-solvent-volume'], added: 0, M, BA: 0.85 * M, sand: 0.05 * M, imp: 0.10 * M,
      s: { dissolved: 0, undissolved: 0.85 * M, crystals: 0, count: 0 }, sandOnPaper: 0, lostUndissolved: 0, lostPremature: 0, tNuc: null, sigmaMax: 0, flags: {}, coolT0: null,
      ser: { T: [], cr: [] }, last: -1, outcome: null };
  }
  const sizeMm = () => crystalSizeMm(m.s.crystals, m.s.count);
  const sandInSolution = () => (m.sandOnPaper > 0 ? 0 : m.sand);

  // ---------- panel ----------
  const panel = document.createElement('section');
  panel.className = 'panel pour-panel';
  panel.innerHTML = `<h3>Recrystallization</h3><p class="hint" data-hint></p>
    <button type="button" class="btn btn-primary" data-load>Add sample and solvent</button>
    <button type="button" class="btn btn-secondary btn-sm" data-solvent>Add 5 mL more hot solvent</button>
    <button type="button" class="btn btn-secondary btn-sm" data-filter>Hot filter</button>
    <button type="button" class="btn btn-secondary btn-sm" data-cool>Start cooling</button>
    <label class="check"><input type="checkbox" data-ice> Use the ice bath</label>
    <button type="button" class="btn btn-primary btn-sm" data-collect>Collect the crystals</button>
    <p class="gauge-text" data-state></p>`;
  sideHost.prepend(panel);
  const q = (s) => panel.querySelector(s);
  q('[data-load]').addEventListener('click', () => {
    if (store.get().status !== 'setup' || loaded) return;
    if (!inst('beaker') || !inst('cylinder')) { log('warn', 'Fit the dissolving beaker and the measuring cylinder first.'); return; }
    loaded = true; log('ok', `${m.M} g of crude benzoic acid and ${m.Vl} mL of ${sol().name} added to the beaker.`); updateUI();
  });
  q('[data-solvent]').addEventListener('click', () => {
    if (m.phase !== 'heat' || m.Vl + 5 > SUPPLY) return;
    m.Vl += 5; m.added += 5; log('info', `Added 5 mL of hot ${sol().name}. Total ${m.Vl} mL.`); updateUI();
  });
  q('[data-filter]').addEventListener('click', hotFilter);
  q('[data-cool]').addEventListener('click', () => {
    if (m.phase !== 'heat' && m.phase !== 'filtered') return;
    if (m.phase === 'heat') once('nofilter', 'warn', 'You are cooling without filtering: the insoluble sand will stay with the crystals.');
    m.phase = 'cool'; m.coolT0 = m.T; log('info', `Cooling at ${V()['cooling-rate']} °C/min${ice ? ' towards the ice bath temperature' : ''}.`); updateUI();
  });
  q('[data-ice]').addEventListener('change', (e) => { ice = e.target.checked; log('info', ice ? 'The flask will cool in the ice bath.' : 'The flask stays out of the ice bath (cools to room temperature only).'); });
  q('[data-collect]').addEventListener('click', () => finish());

  function updateUI() {
    if (!m) return;
    const s = store.get().status, run = s === 'running' && m.started && !m.finished;
    q('[data-load]').disabled = s !== 'setup' || loaded;
    q('[data-solvent]').disabled = !(run && m.phase === 'heat' && m.Vl + 5 <= SUPPLY);
    q('[data-filter]').disabled = !(run && m.phase === 'heat');
    q('[data-cool]').disabled = !(run && (m.phase === 'heat' || m.phase === 'filtered'));
    q('[data-collect]').disabled = !(run && (m.phase === 'cool'));
    q('[data-state]').textContent = !m.started ? (loaded ? 'Sample and solvent are in the beaker.' : 'The sample is still in the bottle.')
      : m.finished ? 'Finished.' : `${m.phase === 'heat' ? 'Heating and dissolving' : m.phase === 'filtered' ? 'Hot solution filtered' : 'Cooling'} · ${m.T.toFixed(1)} °C · ${(cap() > 0 ? (m.s.dissolved / cap()) : 0).toFixed(2)}× saturation`;
    q('[data-hint]').textContent = m.finished ? 'Reset to run again.' : s === 'setup' ? 'Choose the solvent and amounts, add them to the beaker, then press Run.'
      : m.phase === 'heat' ? 'Heat until everything has dissolved, using as little solvent as you can. Then filter the hot solution.' : 'Cool slowly, then use the ice bath and collect the crystals.';
  }

  function hotFilter() {
    if (m.phase !== 'heat') return;
    const s = m.s, tsat = s.dissolved > 0 ? saturationTemperature(sol().table, (s.dissolved / m.Vl) * 1000) : 0, margin = m.T - tsat;
    m.lostUndissolved = s.undissolved; s.undissolved = 0;
    m.sandOnPaper = m.sand;
    const f = margin < 5 ? Math.min(0.8, (5 - margin) / 15) : 0;
    m.lostPremature = f * s.dissolved; s.dissolved -= m.lostPremature;
    const hold = PAPER_HOLD / m.Vl; s.dissolved *= 1 - hold; m.Vl -= PAPER_HOLD;
    m.T = Math.max(T_AMB, m.T - 3); m.vessel = 'receiver'; m.phase = 'filtered';
    log('ok', 'The hot solution was filtered into the receiving beaker. The sand stayed on the paper.');
    if (m.lostUndissolved > 0.005) log('warn', `${m.lostUndissolved.toFixed(2)} g of benzoic acid had not dissolved yet and was filtered off with the sand.`);
    if (f > 0) log('error', `The solution was only ${margin.toFixed(1)} °C above its saturation temperature, so ${m.lostPremature.toFixed(2)} g crystallised in the funnel. Filter while it is much hotter.`);
    updateUI();
  }

  function step(h) {
    const v = V(), tab = sol().table;
    m.lab += h;
    if (m.phase === 'heat') { const sp = Math.min(v['heater-temperature'], sol().bp); m.T += Math.max(-1, Math.min(1, 0.04 * (sp - m.T))) * h; }
    else if (m.phase === 'filtered') m.T = Math.max(T_AMB, m.T - 0.00025 * (m.T - T_AMB) * h * 1);
    else if (m.phase === 'cool') { const tg = ice ? 1 : T_AMB; if (m.T > tg) m.T = Math.max(tg, m.T - (v['cooling-rate'] / 60) * h); }
    const sigma = crystalStep(m.s, cap(), h);
    m.sigmaMax = Math.max(m.sigmaMax, sigma);
    if (m.s.count > 1 && m.tNuc == null) { m.tNuc = m.T; log('info', `The first crystals appeared at ${m.T.toFixed(1)} °C.`); }
    if (m.phase === 'heat' && m.T >= sol().bp - 0.5 && m.s.undissolved > 0.02 * m.BA) once('hard', 'warn', `The solvent is boiling and some solid is still undissolved. ${sol().name === 'hexane' ? 'Hexane dissolves very little benzoic acid.' : 'Add a little more hot solvent.'}`);
    if (m.phase === 'heat' && m.s.undissolved < 0.001 && m.s.dissolved > 0) once('dissolved', 'ok', 'All of the benzoic acid has dissolved. Filter the hot solution now.');
    if (m.phase === 'cool' && m.T <= T_AMB + 0.5 && !ice) once('room', 'info', 'The flask has reached room temperature. Use the ice bath to recover more crystals.');
    if (m.T > sol().bp - 5 && sol().bp < 100) once('flam', 'warn', `${sol().name[0].toUpperCase() + sol().name.slice(1)} is flammable: heat only on the hot plate and never with a flame.`);
  }

  function update(dt) {
    if (!m?.started || m.finished) return;
    let left = dt * V()['simulation-speed'];
    while (left > 1e-9) { const h = Math.min(left, 0.5); left -= h; step(h); }
    if (m.lab - m.last >= 2) { m.ser.T.push({ x: m.lab, y: m.T }); if (m.phase === 'cool') m.ser.cr.push({ x: m.T, y: m.s.crystals }); m.last = m.lab; }
    uiTick();
  }

  function start() { m = Object.assign(build(), { started: true, phase: 'heat' }); log('ok', `Heating started. ${m.BA.toFixed(2)} g of the sample is benzoic acid.`); updateUI(); }

  async function finish() {
    if (!m?.started || m.finished || m.phase !== 'cool') return;
    m.finished = true; engine.complete();
    const s = m.s, L = sizeMm(), Vf = m.Vl, cImp = m.imp / Vf;
    const trapped = Math.min(m.imp, cImp * Math.min(5, 1.0 * (0.3 / Math.max(L, 0.02))) * s.crystals);
    const sandIn = m.sandOnPaper > 0 ? 0 : m.sand, ba = s.crystals + s.undissolved, solids = ba + trapped + sandIn;
    const purity = solids > 0 ? (ba / solids) * 100 : 0, rec = (ba / m.BA) * 100;
    const maxRec = Math.max(0, ((m.BA - (interpolateSolubility(sol().table, ice ? 1 : T_AMB) / 1000) * Vf) / m.BA) * 100);
    const Tmax = Math.min(V()['heater-temperature'], sol().bp), minV = (m.BA / interpolateSolubility(sol().table, Tmax)) * 1000;
    const rate = V()['cooling-rate'], d = [];
    if (sol().name === 'ethanol') d.push('Ethanol dissolves benzoic acid very well even when cold, so little crystallises out. A good recrystallisation solvent dissolves the solid when hot but poorly when cold. Water does this for benzoic acid.');
    if (sol().name === 'hexane') d.push('Hexane dissolves almost no benzoic acid even when hot, so you cannot dissolve the sample. A good solvent must dissolve it when hot.');
    if (sol().name === 'water' && Vf > minV * 1.6) d.push(`You used ${Vf.toFixed(0)} mL of water; about ${minV.toFixed(0)} mL would have dissolved the sample at ${Tmax.toFixed(0)} °C. The extra solvent keeps more product dissolved when cold, which lowers the recovery (best possible with your volume: ${maxRec.toFixed(0)}%).`);
    if (m.lostPremature > 0.01) d.push(`${m.lostPremature.toFixed(2)} g crystallised in the funnel because the solution was filtered too close to its saturation temperature.`);
    if (m.lostUndissolved > 0.01) d.push(`${m.lostUndissolved.toFixed(2)} g of benzoic acid was filtered off undissolved because you filtered before it had all dissolved.`);
    if (sandIn > 0) d.push(`You did not hot-filter, so the ${sandIn.toFixed(2)} g of insoluble sand stayed with the crystals. Insoluble impurities are removed by filtering the hot solution.`);
    if (rate >= 6) d.push(`Fast cooling (${rate} °C/min) gave a high supersaturation, so many tiny crystals formed (mean ${L.toFixed(2)} mm). Small crystals trap more mother liquor and are less pure.`);
    if (rate <= 1.5) d.push(`Slow cooling (${rate} °C/min) kept the supersaturation low, so fewer, larger crystals grew (mean ${L.toFixed(2)} mm), which are purer.`);
    if (!ice) d.push('You did not use the ice bath, so the solution only cooled to room temperature and more benzoic acid stayed dissolved.');
    if (!d.length) d.push('Good recrystallisation: a suitable solvent, a sensible volume, a hot filtration and slow cooling gave a good yield of fairly pure crystals.');
    m.outcome = { rec, purity };
    log('ok', 'Crystals collected. Results are below.');
    const F = [];
    if (sol().name !== 'water') F.push({ cat: 'variables', pts: 8, text: `${sol().name[0].toUpperCase() + sol().name.slice(1)} is not a suitable recrystallisation solvent for benzoic acid.` });
    else if (Vf > minV * 1.6) F.push({ cat: 'variables', pts: 5, text: 'You used far more solvent than the minimum needed.' });
    if (rate >= 6) F.push({ cat: 'variables', pts: 3, text: 'You cooled very fast, giving many small, less pure crystals.' });
    if (sandIn > 0) F.push({ cat: 'procedure', pts: 6, text: 'You did not hot-filter, so sand stayed with the crystals.' });
    if (m.lostPremature > 0.01) F.push({ cat: 'procedure', pts: 4, text: 'You filtered too close to the saturation temperature, so crystals formed in the funnel.' });
    if (m.lostUndissolved > 0.01) F.push({ cat: 'procedure', pts: 4, text: 'You filtered before all the benzoic acid had dissolved.' });
    if (!ice) F.push({ cat: 'procedure', pts: 3, text: 'You did not use the ice bath.' });
    const assessment = { faults: F, outcome: 0.5 * Math.min(1, rec / Math.max(maxRec, 1)) + 0.5 * Math.min(1, Math.max(0, (purity - 95) / 4.5)),
      metrics: { purityPct: purity, recoveryPct: rec, sizeMm: L }, summary: `${rec.toFixed(0)}% of the benzoic acid recovered at ${purity.toFixed(1)}% purity` };
    await renderResults(resultsHost, root, {
      rows: [
        { label: 'Sample', value: `${m.M} g`, note: `${m.BA.toFixed(2)} g benzoic acid, ${m.sand.toFixed(2)} g sand, ${m.imp.toFixed(2)} g soluble impurity` },
        { label: 'Solvent used', value: `${Vf.toFixed(0)} mL ${sol().name}`, note: `minimum at ${Tmax.toFixed(0)} °C ≈ ${minV.toFixed(0)} mL` },
        { label: 'Crystals collected', value: `${ba.toFixed(2)} g`, note: `${rec.toFixed(1)}% of the benzoic acid` },
        { label: 'Best recovery possible', value: `${maxRec.toFixed(1)} %`, note: `with ${Vf.toFixed(0)} mL cooled to ${ice ? 1 : T_AMB} °C` },
        { label: 'Product purity', value: `${purity.toFixed(2)} %`, note: `${trapped.toFixed(3)} g impurity on the crystals${sandIn ? `, ${sandIn.toFixed(2)} g sand` : ''}` },
        { label: 'Mean crystal size', value: `${L.toFixed(2)} mm`, note: 'illustrative kinetics' },
        { label: 'First crystals at', value: m.tNuc == null ? 'none' : `${m.tNuc.toFixed(1)} °C`, note: `peak supersaturation ${(m.sigmaMax * 100).toFixed(0)}% above solubility` },
        { label: 'Still dissolved in mother liquor', value: `${s.dissolved.toFixed(2)} g` },
      ],
      diagnosis: d,
      charts: [
        { title: 'Temperature against time', xLabel: 'Lab time (s)', yLabel: 'Temperature (°C)', color: '#D4145A', data: m.ser.T },
        { title: 'Crystal mass against temperature', xLabel: 'Temperature (°C)', yLabel: 'Crystals (g)', color: '#1976D2', data: m.ser.cr },
      ],
    });
    await ctx.assess?.(assessment);
    updateUI();
  }

  // ---------- drawing ----------
  function drawSolution(c, inst0, vol, now) {
    const P = poly(inst0, BEAKER), f = levelFill(P, vol / BEAKER_CAP);
    if (!f) return;
    const s = m.s, haze = Math.min(0.5, s.crystals / Math.max(m.Vl, 1) * 8);
    c.save(); trace(c, f.poly); c.fillStyle = mixRGBA(0); c.fill(); c.fillStyle = `rgba(255,255,255,${haze})`; c.fill(); c.clip();
    const [x0, , x1, y1] = bbox(f.poly), depth = y1 - f.level;
    // undissolved benzoic acid and sand at the bottom
    c.fillStyle = '#F4F1EA'; for (let i = 0; i < Math.round(36 * s.undissolved / Math.max(m.BA, 1e-9)); i++) { const [u, w] = SPECKS[i]; c.fillRect(x0 + u * (x1 - x0), y1 - 6 - w * 6, 2.6, 2.6); }
    if (!m.sandOnPaper && m.phase !== 'load') { c.fillStyle = SAND; for (let i = 0; i < 18; i++) { const [u, w] = SPECKS[i + 30]; c.fillRect(x0 + u * (x1 - x0), y1 - 4 - w * 4, 2.2, 2.2); } }
    // crystals: more and smaller when many nuclei
    const n = s.count > 0 ? Math.min(90, 8 + Math.round(18 * Math.log10(1 + s.count))) : 0, r = Math.max(0.9, Math.min(5, 1 + sizeMm() * 3));
    c.fillStyle = 'rgba(255,255,255,.92)'; c.strokeStyle = 'rgba(120,140,170,.8)'; c.lineWidth = 0.6;
    for (let i = 0; i < n; i++) { const [u, w] = SPECKS[(i * 7) % 80]; const x = x0 + u * (x1 - x0), y = f.level + depth * (0.45 + 0.55 * w) + Math.sin(now + i) * 0.4; c.save(); c.translate(x, y); c.rotate(i); c.beginPath(); c.rect(-r, -r * 0.35, 2 * r, r * 0.7); c.fill(); c.stroke(); c.restore(); }
    c.restore();
  }
  function draw(c, W, H, dt) {
    const beaker = inst('beaker'), rec = inst('receiver'), cyl = inst('cylinder'), heater = inst('heater'), fun = inst('funnel'), bath = inst('bath');
    const sig = JSON.stringify(V(), ['sample-mass', 'initial-solvent-volume', 'solvent']);
    if (!m || (!m.started && !m.finished && sig !== key)) { m = build(); key = sig; }
    [beaker, rec, cyl].forEach((b) => b?.el.querySelector('[data-part=liquid]')?.setAttribute('display', 'none'));
    const now = animation.reducedMotion ? 0 : performance.now() / 1000;
    if (cyl && !loaded) { const f = levelFill(poly(cyl, CYL), m.Vl / 250); if (f) { trace(c, f.poly); c.fillStyle = 'rgba(25,118,210,.5)'; c.fill(); } }
    if (heater && m.phase === 'heat' && m.started && !m.finished) { const g = toStage(heater, 80, 100), t = Math.max(0, Math.min(1, (Math.min(V()['heater-temperature'], sol().bp) - m.T) / 20)), gr = c.createRadialGradient(g.x, g.y, 4, g.x, g.y, 55); gr.addColorStop(0, `rgba(212,20,90,${0.1 + 0.35 * t})`); gr.addColorStop(1, 'rgba(212,20,90,0)'); c.fillStyle = gr; c.fillRect(g.x - 60, g.y - 40, 120, 80); }
    // move the working flask into the ice bath
    const work = m.vessel === 'receiver' ? rec : beaker;
    [beaker, rec].forEach((b) => { if (!b) return; const on = ice && b === work && bath && m.started && (m.phase === 'cool'); const tx = on ? bath.x - b.x : 0, ty = on ? bath.y - b.y - 18 : 0; const k = animation.reducedMotion ? 1 : 1 - Math.exp(-6 * dt); const ndx = (b.dx || 0) + (tx - (b.dx || 0)) * k, ndy = (b.dy || 0) + (ty - (b.dy || 0)) * k; if (dt > 0 || !on) { b.dx = Math.abs(ndx) < 0.05 ? 0 : ndx; b.dy = Math.abs(ndy) < 0.05 ? 0 : ndy; equip.update(b); } if (on) b.el.parentNode.append(b.el); });
    const loadedNow = loaded || m.started;
    if (loadedNow && m.vessel === 'beaker' && beaker && !m.finished || (m.finished && m.vessel === 'beaker' && beaker)) drawSolution(c, beaker, m.Vl, now);
    if (m.vessel === 'receiver' && rec) drawSolution(c, rec, m.Vl, now);
    // paper contents after hot filtration
    if (fun && m.sandOnPaper > 0) {
      const P = poly(fun, CONE), f = levelFill(P, 0.1); if (f) { trace(c, f.poly); c.fillStyle = SAND; c.fill(); }
      if (m.lostPremature > 0.01) { const g = levelFill(P, 0.16); if (g) { c.save(); trace(c, g.poly); c.clip(); c.fillStyle = 'rgba(255,255,255,.9)'; const [x0, , x1, y1] = bbox(g.poly); for (let i = 0; i < 14; i++) { const [u, w] = SPECKS[i]; c.fillRect(x0 + u * (x1 - x0), g.level + w * (y1 - g.level), 2.4, 2.4); } c.restore(); } }
    }
    const v = work; if (v && m.started && !m.finished) { const t = toStage(v, 80, 0); c.fillStyle = '#20C4D8'; c.font = '600 13px ui-monospace, monospace'; c.textAlign = 'center'; c.fillText(`${m.T.toFixed(1)} °C`, t.x, t.y - 4); }
  }
  function hintText() {
    if (!loaded) return 'Choose a solvent that dissolves the solid when hot but poorly when cold, then add the sample and solvent.';
    if (!m.started) return 'Press Run to start heating.';
    if (m.finished) return 'Reset to try again.';
    if (m.phase === 'heat') return m.s.undissolved > 0.01 ? 'Keep heating. Add a little more hot solvent only if solid stays undissolved at the boiling point.' : 'Everything has dissolved. Hot-filter now, while the solution is well above its saturation temperature.';
    if (m.phase === 'filtered') return 'Start cooling. Slow cooling gives larger, purer crystals.';
    return ice ? 'Collect the crystals once the flask is cold.' : 'Use the ice bath to recover more crystals.';
  }
  animation.addLayer(draw);
  let prev = store.get().status;
  store.subscribe((s) => { if (prev === 'setup' && s.status === 'running') start(); prev = s.status; updateUI(); });

  return {
    hint: () => hintText(),
    preflight() { return loaded ? [] : ['Add the sample and solvent to the beaker first (use "Add sample and solvent").']; },
    update,
    reset() { loaded = false; ice = false; q('[data-ice]').checked = false; m = build(); key = JSON.stringify(V(), ['sample-mass', 'initial-solvent-volume', 'solvent']); resultsHost._charts?.forEach((x) => x.destroy()); resultsHost.innerHTML = '<p class="hint">Results appear when you finish the experiment.</p>'; updateUI(); },
    measurements: [
      { id: 'lab', label: 'Lab time', get: () => (m ? formatClock(m.lab) : '00:00') },
      { id: 'T', label: 'Solution temperature', unit: '°C', get: () => (m ? m.T.toFixed(1) : '22.0') },
      { id: 'vol', label: 'Solvent volume', unit: 'mL', get: () => (m && loaded ? m.Vl.toFixed(0) : '–') },
      { id: 'conc', label: 'Dissolved', unit: 'g/100 mL', get: () => (m && m.Vl > 0 ? ((m.s.dissolved / m.Vl) * 100).toFixed(2) : '0') },
      { id: 'sol', label: 'Solubility now', unit: 'g/100 mL', get: () => (m ? ((interpolateSolubility(sol().table, m.T) / 10)).toFixed(2) : '0') },
      { id: 'sat', label: 'Supersaturation', unit: '%', get: () => (m && m.started && cap() > 0 ? Math.max(0, (m.s.dissolved / cap() - 1) * 100).toFixed(0) : '0') },
      { id: 'cr', label: 'Crystals', unit: 'g', get: () => (m ? m.s.crystals.toFixed(2) : '0') },
      { id: 'size', label: 'Crystal size', unit: 'mm', get: () => (m && m.s.count > 1 ? sizeMm().toFixed(2) : '–') },
    ],
    getState: () => m,
  };
}
