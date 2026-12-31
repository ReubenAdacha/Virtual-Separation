import { bubbleTemperature, vapourFraction } from '../utils/calculations.js';
import { formatClock } from '../core/measurement-manager.js';
import { renderResults } from '../core/results-manager.js';
import { toStage, poly, levelFill, trace, bbox, mixRGBA, SPECKS } from '../utils/drawing.js';

const P_MAX = 200, LOSS = 0.6, T_AMB = 22, T_IN = 20;     // W, W/K, °C (illustrative)
const CP_E = 112, CP_W = 75.3, GLASS = 60;               // J/(mol·K), J/K
const HV_E = 38600, HV_W = 40650;                        // J/mol
const MV_E = 46.07 / 0.789, MV_W = 18.015 / 0.998;       // mL/mol
const UA = 6;                                            // W/K condenser (illustrative)
const CAP = 150;
const FLASK = Array.from({ length: 28 }, (_, i) => [70 + 38 * Math.cos((i / 28) * 6.2832), 105 + 38 * Math.sin((i / 28) * 6.2832)]);
const RECV = [[70, 62], [90, 62], [125, 132], [118, 143], [41, 143], [35, 132]];
const volPct = (nE, nW) => { const ve = nE * MV_E, vw = nW * MV_W; return ve + vw > 0 ? (ve / (ve + vw)) * 100 : 0; };

export function createSimulation(ctx) {
  const { root, store, equip, log, engine, animation, sideHost, resultsHost } = ctx;
  const V = () => store.get().variables;
  let lastUi = 0; // update the side panel about 8 times a second, not every frame
  const uiTick = () => { const n = performance.now(); if (n - lastUi > 120) { lastUi = n; updateUI(); } };
  const inst = (slot) => equip.get(store.get().placed[slot]);
  let m = null, key = '', waterOn = false;
  const once = (k, type, msg) => { if (m && !m.flags[k]) { m.flags[k] = true; log(type, msg); } };

  function build() {
    const pct = V()['initial-ethanol'];
    const nE = (pct * 0.789) / 46.07, nW = ((100 - pct) * 0.998) / 18.015;
    return { started: false, finished: false, lab: 0, pct, nE0: nE, nW0: nW, nE, nW, T: T_AMB, Tr: T_AMB, V: 0, y: 0, eta: 0, esc: 0, escE: 0, escW: 0,
      dE: 0, dW: 0, Tout: T_IN, boiling: false, flags: {}, firstBoil: null, firstDrop: null, fractions: [], fracStart: { e: 0, w: 0, v: 0 },
      ser: { T: [], vol: [], y: [] }, last: -1, minEta: 1, Tmax: T_AMB, maxI: 0, outcome: null, reason: '' };
  }
  const potPct = () => volPct(m.nE, m.nW);
  const distVol = () => m.dE * MV_E + m.dW * MV_W;
  const totalN = () => m.nE + m.nW;

  // ---------- panel ----------
  const panel = document.createElement('section');
  panel.className = 'panel pour-panel';
  panel.innerHTML = `<h3>Distillation</h3><p class="hint" data-hint></p>
    <button type="button" class="btn btn-primary pour-btn" data-water aria-pressed="false">Start cooling water</button>
    <p class="gauge-text" data-state></p>
    <button type="button" class="btn btn-secondary btn-sm" data-finish>Stop and see results</button>`;
  sideHost.prepend(panel);
  const wBtn = panel.querySelector('[data-water]'), finBtn = panel.querySelector('[data-finish]');
  wBtn.addEventListener('click', () => {
    waterOn = !waterOn;
    wBtn.setAttribute('aria-pressed', String(waterOn));
    wBtn.textContent = waterOn ? 'Stop cooling water' : 'Start cooling water';
    log(waterOn ? 'ok' : 'warn', waterOn ? `Cooling water flowing at ${V()['cooling-water-flow']} mL/s.` : 'Cooling water stopped.');
    updateUI();
  });
  finBtn.addEventListener('click', () => finish('manual'));

  function updateUI() {
    if (!m) return;
    const s = store.get().status;
    finBtn.disabled = !(m.started && !m.finished && (s === 'running' || s === 'paused'));
    panel.querySelector('[data-state]').textContent = !m.started ? 'Water ' + (waterOn ? 'on.' : 'off.')
      : m.finished ? 'Finished.' : `Pot ${m.T.toFixed(1)} °C · distillate ${distVol().toFixed(1)} mL · condensing ${(m.eta * 100).toFixed(0)}%`;
    panel.querySelector('[data-hint]').textContent = m.finished ? 'Reset to run again.' : s === 'setup'
      ? 'Fit the apparatus and set the thermometer and condenser options, then press Run. Heating starts at 0%.'
      : 'Start the cooling water first, then raise the heating rate gradually. Never distil to dryness.';
  }

  // ---------- model ----------
  function step(h) {
    const v = V();
    m.lab += h;
    const heaterOn = m.lab <= v['experiment-duration'] * 60;
    if (!heaterOn) once('timer', 'info', 'The heater timer has run out: the heat is off.');
    const I = heaterOn ? v['heating-rate'] : 0;
    m.maxI = Math.max(m.maxI, I);
    const P = (I / 100) * P_MAX, loss = LOSS * (m.T - T_AMB), n = totalN();
    const x = m.nE / n, Tb = bubbleTemperature(x), y = vapourFraction(x), Hv = y * HV_E + (1 - y) * HV_W;
    const C = m.nE * CP_E + m.nW * CP_W + GLASS;
    let vap = 0;
    m.boiling = false;
    if (m.T < Tb - 1e-6) {
      const dE = (P - loss) * h, dT = dE / C;
      if (m.T + dT > Tb) { vap = Math.max(0, dE - (Tb - m.T) * C) / Hv; m.T = Tb; m.boiling = true; } else m.T += dT;
    } else {
      const net = P - loss;
      if (net > 0) { vap = (net * h) / Hv; m.T = Tb; m.boiling = true; } else m.T += (net * h) / C;
    }
    vap = Math.min(vap, n * 0.98);
    m.V = vap / h; m.y = y;
    if (vap > 0) {
      m.nE -= vap * y; m.nW -= vap * (1 - y);
      if (m.firstBoil == null) { m.firstBoil = m.lab; log('info', `The mixture is boiling at ${m.T.toFixed(1)} °C. Vapour is rising into the still head.`); }
      // condenser (effectiveness–NTU)
      const f = waterOn ? v['cooling-water-flow'] : 0, Cw = 4.18 * f, ua = UA * (v['condenser-water-direction'] === 'wrong' ? 0.5 : 1);
      const Qv = (vap / h) * Hv;
      let eta = 0;
      if (Cw > 1e-6) { const eps = 1 - Math.exp(-ua / Cw); eta = Math.min(1, (eps * Cw * (Tb - T_IN)) / Qv); }
      m.eta = eta; m.minEta = Math.min(m.minEta, eta);
      m.Tout = Cw > 1e-6 ? Math.min(Tb, T_IN + (eta * Qv) / Cw) : T_IN;
      const cond = vap * eta, esc = vap - cond;
      m.dE += cond * y; m.dW += cond * (1 - y); m.escE += esc * y; m.escW += esc * (1 - y); m.esc += esc;
      if (cond > 0 && m.firstDrop == null) { m.firstDrop = m.lab; log('info', 'The first drops of distillate are falling into the receiving flask.'); }
      if (esc > vap * 0.05) once('escape', 'error', waterOn ? 'Not all the vapour is condensing: it is escaping from the end of the condenser. Flammable ethanol vapour is a fire hazard. Reduce the heat or increase the cooling flow.' : 'No cooling water: vapour is escaping from the condenser. Flammable ethanol vapour is a fire hazard. Turn the heat down and start the water.');
      // fractions of 10 mL
      const dv = distVol() - m.fracStart.v;
      if (dv >= 10) { const e = m.dE - m.fracStart.e, w = m.dW - m.fracStart.w; m.fractions.push({ upTo: distVol(), pct: volPct(e, w) }); m.fracStart = { e: m.dE, w: m.dW, v: distVol() }; }
    } else { m.eta = 0; m.Tout = T_IN; }
    // thermometer
    const pos = v['thermometer-position'];
    const target = pos === 'liquid' ? m.T : vap > 0 ? (pos === 'high' ? T_AMB + 0.55 * (m.T - T_AMB) : m.T) : T_AMB + 0.35 * (m.T - T_AMB);
    m.Tr += ((target - m.Tr) * h) / (pos === 'liquid' ? 4 : 9);
    m.Tmax = Math.max(m.Tmax, m.T);
    if (m.boiling && potPct() < 4) once('low', 'info', 'The pot is running low on ethanol and the temperature is climbing towards 100 °C. This is a good time to stop collecting.');
    if (totalN() < 0.05 * (m.nE0 + m.nW0)) { finish('dry'); return true; }
    if (m.lab > 14400) { finish('timeout'); return true; }
    return false;
  }

  function update(dt) {
    if (!m?.started || m.finished) return;
    let left = dt * V()['simulation-speed'];
    while (left > 1e-9) { const h = Math.min(left, 0.5); left -= h; if (step(h)) break; }
    if (m.lab - m.last >= 2) { m.ser.T.push({ x: m.lab, y: m.Tr }); m.ser.vol.push({ x: m.lab, y: distVol() }); m.ser.y.push({ x: m.lab, y: m.V > 0 ? volPct(m.y, 1 - m.y) : 0 }); m.last = m.lab; }
    uiTick();
  }

  function start() {
    m = Object.assign(build(), { started: true });
    log('ok', `Flask charged with 100 mL of ${m.pct}% v/v ethanol in water (${m.nE0.toFixed(2)} mol ethanol, ${m.nW0.toFixed(2)} mol water).`);
    if (!waterOn) log('info', 'Start the cooling water before you heat.');
    updateUI();
  }

  async function finish(reason) {
    if (!m?.started || m.finished) return;
    m.finished = true; m.reason = reason;
    m.ser.T.push({ x: m.lab, y: m.Tr }); m.ser.vol.push({ x: m.lab, y: distVol() });
    engine.complete();
    const dv = distVol(), dPct = volPct(m.dE, m.dW), pot = potPct(), eRec = m.nE0 > 0 ? (m.dE / m.nE0) * 100 : 0;
    const first = m.fractions[0], v = V(), d = [];
    if (reason === 'dry') d.push('The flask was nearly dry and the run was stopped. Never distil to dryness: the residue can overheat and the glass can crack.');
    if (!m.firstBoil) d.push('The mixture never reached boiling, so nothing distilled. Raise the heating rate.');
    if (m.esc > 0.002) d.push(`${(m.escE * MV_E + m.escW * MV_W).toFixed(1)} mL (as liquid) of vapour escaped uncondensed (${m.escE.toFixed(3)} mol ethanol). ${waterOn ? 'The condenser could not remove heat as fast as the flask supplied it: heat more gently or raise the water flow.' : 'There was no cooling water while heating.'}`);
    if (v['condenser-water-direction'] === 'wrong') d.push('Cooling water entered at the top. The jacket then does not fill completely, so the cooling surface is smaller and condensation is poorer. Water should enter at the bottom and leave at the top.');
    if (v['thermometer-position'] === 'high') d.push('The thermometer bulb was above the side arm, so it did not sit in the vapour stream and read too low. The bulb should be level with the side-arm opening.');
    if (v['thermometer-position'] === 'liquid') d.push('The bulb was in the liquid, so it read the pot temperature, not the temperature of the vapour that is being condensed. Put the bulb level with the side arm.');
    d.push(`The distillate is ${dPct.toFixed(0)}% ethanol by volume against ${m.pct}% in the flask, so it is enriched but not pure. ${first ? `Even the first 10 mL was only ${first.pct.toFixed(0)}% ethanol.` : ''} Ethanol and water form an azeotrope (about 96% ethanol by volume), so simple distillation cannot go further. A fractionating column gives a better separation.`);
    m.outcome = { dPct, dv, eRec };
    log('ok', 'Distillation finished. Results are below.');
    const F = [], vv = V();
    if (m.esc > 0.002) F.push(waterOn ? { cat: 'safety', pts: 4, text: 'Flammable vapour escaped because the condenser could not keep up.' } : { cat: 'safety', pts: 6, text: 'You heated without cooling water, so flammable vapour escaped.' });
    if (reason === 'dry') F.push({ cat: 'safety', pts: 4, text: 'You distilled almost to dryness.' });
    if (vv['condenser-water-direction'] === 'wrong') F.push({ cat: 'procedure', pts: 5, text: 'The cooling water entered at the top of the condenser.' });
    if (vv['thermometer-position'] !== 'correct') F.push({ cat: 'procedure', pts: 5, text: 'The thermometer bulb was not level with the side arm.' });
    if (!m.firstBoil) F.push({ cat: 'procedure', pts: 8, text: 'The mixture never boiled, so nothing distilled.' });
    if (m.maxI > 70) F.push({ cat: 'variables', pts: 5, text: 'The heating rate went above 70%, which is too fast for the condenser.' });
    const assessment = { faults: F, outcome: dv < 1 ? 0 : 0.5 * Math.min(1, dPct / 60) + 0.5 * Math.min(1, eRec / 40),
      metrics: { distillatePct: dPct, distillateMl: dv, ethanolRecoveryPct: eRec, escapedMol: m.esc }, summary: `${dv.toFixed(1)} mL of distillate at ${dPct.toFixed(0)}% ethanol (${eRec.toFixed(0)}% of the ethanol recovered)` };
    await renderResults(resultsHost, root, {
      rows: [
        { label: 'Mixture', value: `100 mL`, note: `${m.pct}% v/v ethanol` },
        { label: 'Distillate collected', value: `${dv.toFixed(1)} mL`, note: `${dPct.toFixed(1)}% ethanol by volume overall` },
        ...m.fractions.slice(0, 5).map((f, i) => ({ label: `Fraction ${i + 1}`, value: `${f.pct.toFixed(1)} %`, note: `10 mL ending at ${f.upTo.toFixed(0)} mL of distillate` })),
        { label: 'Ethanol recovered', value: `${eRec.toFixed(1)} %`, note: 'of the ethanol in the flask' },
        { label: 'Pot residue', value: `${pot.toFixed(1)} %`, note: `${(m.nE * MV_E + m.nW * MV_W).toFixed(1)} mL left in the flask` },
        { label: 'Vapour lost', value: `${m.esc.toFixed(3)} mol`, note: 'uncondensed' },
        { label: 'Highest pot temperature', value: `${m.Tmax.toFixed(1)} °C`, note: 'pure ethanol boils at 78.4 °C and water at 100 °C' },
        { label: 'Lab time', value: formatClock(m.lab) },
      ],
      diagnosis: d,
      charts: [
        { title: 'Thermometer reading against time', xLabel: 'Lab time (s)', yLabel: 'Temperature (°C)', color: '#D4145A', data: m.ser.T },
        { title: 'Distillate volume against time', xLabel: 'Lab time (s)', yLabel: 'Distillate (mL)', color: '#1976D2', data: m.ser.vol },
        { title: 'Ethanol in the vapour against time', xLabel: 'Lab time (s)', yLabel: 'Ethanol (% v/v)', color: '#0E8FA0', data: m.ser.y },
      ],
    });
    await ctx.assess?.(assessment);
    updateUI();
  }

  // ---------- drawing ----------
  function line(c, pts, w, col) { c.strokeStyle = col; c.lineWidth = w; c.lineJoin = 'round'; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.stroke(); }
  function alongPath(pts, t) {
    const L = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y)), tot = L.reduce((a, b) => a + b, 0);
    let d = t * tot;
    for (let i = 0; i < L.length; i++) { if (d <= L[i]) { const f = d / L[i]; return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * f, y: pts[i].y + (pts[i + 1].y - pts[i].y) * f }; } d -= L[i]; }
    return pts[pts.length - 1];
  }
  function draw(c, W, H) {
    const flask = inst('flask'), head = inst('head'), cond = inst('condenser'), rec = inst('receiver'), therm = inst('thermometer'), heater = inst('heater');
    const sig = JSON.stringify(V(), ['initial-ethanol']);
    if (!m || (!m.started && !m.finished && sig !== key)) { m = build(); key = sig; }
    const now = animation.reducedMotion ? 0 : performance.now() / 1000;
    [flask, rec].forEach((b) => b?.el.querySelector('[data-part=liquid]')?.setAttribute('display', 'none'));
    if (therm) { const pos = V()['thermometer-position'], dy = pos === 'high' ? -22 : pos === 'liquid' ? 34 : 0; if (therm.dy !== dy) { therm.dy = dy; equip.update(therm); } }
    // connecting glassware
    const A = flask && toStage(flask, 70, 30), B = head && toStage(head, 45, 140), Cc = head && toStage(head, 125, 45), D = cond && toStage(cond, 10, 80), E = cond && toStage(cond, 150, 80), F = rec && toStage(rec, 80, 18);
    if (A && B) line(c, [A, B], 5, 'rgba(159,176,202,.55)');
    if (Cc && D) line(c, [Cc, { x: (Cc.x + D.x) / 2, y: Cc.y }, D], 5, 'rgba(159,176,202,.55)');
    if (E && F) line(c, [E, { x: F.x, y: E.y }, F], 5, 'rgba(159,176,202,.55)');
    // heater glow and flask
    if (heater && flask) { const I = m.started && !m.finished ? V()['heating-rate'] * (m.lab <= V()['experiment-duration'] * 60 ? 1 : 0) : 0; if (I > 0) { const g = toStage(heater, 80, 100), gr = c.createRadialGradient(g.x, g.y, 4, g.x, g.y, 60); gr.addColorStop(0, `rgba(212,20,90,${0.15 + I / 150})`); gr.addColorStop(1, 'rgba(212,20,90,0)'); c.fillStyle = gr; c.fillRect(g.x - 62, g.y - 40, 124, 90); } }
    if (flask) {
      const vol = (m.nE * MV_E + m.nW * MV_W), f = levelFill(poly(flask, FLASK), vol / CAP);
      if (f) {
        trace(c, f.poly); c.fillStyle = mixRGBA(0); c.fill();
        if (m.boiling) { c.save(); trace(c, f.poly); c.clip(); c.fillStyle = 'rgba(255,255,255,.75)'; const [x0, , x1, y1] = bbox(f.poly); for (let i = 0; i < 16; i++) { const [u, w] = SPECKS[i]; const yy = y1 - ((now * 30 + i * 7 + w * 40) % Math.max(1, y1 - f.level)); c.beginPath(); c.arc(x0 + u * (x1 - x0), yy, 1.8, 0, 6.3); c.fill(); } c.restore(); }
      }
    }
    // vapour along the path
    if (A && B && Cc && D && m.V > 0) {
      const path = [A, B, Cc, { x: (Cc.x + D.x) / 2, y: Cc.y }, D], n = Math.min(14, 3 + Math.round(m.V * 2500));
      c.fillStyle = 'rgba(230,238,249,.8)';
      for (let i = 0; i < n; i++) { const p = alongPath(path, (now * 0.45 + i / n) % 1); c.beginPath(); c.arc(p.x, p.y, 2.6, 0, 6.3); c.fill(); }
    }
    // cooling jacket
    if (cond) {
      const J = poly(cond, [[30, 62], [130, 62], [130, 98], [30, 98]]), fl = waterOn ? Math.min(1, V()['cooling-water-flow'] / 6) : 0;
      if (fl > 0) { trace(c, J); c.fillStyle = `rgba(32,196,216,${0.12 + 0.3 * fl})`; c.fill(); }
      const lab = toStage(cond, 80, 120); c.fillStyle = '#9FB0CA'; c.font = '11px Inter, sans-serif'; c.textAlign = 'center';
      c.fillText(V()['condenser-water-direction'] === 'wrong' ? 'water in at TOP' : 'water in at bottom', lab.x, lab.y + 22);
      if (m.V > 0 && E) { const out = (1 - m.eta); if (out > 0.05) { c.fillStyle = 'rgba(255,138,138,.7)'; for (let i = 0; i < 6; i++) { const ph = (now * 0.8 + i / 6) % 1; c.beginPath(); c.arc(E.x + 8 + Math.sin(i + now) * 6, E.y - ph * 40, 2 + ph * 3, 0, 6.3); c.fill(); } } }
    }
    // distillate stream and receiver
    let rl = null;
    if (rec) {
      const f = levelFill(poly(rec, RECV), distVol() / CAP);
      if (f) { trace(c, f.poly); c.fillStyle = mixRGBA(0); c.fill(); rl = f.level; } else rl = poly(rec, RECV)[3][1];
    }
    if (E && F && m.V > 0 && m.eta > 0.01) { c.strokeStyle = 'rgba(25,118,210,.85)'; c.lineWidth = 2.2; c.lineCap = 'round'; c.beginPath(); c.moveTo(F.x, E.y + 4); c.lineTo(F.x, rl ?? F.y + 40); c.stroke(); }
    if (therm) { const t = toStage(therm, 112, 70); c.fillStyle = '#20C4D8'; c.font = '600 13px ui-monospace, monospace'; c.textAlign = 'left'; c.fillText(`${m.Tr.toFixed(1)} °C`, t.x, t.y); }
  }
  function hintText() {
    if (!m?.started) return 'Check the thermometer position and the condenser water direction, then press Run.';
    if (m.finished) return 'Reset to try again.';
    if (!waterOn) return 'Start the cooling water before you heat: ethanol vapour is flammable.';
    if (V()['heating-rate'] === 0) return 'Raise the heating rate gradually, to about 30 to 50%.';
    if (m.esc > 0.002 && m.eta < 0.95) return 'Vapour is escaping. Lower the heating rate or raise the cooling flow.';
    if (!m.boiling) return 'Keep heating until the mixture boils and distillate appears.';
    return 'Collect the distillate slowly. Stop before the thermometer climbs towards 100 °C or the flask runs low.';
  }
  animation.addLayer(draw);
  let prev = store.get().status;
  store.subscribe((s) => { if (prev === 'setup' && s.status === 'running') start(); prev = s.status; updateUI(); });

  return {
    hint: () => hintText(),
    update,
    reset() { waterOn = false; wBtn.setAttribute('aria-pressed', 'false'); wBtn.textContent = 'Start cooling water'; m = build(); key = JSON.stringify(V(), ['initial-ethanol']); resultsHost._charts?.forEach((x) => x.destroy()); resultsHost.innerHTML = '<p class="hint">Results appear when you finish the experiment.</p>'; updateUI(); },
    measurements: [
      { id: 'lab', label: 'Lab time', get: () => (m ? formatClock(m.lab) : '00:00') },
      { id: 'pot', label: 'Pot temperature', unit: '°C', get: () => (m ? m.T.toFixed(1) : '22.0') },
      { id: 'th', label: 'Thermometer', unit: '°C', get: () => (m ? m.Tr.toFixed(1) : '22.0') },
      { id: 'dv', label: 'Distillate', unit: 'mL', get: () => (m ? distVol().toFixed(1) : '0') },
      { id: 'dp', label: 'Distillate ethanol', unit: '% v/v', get: () => (m && distVol() > 0.2 ? volPct(m.dE, m.dW).toFixed(1) : '–') },
      { id: 'pp', label: 'Pot ethanol', unit: '% v/v', get: () => (m ? potPct().toFixed(1) : '0') },
      { id: 'eta', label: 'Condensing', unit: '%', get: () => (m && m.V > 0 ? (m.eta * 100).toFixed(0) : '–') },
      { id: 'tout', label: 'Cooling water out', unit: '°C', get: () => (m ? m.Tout.toFixed(1) : '20.0') },
    ],
    getState: () => m,
  };
}
