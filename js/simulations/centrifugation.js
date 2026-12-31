import { sizeGrid, rcf } from '../utils/calculations.js';
import { formatClock } from '../core/measurement-manager.js';
import { renderResults } from '../core/results-manager.js';
import { toStage } from '../utils/drawing.js';

const SAMPLES = { // median diameter (µm), particle density (kg/m³): typical values
  yeast: { name: 'Yeast cells', d: 5, rho: 1110 },
  bacteria: { name: 'Bacteria', d: 1, rho: 1100 },
  clay: { name: 'Fine clay', d: 0.5, rho: 2600 },
  silt: { name: 'Silt', d: 20, rho: 2650 },
};
const MU = 8.9e-4, RHO_F = 998, CONC = 5;               // Pa·s, kg/m³, g/L
const TUBE_G = 13.5, TUBE_AREA = 1.77, ACCEL = 400, DECEL = 250, BRAKE = 600, TOL = 0.15; // g, cm², rpm/s, g
const POS = [0, 1, 2, 3, 4, 5].map((i) => -Math.PI / 2 + (i * Math.PI) / 3);

export function createSimulation(ctx) {
  const { root, store, equip, log, engine, animation, sideHost, resultsHost } = ctx;
  const V = () => store.get().variables;
  let lastUi = 0; // update the side panel about 8 times a second, not every frame
  const uiTick = () => { const n = performance.now(); if (n - lastUi > 120) { lastUi = n; updateUI(); } };
  const inst = (slot) => equip.get(store.get().placed[slot]);
  let m = null, key = '', lidClosed = false, phi = 0;
  const vols = { A: 10.0, B: 9.2 }, pos = { A: 1, B: 2 };
  const smp = () => SAMPLES[V().sample];
  const mass = (t) => TUBE_G + vols[t];
  const unbalance = () => { const a = POS[pos.A - 1], b = POS[pos.B - 1]; return Math.hypot(mass('A') * Math.cos(a) + mass('B') * Math.cos(b), mass('A') * Math.sin(a) + mass('B') * Math.sin(b)); };
  const once = (k, type, msg) => { if (m && !m.flags[k]) { m.flags[k] = true; log(type, msg); } };

  function build() {
    const sm = smp(), R = V()['rotor-radius'];
    return { started: false, finished: false, lab: 0, phase: 'idle', rpm: 0, W: 0, hold: 0, grid: sizeGrid(sm.d), R, flags: {}, tries: 0, early: false, ser: { rpm: [], pel: [] }, last: -1, outcome: null, maxRpm: 0 };
  }
  // fraction of mass pelleted in one tube after ∫ω² dt = W (swing-out rotor, uniform start, Stokes drag)
  function pelleted(W, vol) {
    const sm = smp(), rb = m.R, L = vol / TUBE_AREA, rmin = Math.max(0.5, rb - L);
    return m.grid.reduce((a, g) => {
      const K = ((sm.rho - RHO_F) * (g.d * 1e-6) ** 2 / (18 * MU)) * W, rb_e = rb * Math.exp(-K);
      const f = rb_e <= rmin ? 1 : (rb - rb_e) / (rb - rmin);
      return a + g.w * f;
    }, 0);
  }
  const pelAvg = () => (pelleted(m.W, vols.A) + pelleted(m.W, vols.B)) / 2;
  const w2 = (rpm) => ((rpm * 2 * Math.PI) / 60) ** 2;

  // ---------- panel ----------
  const panel = document.createElement('section');
  panel.className = 'panel pour-panel';
  panel.innerHTML = `<h3>Centrifuge</h3><p class="hint" data-hint></p>
    <div class="tube-row"><span>Tube A</span><button type="button" class="btn btn-secondary btn-sm" data-adj="A-">−0.1 mL</button><output data-vol="A" class="num"></output><button type="button" class="btn btn-secondary btn-sm" data-adj="A+">+0.1 mL</button></div>
    <div class="tube-row"><span>Tube B</span><button type="button" class="btn btn-secondary btn-sm" data-adj="B-">−0.1 mL</button><output data-vol="B" class="num"></output><button type="button" class="btn btn-secondary btn-sm" data-adj="B+">+0.1 mL</button></div>
    <button type="button" class="btn btn-secondary btn-sm" data-weigh>Weigh the tubes</button><p class="gauge-text" data-mass></p>
    <div class="control"><label for="posA">Tube A rotor position</label><select id="posA" data-pos="A">${[1, 2, 3, 4, 5, 6].map((n) => `<option>${n}</option>`).join('')}</select></div>
    <div class="control"><label for="posB">Tube B rotor position</label><select id="posB" data-pos="B">${[1, 2, 3, 4, 5, 6].map((n) => `<option ${n === 2 ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <button type="button" class="btn btn-primary" data-lid aria-pressed="false">Close the lid</button>
    <p class="gauge-text" data-state></p>
    <button type="button" class="btn btn-secondary btn-sm" data-stop>Brake (stop early)</button>
    <button type="button" class="btn btn-primary btn-sm" data-open>Open the lid and examine</button>`;
  sideHost.prepend(panel);
  const q = (s) => panel.querySelector(s);
  const setVol = () => { q('[data-vol=A]').textContent = `${vols.A.toFixed(1)} mL`; q('[data-vol=B]').textContent = `${vols.B.toFixed(1)} mL`; };
  panel.addEventListener('click', (e) => {
    const a = e.target.closest('[data-adj]');
    if (a && store.get().status === 'setup') {
      if (!inst('pipette')) { log('warn', 'Fit the pipette first (it adjusts the sample volumes).'); return; }
      const t = a.dataset.adj[0], d = a.dataset.adj[1] === '+' ? 0.1 : -0.1;
      vols[t] = Math.max(1, Math.min(14, Math.round((vols[t] + d) * 10) / 10)); setVol(); updateUI();
    }
  });
  q('[data-weigh]').addEventListener('click', () => {
    if (!inst('balance')) { log('warn', 'Fit the balance first.'); return; }
    const msg = `Tube A ${mass('A').toFixed(2)} g, tube B ${mass('B').toFixed(2)} g (difference ${Math.abs(mass('A') - mass('B')).toFixed(2)} g).`;
    q('[data-mass]').textContent = msg; log('info', `Weighed: ${msg}`);
  });
  panel.addEventListener('change', (e) => { const s = e.target.closest('[data-pos]'); if (s) { pos[s.dataset.pos] = Number(s.value); updateUI(); } });
  q('[data-lid]').addEventListener('click', () => {
    if (store.get().status !== 'setup') return;
    lidClosed = !lidClosed; q('[data-lid]').setAttribute('aria-pressed', String(lidClosed)); q('[data-lid]').textContent = lidClosed ? 'Open the lid' : 'Close the lid';
    log('info', lidClosed ? 'Lid closed.' : 'Lid opened.'); updateUI();
  });
  q('[data-stop]').addEventListener('click', () => { if (m?.started && (m.phase === 'ramp' || m.phase === 'hold')) { m.phase = 'decel'; m.early = true; m.brake = true; log('warn', 'Brake applied: the run ends early.'); } });
  q('[data-open]').addEventListener('click', () => {
    if (!m?.started || m.finished) return;
    if (m.rpm > 0) { m.tries++; log('error', `Interlock: the lid cannot be opened while the rotor is turning (${Math.round(m.rpm)} rpm). Wait until it has stopped completely.`); return; }
    finish();
  });

  function issues() {
    const out = [], u = unbalance();
    if (!lidClosed) out.push('Close the lid before starting. The motor will not run with the lid open.');
    if (pos.A === pos.B) out.push('Both tubes are in the same rotor position. Put each tube in its own position.');
    if (u > TOL) out.push(`The rotor is unbalanced by ${u.toFixed(2)} g (limit ${TOL} g). ${Math.abs(mass('A') - mass('B')) > 0.1 ? `The tubes differ in mass by ${Math.abs(mass('A') - mass('B')).toFixed(2)} g: use the pipette to match them. ` : ''}${(((pos.A - pos.B) % 6) + 6) % 6 !== 3 ? 'Tubes must sit opposite each other (positions three apart).' : ''}`);
    return out;
  }

  function updateUI() {
    if (!m) return;
    const s = store.get().status;
    setVol();
    q('[data-lid]').disabled = s !== 'setup';
    panel.querySelectorAll('[data-adj],[data-pos],[data-weigh]').forEach((b) => { b.disabled = s !== 'setup'; });
    q('[data-stop]').disabled = !(m.started && !m.finished && (m.phase === 'ramp' || m.phase === 'hold'));
    q('[data-open]').disabled = !(m.started && !m.finished);
    const u = unbalance();
    q('[data-state]').textContent = !m.started ? `Imbalance ${u.toFixed(2)} g (limit ${TOL} g) · lid ${lidClosed ? 'closed' : 'open'}`
      : m.finished ? 'Finished.' : m.rpm > 0 ? `Lid LOCKED · ${Math.round(m.rpm)} rpm · ${rcf(m.R, m.rpm).toFixed(0)} × g` : 'Rotor stopped: the lid is unlocked.';
    q('[data-hint]').textContent = m.finished ? 'Reset to run again.' : s === 'setup'
      ? 'Match the tube masses, put them opposite each other, close the lid, set the speed and time, then press Run.'
      : m.phase === 'stopped' ? 'The rotor has stopped. Open the lid and examine the tubes.' : 'Spinning. You cannot open the lid until the rotor has stopped.';
  }

  // ---------- model ----------
  function step(h) {
    const v = V(), target = v.speed;
    m.lab += h;
    if (m.phase === 'ramp') { m.rpm = Math.min(target, m.rpm + ACCEL * h); if (m.rpm >= target) { m.phase = 'hold'; log('info', `Full speed: ${target} rpm = ${rcf(m.R, target).toFixed(0)} × g.`); } }
    else if (m.phase === 'hold') { m.hold += h; if (m.hold >= v.duration * 60) { m.phase = 'decel'; log('info', 'The set time is up: the rotor is slowing down.'); } }
    else if (m.phase === 'decel') { m.rpm = Math.max(0, m.rpm - (m.brake ? BRAKE : DECEL) * h); if (m.rpm <= 0) { m.phase = 'stopped'; log('ok', 'The rotor has stopped completely. The lid interlock has released.'); } }
    m.maxRpm = Math.max(m.maxRpm, m.rpm);
    m.W += w2(m.rpm) * h;
  }
  function update(dt) {
    if (!m?.started || m.finished || m.phase === 'stopped') { if (m?.phase === 'stopped') updateUI(); return; }
    let left = dt * V()['simulation-speed'];
    while (left > 1e-9 && m.phase !== 'stopped') { const h = Math.min(left, 0.5); left -= h; step(h); }
    if (m.lab - m.last >= 2) { m.ser.rpm.push({ x: m.lab, y: m.rpm }); m.ser.pel.push({ x: m.lab, y: pelAvg() * 100 }); m.last = m.lab; }
    uiTick();
  }
  function start() { m = Object.assign(m ?? build(), { started: true, phase: 'ramp', R: V()['rotor-radius'] }); log('ok', `Spinning ${smp().name.toLowerCase()} at ${V().speed} rpm for ${V().duration} min (RCF ${rcf(m.R, V().speed).toFixed(0)} × g).`); updateUI(); }

  function wNeeded(frac) { let lo = 0, hi = 1e12; for (let i = 0; i < 80; i++) { const mid = Math.sqrt(Math.max(lo, 1) * hi); if (pelAvg2(mid) >= frac) hi = mid; else lo = mid; } return hi; }
  const pelAvg2 = (W) => (pelleted(W, vols.A) + pelleted(W, vols.B)) / 2;

  async function finish() {
    m.finished = true; engine.complete();
    const sm = smp(), v = V(), pel = pelAvg() * 100, R = m.R, tubeMass = (CONC * ((vols.A + vols.B) / 2)) / 1000, pelMass = (pel / 100) * tubeMass;
    const g = rcf(R, v.speed), supernatant = Math.max(0, CONC * (1 - pel / 100)), phiPack = 0.4 + 0.25 * (1 - Math.exp(-g / 2000));
    const pelVolMl = (pelMass / (sm.rho / 1000)) / phiPack;
    const w99 = wNeeded(0.99), t99 = w99 / w2(v.speed) / 60, needRpm = Math.round(v.speed * Math.sqrt(w99 / Math.max(m.W, 1)));
    const medK = ((sm.rho - RHO_F) * (sm.d * 1e-6) ** 2 / (18 * MU)), L = vols.A / TUBE_AREA, rmin = Math.max(0.5, R - L), tMed = Math.log(R / rmin) / (medK * w2(v.speed));
    const d = [];
    if (pel >= 99) d.push(`Nearly all the particles (${pel.toFixed(1)}%) were pelleted, and the supernatant is clear. The median ${sm.name.toLowerCase()} particle needs about ${tMed.toFixed(0)} s at this speed to cross the tube.`);
    else d.push(`Only ${pel.toFixed(1)}% of the particles were pelleted: the supernatant is still cloudy (${supernatant.toFixed(2)} g/L). The particles are small (${sm.d} µm) and settle slowly. Spin ${t99.toFixed(1)} min at this speed for 99%, or about ${needRpm} rpm for the time you used. RCF grows with the square of the speed, so doubling the speed cuts the time by four.`);
    if (g < 500) d.push(`At ${g.toFixed(0)} × g the pellet is soft and easily disturbed when you pour off the supernatant. Use a pipette rather than decanting.`);
    if (g > 10000 && sm.d >= 5) d.push(`${g.toFixed(0)} × g is far more than needed for ${sm.name.toLowerCase()}. Fragile cells can be damaged by very high forces.`);
    if (m.tries) d.push(`You tried to open the lid ${m.tries} time${m.tries > 1 ? 's' : ''} while the rotor was turning. The interlock stopped you: that protects you from the spinning rotor.`);
    if (m.early) d.push('You stopped the run early with the brake.');
    if (sm.d < 1) d.push('At sizes below about 1 µm diffusion (Brownian motion) works against sedimentation, which this model ignores, so real pelleting of such particles is harder than shown.');
    m.outcome = { pel };
    log('ok', 'Centrifugation finished. Results are below.');
    const curve = []; for (let r = 0; r <= 15000; r += 500) curve.push({ x: r, y: rcf(R, r) });
    const F = [];
    if (m.tries) F.push({ cat: 'safety', pts: Math.min(6, 3 * m.tries), text: `You tried to open the lid ${m.tries} time${m.tries > 1 ? 's' : ''} while the rotor was turning.` });
    if (m.early) F.push({ cat: 'procedure', pts: 3, text: 'You stopped the run early with the brake.' });
    if (pel < 95) F.push({ cat: 'variables', pts: 6, text: `The speed and time were not enough: only ${pel.toFixed(0)}% of the particles were pelleted.` });
    if (v.speed > 12000 && sm.d >= 5) F.push({ cat: 'variables', pts: 3, text: 'The speed was far higher than these cells need.' });
    const assessment = { faults: F, outcome: pel / 100, metrics: { pelletedPct: pel, speed: v.speed, minutes: v.duration, rcf: g, interlockTries: m.tries }, summary: `${pel.toFixed(1)}% of the particles pelleted` };
    await renderResults(resultsHost, root, {
      rows: [
        { label: 'Sample', value: sm.name, note: `${sm.d} µm, ${sm.rho} kg/m³, ${CONC} g/L` },
        { label: 'Speed and RCF', value: `${v.speed} rpm`, note: `RCF = 1.118×10⁻⁵ × ${R} × ${v.speed}² = ${g.toFixed(0)} × g` },
        { label: 'Time at full speed', value: `${m.hold >= 60 ? `${(m.hold / 60).toFixed(1)} min` : `${m.hold.toFixed(0)} s`}`, note: `peak ${Math.round(m.maxRpm)} rpm` },
        { label: 'Particles pelleted', value: `${pel.toFixed(1)} %`, note: 'by mass' },
        { label: 'Supernatant solids', value: `${supernatant.toFixed(2)} g/L`, note: `from ${CONC} g/L` },
        { label: 'Pellet volume', value: `${(pelVolMl * 1000).toFixed(0)} µL`, note: `${(pelMass * 1000).toFixed(1)} mg of solids per tube; packing ${(phiPack * 100).toFixed(0)}%` },
        { label: 'Median particle crossing time', value: `${tMed.toFixed(0)} s`, note: 'at full speed' },
        { label: 'Balance', value: `${unbalance().toFixed(2)} g`, note: `tubes ${mass('A').toFixed(2)} g and ${mass('B').toFixed(2)} g at positions ${pos.A} and ${pos.B}` },
      ],
      diagnosis: d,
      charts: [
        { title: 'Rotor speed against time', xLabel: 'Lab time (s)', yLabel: 'Speed (rpm)', color: '#1976D2', data: m.ser.rpm },
        { title: 'Particles pelleted against time', xLabel: 'Lab time (s)', yLabel: 'Pelleted (%)', color: '#D4145A', data: m.ser.pel },
        { title: `Relative centrifugal force against speed (r = ${R} cm)`, xLabel: 'Speed (rpm)', yLabel: 'RCF (× g)', color: '#0E8FA0', data: curve },
      ],
    });
    await ctx.assess?.(assessment);
    updateUI();
  }

  // ---------- drawing ----------
  function draw(c, W, H, dt) {
    const cent = inst('centrifuge');
    const sig = JSON.stringify(V(), ['sample', 'rotor-radius']);
    if (!m || (!m.started && !m.finished && sig !== key)) { m = build(); key = sig; }
    ['tubeA', 'tubeB'].forEach((s) => { const t = inst(s); if (t) t.el.style.opacity = m.started && !m.finished ? '0.3' : '1'; });
    if (!cent) return;
    const cx = cent.x, cy = cent.y - 160, Rv = 54, now = animation.reducedMotion ? 0 : 1;
    phi += now * (Math.min(m.rpm, 6000) / 6000) * 7 * dt;
    // rotor
    c.strokeStyle = 'rgba(159,176,202,.5)'; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, Rv + 6, 0, 6.3); c.stroke();
    c.fillStyle = 'rgba(16,27,45,.6)'; c.fill();
    for (let i = 0; i < 6; i++) { const a = POS[i] + phi; c.fillStyle = 'rgba(159,176,202,.5)'; c.font = '10px Inter, sans-serif'; c.textAlign = 'center'; c.fillText(String(i + 1), cx + (Rv + 15) * Math.cos(a), cy + (Rv + 15) * Math.sin(a) + 3); }
    const sm = smp(), idx = m.grid.map((g) => g.w); let cum = 0; const cumw = idx.map((w) => (cum += w));
    const classOf = (qv) => cumw.findIndex((x) => x >= qv);
    ['A', 'B'].forEach((t) => {
      const a = POS[pos[t] - 1] + phi, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux, r0 = 14, r1 = Rv;
      const vol = vols[t], rb = m.R, rmin = Math.max(0.5, rb - vol / TUBE_AREA), pf = pelleted(m.W, vol);
      const rem = 1 - pf;
      c.lineWidth = 9; c.lineCap = 'round'; c.strokeStyle = `rgba(200,164,107,${0.12 + 0.5 * rem})`; c.beginPath(); c.moveTo(cx + ux * r0, cy + uy * r0); c.lineTo(cx + ux * r1, cy + uy * r1); c.stroke();
      c.lineWidth = 1.5; c.strokeStyle = 'rgba(230,238,249,.8)'; c.beginPath(); c.moveTo(cx + ux * r0 + px * 5, cy + uy * r0 + py * 5); c.lineTo(cx + ux * r1 + px * 5, cy + uy * r1 + py * 5); c.moveTo(cx + ux * r0 - px * 5, cy + uy * r0 - py * 5); c.lineTo(cx + ux * r1 - px * 5, cy + uy * r1 - py * 5); c.stroke();
      // particles
      for (let k = 0; k < 28; k++) {
        const u = (k + 0.5) / 28, cls = classOf((k * 0.618) % 1), g = m.grid[Math.max(0, cls)];
        const K = (((sm.rho - RHO_F) * (g.d * 1e-6) ** 2) / (18 * MU)) * m.W, r0p = rmin + u * (rb - rmin), rr = Math.min(rb, r0p * Math.exp(K)), p = (rr - rmin) / (rb - rmin), rad = r0 + p * (r1 - r0 - 2), off = (((k * 7) % 5) - 2) * 1.3;
        c.fillStyle = rr >= rb ? '#8A6A3A' : 'rgba(110,80,40,.9)'; c.beginPath(); c.arc(cx + ux * rad + px * off, cy + uy * rad + py * off, 1.4, 0, 6.3); c.fill();
      }
      if (pf > 0.01) { c.lineWidth = 9; c.strokeStyle = '#8A6A3A'; c.beginPath(); c.moveTo(cx + ux * (r1 - 2 - 7 * pf), cy + uy * (r1 - 2 - 7 * pf)); c.lineTo(cx + ux * (r1 - 1), cy + uy * (r1 - 1)); c.stroke(); }
    });
    c.fillStyle = 'rgba(32,196,216,.9)'; c.beginPath(); c.arc(cx, cy, 4, 0, 6.3); c.fill();
    // LED and labels
    const led = toStage(cent, 125, 75); c.fillStyle = m.started && m.rpm > 0 ? '#DC4545' : lidClosed ? '#E5A329' : '#16A36A'; c.beginPath(); c.arc(led.x, led.y, 5, 0, 6.3); c.fill();
    c.fillStyle = '#9FB0CA'; c.font = '11px Inter, sans-serif'; c.textAlign = 'center';
    c.fillText(m.started && m.rpm > 0 ? 'LID LOCKED' : lidClosed ? 'lid closed' : 'lid open', led.x, led.y - 10);
    c.fillText(`rotor view · r = ${m.R} cm`, cx, cy - Rv - 14);
    if (m.started) { c.fillStyle = '#20C4D8'; c.font = '600 13px ui-monospace, monospace'; c.fillText(`${Math.round(m.rpm)} rpm · ${rcf(m.R, m.rpm).toFixed(0)} × g`, cx, cy + Rv + 32); }
  }
  function hintText() {
    if (!m?.started) { const i = issues(); return i.length ? `${i[0]} Use the balance and pipette to match the tubes.` : 'Everything is ready. Check the speed and time, then press Run.'; }
    if (m.finished) return 'Reset to try again.';
    if (m.rpm > 0) return 'The rotor is turning. Wait: the lid is locked until it stops.';
    return 'The rotor has stopped. Open the lid and examine the pellet.';
  }
  animation.addLayer(draw);
  let prev = store.get().status;
  store.subscribe((s) => { if (prev === 'setup' && s.status === 'running') start(); prev = s.status; updateUI(); });
  setVol();

  return {
    hint: () => hintText(),
    preflight: issues,
    update,
    reset() { lidClosed = false; vols.A = 10.0; vols.B = 9.2; pos.A = 1; pos.B = 2; q('[data-pos=A]').value = '1'; q('[data-pos=B]').value = '2'; q('[data-lid]').setAttribute('aria-pressed', 'false'); q('[data-lid]').textContent = 'Close the lid'; q('[data-mass]').textContent = ''; m = build(); key = JSON.stringify(V(), ['sample', 'rotor-radius']); ['tubeA', 'tubeB'].forEach((s) => { const t = inst(s); if (t) t.el.style.opacity = '1'; }); resultsHost._charts?.forEach((x) => x.destroy()); resultsHost.innerHTML = '<p class="hint">Results appear when you finish the experiment.</p>'; updateUI(); },
    measurements: [
      { id: 'lab', label: 'Lab time', get: () => (m ? formatClock(m.lab) : '00:00') },
      { id: 'rpm', label: 'Rotor speed', unit: 'rpm', get: () => (m ? Math.round(m.rpm) : 0) },
      { id: 'rcf', label: 'RCF', unit: '× g', get: () => (m ? rcf(m.started ? m.R : V()['rotor-radius'], m.started ? m.rpm : V().speed).toFixed(0) : '0') },
      { id: 'left', label: 'Time left at speed', unit: 's', get: () => (m?.started && m.phase !== 'stopped' ? Math.max(0, V().duration * 60 - m.hold).toFixed(0) : '–') },
      { id: 'pel', label: 'Particles pelleted', unit: '%', get: () => (m ? (pelAvg() * 100).toFixed(1) : '0') },
      { id: 'sup', label: 'Supernatant solids', unit: 'g/L', get: () => (m ? Math.max(0, CONC * (1 - pelAvg())).toFixed(2) : '5.00') },
      { id: 'unb', label: 'Imbalance', unit: 'g', get: () => unbalance().toFixed(2) },
      { id: 'lid', label: 'Lid', get: () => (m?.started && m.rpm > 0 ? 'locked' : lidClosed ? 'closed' : 'open') },
    ],
    getState: () => m,
  };
}
