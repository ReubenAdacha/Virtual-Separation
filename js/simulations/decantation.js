import { SAND_CONC, BULK_DENSITY, sizeGrid, terminalVelocity, stokesVelocity, reynolds, hinderedFactor, LIQUIDS } from '../utils/calculations.js';
import { formatClock } from '../core/measurement-manager.js';
import { renderResults } from '../core/results-manager.js';
import { BEAKER, BEAKER_CAP, SAND, SPECKS, toStage, poly, levelFill, trace, bbox, mixRGBA, rotateArt } from '../utils/drawing.js';

const AREA = 36;          // cm², cross-section of the 250 mL beaker (assumed)
const REP = [8, 20, 32];  // grid indices drawn as small, median and large grains

/** Distance (art px, after tilt) by which the liquid surface sits above the pouring lip. > 0 means liquid is spilling. */
function lipMargin(tilt, vol) {
  const pts = BEAKER.map(([x, y]) => rotateArt(x, y, tilt));
  const f = levelFill(pts, vol / BEAKER_CAP);
  if (!f) return -99;
  const lip = rotateArt(118, 30, tilt);
  return lip[1] - f.level;
}

export function createSimulation(ctx) {
  const { root, store, equip, log, engine, animation, sideHost, resultsHost } = ctx;
  const V = () => store.get().variables;
  let lastUi = 0; // update the side panel about 8 times a second, not every frame
  const uiTick = () => { const n = performance.now(); if (n - lastUi > 120) { lastUi = n; updateUI(); } };
  const inst = (slot) => equip.get(store.get().placed[slot]);
  let m = null, key = '', stirTried = false;
  const once = (k, type, msg) => { if (m && !m.flags[k]) { m.flags[k] = true; log(type, msg); } };

  function build() {
    const v = V(), liq = LIQUIDS[v.liquid], d = v['particle-diameter'] / 1000, rho = v['particle-density'];
    const v0 = v['mixture-volume'], grid = sizeGrid(d * 1e6);
    const phi = (SAND_CONC / (rho / 1000));
    const hf = hinderedFactor(phi);
    const vel = grid.map((g) => terminalVelocity(g.d * 1e-6, rho, liq.rho, liq.mu) * hf * 100); // cm/s
    const total = v0 * SAND_CONC;
    const H = v0 / AREA;
    return { started: false, finished: false, t: 0, lab: 0, v0, H, D: 0, grid, vel, liq, rho, d, total,
      c: grid.map((g) => (total * g.w) / (AREA * H)), f: grid.map(() => 0), sed: grid.map(() => 0),
      decVol: 0, decSand: 0, resusp: 0, q: 0, pouring: false, firstPourT: null, firstPourTurb: null, margin: -99, stirs: 0, flags: {},
      ser: { settled: [], turb: [] }, last: -1, outcome: null };
  }
  const sedMass = () => m.sed.reduce((a, b) => a + b, 0);
  const suspMass = () => m.grid.reduce((a, _, i) => a + m.c[i] * AREA * Math.max(0, m.H - Math.max(m.f[i], m.D)), 0);
  /** Mean sand concentration (g/L) in the top 80% of the liquid: what a decant would pour. */
const surfaceTurb = () => {
  const z0 = m.D, z1 = m.D + 0.8 * (m.H - m.D);
  if (z1 - z0 < 1e-9) return 0;
  return m.grid.reduce((a, _, i) => a + m.c[i] * Math.max(0, z1 - Math.max(m.f[i], z0)) / (z1 - z0), 0) * 1000;
};
  const liquidVol = () => Math.max(0, AREA * (m.H - m.D));
  const settledPct = () => (m.total > 0 ? (sedMass() / m.total) * 100 : 0);

  // ---------- panel ----------
  const panel = document.createElement('section');
  panel.className = 'panel pour-panel';
  panel.innerHTML = `<h3>Decanting</h3><p class="hint" data-hint></p>
    <button type="button" class="btn btn-secondary btn-sm" data-stir>Stir with glass rod</button>
    <button type="button" class="btn btn-primary pour-btn" aria-pressed="false">Hold to decant</button>
    <p class="gauge-text" data-state></p>
    <button type="button" class="btn btn-secondary btn-sm" data-finish>Finish and see results</button>`;
  sideHost.prepend(panel);
  const btn = panel.querySelector('.pour-btn'), stirBtn = panel.querySelector('[data-stir]'), finBtn = panel.querySelector('[data-finish]');
  let holding = false;

  function setPouring(on) {
    const s = store.get().status;
    if (on && !(s === 'running' && m.started && !m.finished)) { if (s === 'setup') log('info', 'Press Run first. The mixture starts well stirred and begins to settle.'); return; }
    if (m.pouring === on) return;
    m.pouring = on;
    btn.setAttribute('aria-pressed', String(on));
    if (on && m.firstPourT == null) { m.firstPourT = m.t; m.firstPourTurb = surfaceTurb(); log('info', `Decanting started after ${Math.round(m.t)} s of settling.`); }
  }
  btn.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); holding = true; btn.setPointerCapture(e.pointerId); setPouring(true); });
  const release = () => { if (holding) { holding = false; setPouring(false); } };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => btn.addEventListener(t, release));
  btn.addEventListener('click', (e) => { if (e.detail === 0) setPouring(!m.pouring); });
  finBtn.addEventListener('click', () => finish());
  stirBtn.addEventListener('click', () => {
    if (!inst('rod')) { log('warn', 'Fit the glass rod first (optional slot) to stir the mixture.'); return; }
    if (m.pouring) return;
    m.grid.forEach((_, i) => { const mass = m.sed[i] + m.c[i] * AREA * Math.max(0, m.H - Math.max(m.f[i], m.D)); const col = AREA * (m.H - m.D); m.c[i] = col > 0 ? mass / col : 0; m.f[i] = m.D; m.sed[i] = 0; });
    m.t = 0; m.stirs += 1; m.flags.cloudy = false;
    log('info', 'Stirred: the sediment is back in suspension and settling starts again from zero.');
  });

  function updateUI() {
    if (!m) return;
    const s = store.get().status, active = s === 'running' && m.started && !m.finished;
    btn.disabled = !active || liquidVol() <= 0.5;
    stirBtn.disabled = !active;
    finBtn.disabled = !(m.started && !m.finished && (s === 'running' || s === 'paused'));
    const tilt = inst('mixture')?.tilt || 0;
    panel.querySelector('[data-state]').textContent = active && m.pouring
      ? (m.q >= 0.05 ? 'Liquid is flowing over the lip.' : 'Flow has almost stopped: raise the pouring angle.')
      : `Cloudiness ${surfaceTurb().toFixed(1)} g/L · settled ${settledPct().toFixed(0)}%`;
    panel.querySelector('[data-hint]').textContent = m.finished ? 'Finished. Reset to run again.' : s === 'setup'
      ? 'Set the variables, then press Run. Wait, watch the liquid clear, then decant slowly.'
      : 'Wait for the cloudiness reading to fall. Hold to decant, and raise the angle as the level falls. Stop before the sediment.';
  }

  // ---------- model ----------
  function step(h) {
    m.t += h; m.lab += h;
    for (let i = 0; i < m.grid.length; i++) { // settling
      const top = Math.max(m.f[i], m.D);
      if (top < m.H && m.c[i] > 0) {
        const adv = Math.min(m.vel[i] * h, m.H - top);
        m.sed[i] += m.c[i] * AREA * adv;
        m.f[i] = Math.max(m.f[i] + m.vel[i] * h, m.D);
      }
      if (m.f[i] > m.H) m.f[i] = m.H;
    }
    m.q = 0;
    const mixI = inst('mixture');
    m.margin = mixI ? lipMargin(mixI.tilt || 0, liquidVol()) : -99;
    if (m.pouring && liquidVol() > 0.2 && m.margin > 0) {
      const rate = V()['pouring-speed'], angle = V()['pouring-angle'];
      const dV = Math.min(rate * Math.min(1, m.margin / 2) * h, liquidVol() - 0.2);
      if (dV > 0) {
        m.q = dV / h;
        const D2 = m.D + dV / AREA;
        let sand = 0;
        for (let i = 0; i < m.grid.length; i++) { sand += m.c[i] * AREA * Math.max(0, D2 - Math.max(m.f[i], m.D)); m.f[i] = Math.max(m.f[i], D2); }
        m.D = D2; m.decVol += dV; m.decSand += sand;
        const hrem = m.H - m.D, phiD = (rate / 10) * (angle / 45);
        if (hrem < 0.3 && phiD > 1) {
          const frac = Math.min(0.5, 0.25 * (phiD - 1) * (dV / (AREA * 0.3)));
          const dm = m.sed.reduce((a, b) => a + b, 0) * frac;
          if (dm > 0) { m.sed = m.sed.map((x) => x * (1 - frac)); m.decSand += dm; m.resusp += dm; once('resus', 'error', 'Pouring too fast at a steep angle near the bottom is stirring the sediment into the stream.'); }
        }
      }
    }
    if (m.pouring && m.q < 0.05 && liquidVol() > 0.5) once('lip', 'info', 'The liquid has dropped to the lip at this angle. Raise the pouring angle to keep decanting.');
    if (m.q >= 0.05) m.flags.lip = false;
    if (liquidVol() <= 0.5 && m.pouring) { setPouring(false); log('warn', 'Almost no liquid left above the sediment. Stop here.'); }
    const turb = surfaceTurb();
    if (m.t < 3 * 60 && turb > 2 && !m.flags.cloudy && m.t > 5) { /* clarity narration */ }
  }

  function update(dt) {
    if (!m?.started || m.finished) return;
    let left = dt * V()['simulation-speed'];
    while (left > 1e-9) { const h = Math.min(left, 0.25); step(h); left -= h; }
    const turb = surfaceTurb();
    if (m.t > 1 && turb < 0.5) once('clear', 'ok', 'The liquid is now clear enough to decant.');
    if (m.lab - m.last >= 1) { m.ser.settled.push({ x: m.lab, y: settledPct() }); m.ser.turb.push({ x: m.lab, y: turb }); m.last = m.lab; }
    uiTick();
  }

  function start() {
    m = Object.assign(build(), { started: true });
    const medV = m.vel[20] * 10, re = reynolds(medV / 1000, m.d, m.liq.rho, m.liq.mu);
    log('ok', `Mixture ready: ${m.v0} mL of ${m.liq.name.toLowerCase()} with ${m.total.toFixed(1)} g sand, median grain ${(m.d * 1000).toFixed(3)} mm.`);
    log('info', `Median grain settles at about ${medV.toFixed(2)} mm/s (Reynolds number ${re.toFixed(2)}). The full depth is ${(m.H * 10).toFixed(0)} mm.`);
    updateUI();
  }

  async function finish() {
    if (!m?.started || m.finished) return;
    m.finished = true; setPouring(false);
    engine.complete();
    const sed = sedMass(), susp = suspMass(), left = m.total - m.decSand;
    const eff = ((m.total - m.decSand) / m.total) * 100;
    const medV = m.vel[20] / 100, st = stokesVelocity(m.d, m.rho, m.liq.rho, m.liq.mu), re = reynolds(medV, m.d, m.liq.rho, m.liq.mu);
    const tClear = (m.H / m.vel[20]);
    const conc = m.decVol > 0.5 ? (m.decSand / m.decVol) * 1000 : 0;
    const diag = [];
    if (m.firstPourT != null && m.firstPourT < tClear * 0.6 && m.decSand - m.resusp > 0.05) diag.push(`You decanted after ${Math.round(m.firstPourT)} s, but the median grain needs about ${Math.round(tClear)} s to fall the full depth. The grains still suspended near the top were poured away with the liquid.`);
    if (m.resusp > 0.02) diag.push(`${m.resusp.toFixed(2)} g of settled sand was stirred back up because you poured fast at a steep angle with little liquid left. Slow down and stop earlier.`);
    if (m.liq.mu > 0.005) diag.push(`The ${m.liq.name.toLowerCase()} is far more viscous than water, which slows settling in proportion (Stokes: v ∝ 1/μ), so you must wait much longer.`);
    if (re > 1) diag.push(`The median grain's Reynolds number is ${re.toFixed(1)}, above 1, so Stokes' law would over-predict its speed (${(st * 1000).toFixed(1)} mm/s vs the drag-corrected ${(medV * 1000).toFixed(1)} mm/s). Ruby LabX used the corrected value.`);
    if (m.firstPourT == null) diag.push('You did not decant any liquid.');
    if (!diag.length) diag.push('Good decantation: you waited long enough for the grains to settle, then poured slowly and stopped before the sediment.');
    m.outcome = { eff, conc, decVol: m.decVol };
    log('ok', 'Decantation finished. Results are below.');
    const vv = V(), F = [], recPct = m.v0 > 0 ? (m.decVol / m.v0) * 100 : 0;
    if (m.firstPourT == null) F.push({ cat: 'procedure', pts: 12, text: 'You did not decant any liquid.' });
    if (m.firstPourT != null && m.firstPourT < tClear * 0.6 && m.decSand - m.resusp > 0.05) F.push({ cat: 'procedure', pts: 6, text: 'You decanted before the grains had settled.' });
    if (m.resusp > 0.02) F.push({ cat: 'procedure', pts: 6, text: 'You stirred the sediment into the stream by pouring fast near the bottom.' });
    if (vv['pouring-speed'] > 12) F.push({ cat: 'variables', pts: 4, text: 'The pouring speed was above 12 mL/s.' });
    const assessment = { faults: F, outcome: 0.7 * (eff / 100) + 0.3 * Math.min(1, recPct / 80),
      metrics: { efficiencyPct: eff, liquidRecoveredPct: recPct, decantedSandG: m.decSand, resuspendedG: m.resusp }, summary: `${eff.toFixed(1)}% of the sand left behind, ${recPct.toFixed(0)}% of the liquid recovered` };
    await renderResults(resultsHost, root, {
      rows: [
        { label: 'Mixture', value: `${m.v0} mL`, note: `${m.liq.name}; ${m.total.toFixed(1)} g sand, ${(m.d * 1000).toFixed(3)} mm, ${m.rho} kg/m³` },
        { label: 'Median grain speed', value: `${(medV * 1000).toFixed(2)} mm/s`, note: `Reynolds number ${re.toFixed(2)}; Stokes ${re <= 1 ? 'valid' : 'not valid'}` },
        { label: 'Time to settle full depth', value: `${Math.round(tClear)} s`, note: 'median grain, hindered settling' },
        { label: 'Waited before decanting', value: m.firstPourT == null ? '–' : `${Math.round(m.firstPourT)} s`, note: m.stirs ? `re-stirred ${m.stirs}×` : '' },
        { label: 'Supernatant decanted', value: `${m.decVol.toFixed(1)} mL`, note: `${((m.decVol / m.v0) * 100).toFixed(0)}% of the liquid; ${liquidVol().toFixed(1)} mL left with the sediment` },
        { label: 'Sand in decanted liquid', value: `${m.decSand.toFixed(2)} g`, note: `${conc.toFixed(2)} g/L (${m.resusp.toFixed(2)} g resuspended by pouring)` },
        { label: 'Sand left behind', value: `${left.toFixed(2)} g`, note: `${sed.toFixed(2)} g settled, ${susp.toFixed(2)} g still suspended` },
        { label: 'Separation efficiency', value: `${eff.toFixed(1)} %`, note: 'Sand kept in the beaker ÷ total sand' },
        { label: 'Sand unaccounted for', value: `${Math.abs(m.total - m.decSand - sed - susp).toFixed(3)} g`, note: 'Mass-balance check; should be 0' },
      ],
      diagnosis: diag,
      charts: [
        { title: 'Sedimentation progress against time', xLabel: 'Time (s)', yLabel: 'Sand settled (%)', color: '#1976D2', data: m.ser.settled },
        { title: 'Cloudiness of the liquid against time', xLabel: 'Time (s)', yLabel: 'Sand in top 80% (g/L)', color: '#D4145A', data: m.ser.turb },
      ],
    });
    await ctx.assess?.(assessment);
    updateUI();
  }

  // ---------- drawing ----------
  let tweened = false;
  function draw(c, W, H, dt) {
    const mix = inst('mixture'), rec = inst('receiver');
    const sig = JSON.stringify(V(), ['particle-diameter', 'particle-density', 'liquid', 'mixture-volume']);
    if (!m || (!m.started && !m.finished && sig !== key)) { m = build(); key = sig; }
    [mix, rec].forEach((b) => b?.el.querySelector('[data-part=liquid]')?.setAttribute('display', 'none'));
    const now = animation.reducedMotion ? 0 : performance.now() / 1000;
    let lip = null;
    if (mix && rec) {
      const on = m.pouring && liquidVol() > 0.5, angle = V()['pouring-angle'];
      const tTilt = on ? angle : 0;
      let tdx = 0, tdy = 0;
      if (on) {
        const l0 = toStage(mix, 118, 30, { tilt: tTilt, dx: 0, dy: 0 }), rt = toStage(rec, 80, 30);
        tdx = rt.x - 6 - l0.x; tdy = rt.y - 42 - l0.y;
        if (!tweened) { mix.el.parentNode.append(mix.el); tweened = true; }
      } else tweened = false;
      const k = animation.reducedMotion ? 1 : 1 - Math.exp(-9 * dt);
      const nt = (mix.tilt || 0) + (tTilt - (mix.tilt || 0)) * k, ndx = (mix.dx || 0) + (tdx - (mix.dx || 0)) * k, ndy = (mix.dy || 0) + (tdy - (mix.dy || 0)) * k;
      if (dt > 0 || !on) { mix.tilt = Math.abs(nt) < 0.05 ? 0 : nt; mix.dx = Math.abs(ndx) < 0.05 ? 0 : ndx; mix.dy = Math.abs(ndy) < 0.05 ? 0 : ndy; equip.update(mix); }
      lip = toStage(mix, 118, 30);
    }
    if (mix) {
      const P = poly(mix, BEAKER), sedVol = sedMass() / BULK_DENSITY, liqVol = liquidVol();
      const liquid = levelFill(P, (liqVol + sedVol) / BEAKER_CAP);
      if (liquid) {
        c.save(); trace(c, liquid.poly); c.fillStyle = mixRGBA(0); c.fill(); c.clip();
        const [x0, , x1, y1] = bbox(liquid.poly), depth = y1 - liquid.level, hd = Math.max(1e-6, m.H - m.D);
        REP.forEach((gi, k) => {
          const g = m.grid[gi], zone = Math.max(m.f[gi], m.D), frac = Math.min(1, Math.max(0, (zone - m.D) / hd));
          const n = Math.round(26 * Math.min(1, (m.c[gi] * AREA * (m.H - zone)) / Math.max(1e-9, m.total * m.grid[gi].w)) );
          const r = Math.max(1, Math.min(4, 0.9 + 1.2 * Math.log10(Math.max(g.d, 5) / 5)));
          c.fillStyle = SAND;
          for (let i = 0; i < n; i++) { const [u, w] = SPECKS[(i + k * 26) % 80]; c.beginPath(); c.arc(x0 + u * (x1 - x0), liquid.level + depth * frac + w * depth * (1 - frac) * 0.96 + Math.sin(now * 1.3 + i) * 0.5, r, 0, 6.3); c.fill(); }
        });
        c.restore();
      }
      const bed = levelFill(P, sedVol / BEAKER_CAP);
      if (bed) { c.save(); trace(c, bed.poly); c.fillStyle = SAND; c.fill(); c.clip(); c.fillStyle = 'rgba(90,60,20,.4)'; const [x0, , x1, y1] = bbox(bed.poly); for (let i = 0; i < 30; i++) { const [u, w] = SPECKS[i + 40]; c.beginPath(); c.arc(x0 + u * (x1 - x0), bed.level + w * (y1 - bed.level), 1.2, 0, 6.3); c.fill(); } c.restore(); }
    }
    let rl = null;
    if (rec) {
      const f = levelFill(poly(rec, BEAKER), m.decVol / BEAKER_CAP), t = Math.min(1, (m.decVol > 0.5 ? m.decSand / m.decVol : 0) / 0.03);
      if (f) { trace(c, f.poly); c.fillStyle = mixRGBA(t); c.fill(); rl = f.level; } else rl = poly(rec, BEAKER)[2][1];
    }
    if (lip && m.q > 1e-4 && rl != null) {
      c.lineCap = 'round'; c.strokeStyle = 'rgba(25,118,210,.85)'; c.lineWidth = Math.min(5, 1.5 + m.q * 0.5);
      c.beginPath(); c.moveTo(lip.x, lip.y); c.lineTo(lip.x + 2, rl); c.stroke();
    }
  }
  function hintText() {
    if (!m?.started) return 'Press Run. The mixture begins settling as soon as it starts.';
    if (m.finished) return 'Reset to try again.';
    if (surfaceTurb() > 0.5 && !m.pouring) return 'The liquid is still cloudy. Wait until the cloudiness reading is close to zero: larger, denser grains settle first.';
    if (m.pouring && m.q < 0.05) return 'Flow has almost stopped. Raise the pouring angle as the level falls.';
    if (liquidVol() < 20) return 'Little liquid is left above the sediment. Stop pouring and finish.';
    return 'Hold to decant slowly and steadily, raise the angle gradually, and stop before the sediment.';
  }
  animation.addLayer(draw);
  let prev = store.get().status;
  store.subscribe((s) => { if (prev === 'setup' && s.status === 'running') start(); prev = s.status; updateUI(); });

  return {
    hint: () => hintText(),
    update,
    reset() { m = build(); key = JSON.stringify(V(), ['particle-diameter', 'particle-density', 'liquid', 'mixture-volume']); tweened = false; resultsHost._charts?.forEach((x) => x.destroy()); resultsHost.innerHTML = '<p class="hint">Results appear when you finish the experiment.</p>'; btn.setAttribute('aria-pressed', 'false'); updateUI(); },
    measurements: [
      { id: 'lab', label: 'Settling time', get: () => (m ? formatClock(m.t) : '00:00') },
      { id: 'liq', label: 'Liquid in beaker', unit: 'mL', get: () => (m ? liquidVol().toFixed(1) : '0') },
      { id: 'sed', label: 'Sediment', unit: 'g', get: () => (m ? sedMass().toFixed(2) : '0') },
      { id: 'turb', label: 'Cloudiness (top 80%)', unit: 'g/L', get: () => (m ? surfaceTurb().toFixed(2) : '0') },
      { id: 'dec', label: 'Decanted', unit: 'mL', get: () => (m ? m.decVol.toFixed(1) : '0') },
      { id: 'v', label: 'Median grain speed', unit: 'mm/s', get: () => (m ? (m.vel[20] * 10).toFixed(2) : '0') },
      { id: 're', label: 'Reynolds number', get: () => (m ? reynolds(m.vel[20] / 100, m.d, m.liq.rho, m.liq.mu).toFixed(3) : '0') },
    ],
    getState: () => m,
  };
}
