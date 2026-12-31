import { boilingPointC, saltSolubility, saturationPressure } from '../utils/calculations.js';
import { formatClock } from '../core/measurement-manager.js';
import { renderResults } from '../core/results-manager.js';
import { SPECKS, toStage, poly, levelFill, trace, bbox } from '../utils/drawing.js';

const DISH = [[20, 80], [140, 80], [135, 118], [80, 132], [25, 118]];
const CYL = [[60, 20], [100, 20], [100, 135], [60, 135]];
const CAP = 60;          // mL shown as a full dish or cylinder
const P_MAX = 400;       // W delivered to the dish at 100% (illustrative)
const HEAT_LOSS = 0.5;   // W/K to the surroundings (illustrative)
const C_DISH = 25;       // J/K, porcelain dish
const LV = 2257;         // J/g latent heat of vaporisation of water
const KMT = 2e-7;        // g/(s·Pa) surface mass-transfer coefficient (illustrative)
const T_AMB = 22, P_AMB = 0.5 * saturationPressure(T_AMB);
const C_SUP = 100, K_SUP = 2.0, SUP_LOSS = 0.3; // J/K, W/K, W/K: hot gauze and tripod store heat and pass it to the dish
const CRYST_BULK = 1.3;  // g/mL, loose salt crystals
const brineDensity = (pct) => 1 + 0.0072 * pct; // g/mL, approximate

export function createSimulation(ctx) {
  const { root, store, equip, log, engine, animation, sideHost, resultsHost } = ctx;
  const V = () => store.get().variables;
  let lastUi = 0; // update the side panel about 8 times a second, not every frame
  const uiTick = () => { const n = performance.now(); if (n - lastUi > 120) { lastUi = n; updateUI(); } };
  const inst = (slot) => equip.get(store.get().placed[slot]);
  let m = null, key = '', transferred = false;
  const once = (k, type, msg) => { if (m && !m.flags[k]) { m.flags[k] = true; log(type, msg); } };

  function build() {
    const v = V(), v0 = v['initial-liquid-volume'], pct = v['salt-concentration'];
    const mass = v0 * brineDensity(pct), ms = (mass * pct) / 100;
    return { started: false, finished: false, lab: 0, v0, pct, ms, mw0: mass - ms, mw: mass - ms, mCr: 0, T: T_AMB, evap: 0, rate: 0, heatIn: 0, Ts: T_AMB,
      waterEvap: 0, spit: 0, tBoil: null, tPeak: T_AMB, tbMax: 100, minI: 100, flags: {}, ser: { T: [], vol: [], conc: [] }, last: -1, I: 0, boiling: false, outcome: null, reduced: false };
  }
  const dissolved = () => m.ms - m.mCr;
  const conc = () => (m.mw > 0 ? (dissolved() / (dissolved() + m.mw)) * 100 : 100);
  const liquidVol = () => (transferred && m.mw > 0 ? (m.mw + dissolved()) / brineDensity(conc()) : 0);

  // ---------- panel ----------
  const panel = document.createElement('section');
  panel.className = 'panel pour-panel';
  panel.innerHTML = `<h3>Heating</h3><p class="hint" data-hint></p>
    <button type="button" class="btn btn-primary" data-transfer>Pour saltwater into the dish</button>
    <p class="gauge-text" data-state></p>
    <button type="button" class="btn btn-secondary btn-sm" data-finish>Finish and see results</button>`;
  sideHost.prepend(panel);
  const tBtn = panel.querySelector('[data-transfer]'), finBtn = panel.querySelector('[data-finish]');
  tBtn.addEventListener('click', () => {
    if (store.get().status !== 'setup' || transferred) return;
    if (!inst('dish') || !inst('cylinder')) { log('warn', 'Fit the evaporating dish and the measuring cylinder first.'); return; }
    transferred = true;
    log('ok', `${m.v0} mL of ${m.pct}% saltwater poured from the measuring cylinder into the dish.`);
    updateUI();
  });
  finBtn.addEventListener('click', () => finish('manual'));

  function updateUI() {
    if (!m) return;
    const s = store.get().status;
    tBtn.disabled = s !== 'setup' || transferred;
    finBtn.disabled = !(m.started && !m.finished && (s === 'running' || s === 'paused'));
    const I = V()['heating-intensity'];
    panel.querySelector('[data-state]').textContent = !m.started ? (transferred ? 'Saltwater is in the dish.' : 'The saltwater is still in the cylinder.')
      : m.finished ? 'Finished.' : m.mw <= 0 ? 'The dish is dry.' : m.boiling ? `Brine is boiling at ${m.T.toFixed(1)} °C.` : `Heating: ${m.T.toFixed(1)} °C (burner ${I}%).`;
    panel.querySelector('[data-hint]').textContent = m.finished ? 'Reset to run again.' : s === 'setup'
      ? 'Pour the saltwater into the dish, set the variables, then press Run. Adjust the heating slider while it runs.'
      : 'Use the heating slider. Turn the heat down when little liquid is left so the salt does not spit.';
  }

  // ---------- model ----------
  function step(h) {
    const v = V();
    m.lab += h;
    const burnerOn = m.lab <= v['heating-duration'] * 60;
    if (!burnerOn) once('timer', 'info', 'The burner timer has run out: the flame is off.');
    const I = burnerOn ? v['heating-intensity'] : 0;
    m.I = I; m.minI = Math.min(m.minI, I); m.maxIval = Math.max(m.maxIval || 0, I);
    const Pb = (I / 100) * P_MAX, loss = HEAT_LOSS * (m.T - T_AMB);
    const Qs = K_SUP * (m.Ts - m.T);                       // heat from the hot support into the dish
    m.Ts += (0.35 * Pb - Qs - SUP_LOSS * (m.Ts - T_AMB)) * h / C_SUP;
    const P = 0.65 * Pb + Qs;                              // power reaching the dish
    m.heatIn += Pb * h;
    let evap = 0;
    m.boiling = false;
    if (m.mw > 1e-4) {
      const dis = dissolved(), b = dis / 58.44 / (m.mw / 1000), Tb = boilingPointC(b);
      m.tbMax = Math.max(m.tbMax, Tb);
      const C = m.mw * 4.18 + m.ms * 0.86 + C_DISH;
      if (m.T < Tb - 1e-6) {
        const xw = (m.mw / 18.015) / (m.mw / 18.015 + (1.9 * dis) / 58.44);
        const E = KMT * Math.max(0, saturationPressure(m.T) * xw - P_AMB);
        const dE = (P - loss - E * LV) * h, dT = dE / C;
        evap = E * h;
        if (m.T + dT > Tb) { evap += Math.max(0, dE - (Tb - m.T) * C) / LV; m.T = Tb; m.boiling = true; } else m.T += dT;
      } else {
        const net = P - loss;
        m.boiling = net >= 0;
        if (net >= 0) { evap = (net / LV) * h; m.T = Tb; } else m.T += (net * h) / C;
      }
      if (m.boiling && m.tBoil == null) { m.tBoil = m.lab; log('info', `The brine has started to boil at ${m.T.toFixed(1)} °C (pure water boils at 100 °C).`); }
      evap = Math.min(evap, m.mw);
      m.mw -= evap; m.waterEvap += evap; m.rate = evap / h;
      if (m.mw / m.mw0 < 0.2 && m.mw > 0) { once('low', 'info', 'Little liquid is left. Turn the heat down so the salt does not spit.'); if (I < 30) m.reduced = true; }
    } else {
      m.mw = 0; m.rate = 0;
      m.T += ((P - loss) * h) / (m.ms * 0.86 + C_DISH);
      once('dry', 'info', 'All the water has gone. Salt crystals remain in the dish.');
      if (I > 0) once('dryheat', 'warn', 'The dish is dry and still being heated. Turn the burner off.');
    }
    // spitting
    const nearDry = m.mw > 0 && m.mw / m.mw0 < 0.15 && m.T >= 100;
    let sp = (nearDry ? 0.003 * (Math.max(0, P - loss) / 200) ** 2 : 0) + (m.mw <= 0 && m.T > 150 ? 0.004 * (m.T - 150) / 50 : 0);
    if (sp > 0) { const dm = Math.min(m.ms, m.ms * sp * h); m.ms -= dm; m.spit += dm; once('spit', 'error', 'The salt is spitting out of the dish. Turn the heat down or off.'); }
    m.mCr = m.mw > 0 ? Math.max(0, m.ms - (saltSolubility(m.T) / 100) * m.mw) : m.ms;
    if (m.mCr > 0.05) once('xtal', 'info', 'The solution is saturated and salt crystals are forming.');
    m.tPeak = Math.max(m.tPeak, m.T);
    if (m.T > 150) once('hot', 'warn', 'The dish is very hot. Salt can crack and spit above about 150 °C.');
    if (m.T > 300) { finish('overheat'); return true; }
    if (m.mw <= 0 && I === 0) { finish('auto'); return true; }
    return false;
  }

  function update(dt) {
    if (!m?.started || m.finished) return;
    let left = dt * V()['simulation-speed'];
    while (left > 1e-9) { const h = Math.min(left, 0.5); left -= h; if (step(h)) break; }
    if (m.lab - m.last >= 1) { const t = m.lab; m.ser.T.push({ x: t, y: m.T }); m.ser.vol.push({ x: t, y: liquidVol() }); m.ser.conc.push({ x: t, y: conc() }); m.last = t; }
    uiTick();
  }

  function start() {
    m = Object.assign(build(), { started: true });
    log('ok', `Heating ${m.v0} mL of ${m.pct}% saltwater (${m.ms.toFixed(2)} g salt in ${m.mw0.toFixed(1)} g water).`);
    updateUI();
  }

  async function finish(reason) {
    if (!m?.started || m.finished) return;
    m.finished = true;
    m.ser.T.push({ x: m.lab, y: m.T }); m.ser.vol.push({ x: m.lab, y: liquidVol() }); m.ser.conc.push({ x: m.lab, y: conc() });
    engine.complete();
    const ms0 = (m.v0 * brineDensity(m.pct) * m.pct) / 100, recovered = m.mCr, wet = m.mw;
    const perG = m.waterEvap > 0 ? m.heatIn / 1000 / m.waterEvap : 0;
    const d = [];
    if (reason === 'overheat') d.push('The dish overheated above 300 °C and the run was stopped. Never keep heating a dry dish.');
    if (m.tPeak > 150 && reason !== 'overheat') d.push(`The dish reached ${m.tPeak.toFixed(0)} °C after drying out. Heating a dry dish makes the salt crack and spit. Turn the burner off when the last liquid disappears.`);
    if (m.spit > 0.01) d.push(`${m.spit.toFixed(2)} g of salt (${((m.spit / ms0) * 100).toFixed(0)}% of the sample) spat out of the dish. Reduce the heat as the liquid runs low, and let residual heat finish the drying.`);
    if (wet > 0.05) d.push(`${wet.toFixed(1)} g of water was still in the dish when you stopped (${m.tBoil == null ? 'it never reached boiling' : 'heating ended early'}), so the salt is not fully recovered as dry crystals.`);
    if (m.tBoil == null) d.push('The brine never boiled: at this heating intensity the heat lost to the surroundings almost balances the heat supplied. Raise the intensity.');
    if (m.tbMax > 100.5) d.push(`The boiling point rose to ${m.tbMax.toFixed(1)} °C as the brine concentrated, because dissolved salt raises the boiling point of a solution.`);
    if (m.reduced && m.spit < 0.01 && wet <= 0.05 && reason !== 'overheat') d.push('Well done: you lowered the heat when little liquid remained, which avoided spitting.');
    if (reason === 'auto' && !d.length) d.push('The water evaporated and the salt stayed behind, because salt does not evaporate at these temperatures.');
    m.outcome = { recovered };
    log('ok', 'Evaporation finished. Results are below.');
    const F = [];
    if (reason === 'overheat') { F.push({ cat: 'procedure', pts: 8, text: 'The dish overheated and the run had to be stopped.' }); F.push({ cat: 'safety', pts: 6, text: 'The dish was heated far beyond 300 °C.' }); }
    else if (m.tPeak > 150) F.push({ cat: 'safety', pts: 4, text: 'You kept heating the dish after it had dried out.' });
    if (m.spit > 0.05) F.push({ cat: 'safety', pts: 3, text: 'Salt spat out of the dish.' });
    if (m.tBoil == null) F.push({ cat: 'procedure', pts: 5, text: 'The brine never boiled.' });
    if (wet > 0.05) F.push({ cat: 'procedure', pts: 4, text: 'You stopped with water still in the dish.' });
    if (m.maxIval > 90) F.push({ cat: 'variables', pts: 4, text: 'The heating intensity went above 90%, which makes the brine splatter.' });
    const recPct = (recovered / ms0) * 100;
    const assessment = { faults: F, outcome: Math.min(1, recovered / ms0), metrics: { recoveryPct: recPct, spitG: m.spit, labMin: m.lab / 60, waterLeftG: wet, peakC: m.tPeak }, summary: `${recPct.toFixed(1)}% of the salt recovered` };
    await renderResults(resultsHost, root, {
      rows: [
        { label: 'Saltwater used', value: `${m.v0} mL`, note: `${m.pct}% w/w, ${ms0.toFixed(2)} g salt` },
        { label: 'Salt recovered as crystals', value: `${recovered.toFixed(2)} g`, note: `${((recovered / ms0) * 100).toFixed(1)}% of the salt` },
        { label: 'Salt lost by spitting', value: `${m.spit.toFixed(2)} g` },
        { label: 'Water left in the dish', value: `${wet.toFixed(1)} g` },
        { label: 'Water evaporated', value: `${m.waterEvap.toFixed(1)} g` },
        { label: 'Time to boil', value: m.tBoil == null ? 'never' : formatClock(m.tBoil), note: 'lab time' },
        { label: 'Peak temperature', value: `${m.tPeak.toFixed(1)} °C`, note: `Brine boiling point reached ${m.tbMax.toFixed(1)} °C` },
        { label: 'Heat used per gram of water evaporated', value: `${perG.toFixed(2)} kJ/g`, note: 'Latent heat alone is 2.26 kJ/g; the rest heated the dish and was lost' },
      ],
      diagnosis: d,
      charts: [
        { title: 'Temperature against time', xLabel: 'Lab time (s)', yLabel: 'Temperature (°C)', color: '#D4145A', data: m.ser.T },
        { title: 'Liquid volume against time', xLabel: 'Lab time (s)', yLabel: 'Volume (mL)', color: '#1976D2', data: m.ser.vol },
        { title: 'Salt concentration against time', xLabel: 'Lab time (s)', yLabel: 'Concentration (% w/w)', color: '#0E8FA0', data: m.ser.conc },
      ],
    });
    resultsHost.append(recordForm(ms0));
    await ctx.assess?.(assessment);
    updateUI();
  }

  function recordForm(ms0) {
    const f = document.createElement('form');
    f.className = 'record';
    f.innerHTML = `<h4>Record your result</h4>
      <label>Mass of salt residue you would weigh (g)<input type="number" min="0" step="0.01" required name="mass"></label>
      <button class="btn btn-primary btn-sm" type="submit">Check my record</button><p class="hint" role="status"></p>`;
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = Number(new FormData(f).get('mass')), err = Math.abs(val - m.outcome.recovered), ok = err <= Math.max(0.1, m.outcome.recovered * 0.05);
      const msg = ok ? 'Within tolerance. Salt does not evaporate, so the residue mass matches the salt that was dissolved, less any that spat out.' : `Off by ${err.toFixed(2)} g. The residue is the salt that was dissolved (${ms0.toFixed(2)} g) minus spitting losses.`;
      f.querySelector('.hint').textContent = msg; log(ok ? 'ok' : 'info', `Record checked: ${msg}`);
    });
    return f;
  }

  // ---------- drawing ----------
  function draw(c, W, H, dt) {
    const dish = inst('dish'), cyl = inst('cylinder'), burner = inst('burner'), therm = inst('thermometer');
    const sig = JSON.stringify(V(), ['initial-liquid-volume', 'salt-concentration']);
    if (!m || (!m.started && !m.finished && sig !== key)) { m = build(); key = sig; }
    const now = animation.reducedMotion ? 0 : performance.now() / 1000;
    burner?.el.querySelector('.hl')?.setAttribute('display', 'none');
    cyl?.el.querySelector('[data-part=liquid]')?.setAttribute('display', 'none');
    // measuring cylinder
    if (cyl && !transferred) { const f = levelFill(poly(cyl, CYL), m.v0 / CAP); if (f) { trace(c, f.poly); c.fillStyle = 'rgba(25,118,210,.55)'; c.fill(); } }
    // dish contents
    if (dish) {
      const P = poly(dish, DISH);
      const bedVol = m.mCr / CRYST_BULK, liq = levelFill(P, (liquidVol() + bedVol) / CAP);
      if (liq) { trace(c, liq.poly); c.fillStyle = m.boiling ? 'rgba(120,190,235,.6)' : 'rgba(25,118,210,.5)'; c.fill();
        if (m.boiling) { c.save(); trace(c, liq.poly); c.clip(); c.fillStyle = 'rgba(255,255,255,.7)'; const [x0, , x1] = bbox(liq.poly); for (let i = 0; i < 14; i++) { const [u, w] = SPECKS[i]; const y = liq.level + 2 + ((now * 25 + w * 20 + i * 3) % 8); c.beginPath(); c.arc(x0 + u * (x1 - x0), y, 1.6, 0, 6.3); c.fill(); } c.restore(); } }
      const bed = levelFill(P, bedVol / CAP);
      if (bed) { c.save(); trace(c, bed.poly); c.fillStyle = '#F4F1EA'; c.fill(); c.clip(); c.fillStyle = 'rgba(120,120,120,.5)'; const [x0, , x1, y1] = bbox(bed.poly); for (let i = 0; i < 40; i++) { const [u, w] = SPECKS[i + 20]; c.fillRect(x0 + u * (x1 - x0), bed.level + w * (y1 - bed.level), 2, 2); } c.restore(); }
      // vapour
      if (m.rate > 0.001) {
        const top = toStage(dish, 80, 78), n = Math.min(16, 3 + Math.round(m.rate * 60));
        c.fillStyle = 'rgba(230,238,249,.5)';
        for (let i = 0; i < n; i++) { const ph = (now * 0.8 + i / n) % 1; c.beginPath(); c.arc(top.x + Math.sin(i * 5 + now) * 28, top.y - ph * 55, 2 + ph * 4, 0, 6.3); c.globalAlpha = 1 - ph; c.fill(); }
        c.globalAlpha = 1;
      }
    }
    // flame
    const I = m.started && !m.finished ? m.I : V()['heating-intensity'];
    if (burner && I > 0 && !m.finished) {
      const b = toStage(burner, 80, 78), hgt = 22 + 90 * (I / 100) * (0.94 + 0.06 * Math.sin(now * 12)), w = 9 + 7 * (I / 100);
      c.beginPath(); c.moveTo(b.x - w, b.y); c.quadraticCurveTo(b.x - w, b.y - hgt * 0.5, b.x, b.y - hgt); c.quadraticCurveTo(b.x + w, b.y - hgt * 0.5, b.x + w, b.y); c.closePath(); c.fillStyle = 'rgba(32,196,216,.35)'; c.fill();
      c.beginPath(); c.moveTo(b.x - w * 0.5, b.y); c.quadraticCurveTo(b.x - w * 0.5, b.y - hgt * 0.3, b.x, b.y - hgt * 0.6); c.quadraticCurveTo(b.x + w * 0.5, b.y - hgt * 0.3, b.x + w * 0.5, b.y); c.closePath(); c.fillStyle = 'rgba(25,118,210,.9)'; c.fill();
    }
    // thermometer reading
    if (therm) { const t = toStage(therm, 112, 70); c.fillStyle = '#20C4D8'; c.font = '600 13px ui-monospace, monospace'; c.textAlign = 'left'; c.fillText(`${m.T.toFixed(1)} °C`, t.x, t.y); }
  }
  function hintText() {
    if (!transferred) return 'Pour the saltwater from the measuring cylinder into the dish first.';
    if (!m?.started) return 'Set the heating, then press Run.';
    if (m.finished) return 'Reset to try again.';
    if (m.mw <= 0 && m.I > 0) return 'The dish is dry. Turn the heating slider to 0.';
    if (m.mw / m.mw0 < 0.2) return 'Little water is left. Lower the heat so the salt does not spit; the hot dish will finish the drying.';
    if (!m.boiling) return 'Raise the heating until the liquid boils.';
    return 'The brine is boiling. Keep heating steadily and watch the volume fall.';
  }
  animation.addLayer(draw);
  let prev = store.get().status;
  store.subscribe((s) => { if (prev === 'setup' && s.status === 'running') start(); prev = s.status; updateUI(); });

  return {
    hint: () => hintText(),
    preflight() { const out = []; if (!transferred) out.push('Pour the saltwater from the measuring cylinder into the evaporating dish first.'); return out; },
    update,
    reset() { transferred = false; m = build(); key = JSON.stringify(V(), ['initial-liquid-volume', 'salt-concentration']); resultsHost._charts?.forEach((x) => x.destroy()); resultsHost.innerHTML = '<p class="hint">Results appear when you finish the experiment.</p>'; updateUI(); },
    measurements: [
      { id: 'lab', label: 'Lab time', get: () => (m ? formatClock(m.lab) : '00:00') },
      { id: 'T', label: 'Thermometer', unit: '°C', get: () => (m ? m.T.toFixed(1) : '22.0') },
      { id: 'vol', label: 'Liquid volume', unit: 'mL', get: () => (m ? liquidVol().toFixed(1) : '0') },
      { id: 'conc', label: 'Concentration', unit: '% w/w', get: () => (m && transferred ? conc().toFixed(1) : '–') },
      { id: 'cr', label: 'Salt crystals', unit: 'g', get: () => (m ? m.mCr.toFixed(2) : '0') },
      { id: 'rate', label: 'Evaporation', unit: 'g/min', get: () => (m ? (m.rate * 60).toFixed(1) : '0') },
      { id: 'tb', label: 'Boiling point now', unit: '°C', get: () => (m && m.mw > 0 ? boilingPointC((m.ms - m.mCr) / 58.44 / (m.mw / 1000)).toFixed(1) : '–') },
      { id: 'E', label: 'Heat supplied', unit: 'kJ', get: () => (m ? (m.heatIn / 1000).toFixed(1) : '0') },
    ],
    getState: () => m,
  };
}
