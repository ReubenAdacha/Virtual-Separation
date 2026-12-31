import { SAND_CONC, BULK_DENSITY, FUNNEL_CAP, PAPER_HOLDUP, sizeGrid, baseRetention, cakeRetention, poreFlow,
  cakeResistanceRatio, bypassFraction, overflowCapacity, splashFraction } from '../utils/calculations.js';
import { formatClock } from '../core/measurement-manager.js';
import { renderResults } from '../core/results-manager.js';
import { esc } from '../utils/helpers.js';
import { BEAKER, BEAKER_CAP, SAND, SPECKS, toStage, poly, levelFill, trace, bbox, mixRGBA } from '../utils/drawing.js';

const CONE = [[25, 30], [135, 30], [87, 90], [73, 90]];

const fresh = () => ({ started: false, finished: false, lab: 0, v0: 0, mixVol: 0, poured: 0, Vf: 0, mf: 0, res: 0, filVol: 0, filSand: 0, absorbed: 0,
  holdLeft: PAPER_HOLDUP, spilled: 0, spilledSand: 0, overflowVol: 0, bypassVol: 0, flow: 0, passFlux: 0, minRatio: 1, pouring: false,
  dUm: 0, pore: 0, grid: [], base: 1, flags: {}, vol: [], flows: [], lastSample: -1, record: null, outcome: null });

export function createSimulation(ctx) {
  const { root, store, equip, log, engine, animation, exp, sideHost, resultsHost } = ctx;
  let m = fresh();
  const V = () => store.get().variables;
  let lastUi = 0; // update the side panel about 8 times a second, not every frame
  const uiTick = () => { const n = performance.now(); if (n - lastUi > 120) { lastUi = n; updateUI(); } };
  const inst = (slot) => equip.get(store.get().placed[slot]);
  const once = (key, type, msg) => { if (!m.flags[key]) { m.flags[key] = true; log(type, msg); } };

  // ---------- UI: pouring panel ----------
  const panel = document.createElement('section');
  panel.className = 'panel pour-panel';
  panel.innerHTML = `<h3>Pouring</h3><p class="hint" data-hint></p>
    <button type="button" class="btn btn-primary pour-btn" aria-pressed="false">Hold to pour</button>
    <div class="gauge" aria-hidden="true"><span data-fill></span><i data-mark></i></div>
    <p class="gauge-text num" data-gauge></p>
    <button type="button" class="btn btn-secondary btn-sm" data-finish>Finish and record results</button>`;
  sideHost.prepend(panel);
  const btn = panel.querySelector('.pour-btn'), finishBtn = panel.querySelector('[data-finish]');
  let holding = false;

  function setPouring(on) {
    const ok = store.get().status === 'running' && m.started && !m.finished && m.mixVol > 0;
    if (on && !ok) { if (store.get().status === 'setup') log('info', 'Press Run first, then pour.'); return; }
    if (m.pouring === on) return;
    m.pouring = on;
    btn.setAttribute('aria-pressed', String(on));
    if (on) once('pour1', 'info', 'Pouring: guide the mixture down the glass rod into the funnel.');
  }
  btn.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); holding = true; btn.setPointerCapture(e.pointerId); setPouring(true); });
  const release = () => { if (holding) { holding = false; setPouring(false); } };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => btn.addEventListener(t, release));
  btn.addEventListener('click', (e) => { if (e.detail === 0) setPouring(!m.pouring); });
  finishBtn.addEventListener('click', () => finish('manual'));

  function updateUI() {
    const s = store.get().status;
    const active = s === 'running' && m.started && !m.finished;
    btn.disabled = !(active && m.mixVol > 0);
    finishBtn.disabled = !(m.started && !m.finished && (s === 'running' || s === 'paused'));
    const cap = overflowCapacity(V()['paper-height'] === 'above');
    panel.querySelector('[data-fill]').style.width = `${Math.min(100, (m.Vf / FUNNEL_CAP) * 100)}%`;
    panel.querySelector('[data-mark]').style.left = `${(cap / FUNNEL_CAP) * 100}%`;
    panel.querySelector('[data-gauge]').textContent = `Funnel ${m.Vf.toFixed(1)} mL · paper edge at ${cap} mL`;
    panel.querySelector('[data-hint]').textContent = m.finished ? 'Experiment finished. Reset to run again.'
      : s === 'setup' ? 'Fit the apparatus, set the variables, then press Run.'
      : 'Hold the button to pour (or press Space to start and stop). Let the filter catch up: keep the level under the marker.';
  }

  // ---------- model ----------
  function start() {
    const v = V();
    m = fresh();
    m.started = true;
    m.v0 = m.mixVol = v['initial-mixture-volume'];
    m.dUm = v['particle-size'] * 1000;
    m.pore = v['filter-pore-size'];
    m.grid = sizeGrid(m.dUm);
    m.base = baseRetention(m.grid, m.pore);
    log('ok', `Mixture prepared: ${m.v0} mL water with ${(m.v0 * SAND_CONC).toFixed(1)} g sand (median ${v['particle-size']} mm). Paper pores ${m.pore} µm.`);
    if (m.base < 0.9) log('warn', `${((1 - m.base) * 100).toFixed(0)}% of the sand (by mass) is smaller than the pores, so some will pass through at first.`);
    updateUI();
  }

  function step(h) {
    const v = V(), rate = v['pouring-rate'];
    const torn = v['filter-condition'] === 'torn', flat = v['paper-fold'] === 'flat', above = v['paper-height'] === 'above';
    m.lab += h;
    if (m.pouring && m.mixVol > 0) {
      const dv = Math.min(rate * h, m.mixVol), sp = dv * splashFraction(rate);
      m.mixVol -= dv; m.poured += dv; m.spilled += sp; m.spilledSand += sp * SAND_CONC;
      m.Vf += dv - sp; m.mf += (dv - sp) * SAND_CONC;
      if (sp > 0) once('splash', 'warn', 'Pouring too fast: liquid is splashing out of the funnel and onto the bench.');
      if (m.mixVol <= 1e-6) { m.mixVol = 0; setPouring(false); log('info', 'The mixture beaker is empty. Let the funnel drain.'); }
    }
    const cap = overflowCapacity(above);
    if (m.Vf > cap) {
      const ov = m.Vf - cap, c = m.mf / m.Vf;
      m.filVol += ov; m.filSand += ov * c; m.Vf -= ov; m.mf -= ov * c; m.overflowVol += ov; m.bypassVol += ov;
      once('overflow', 'error', 'The liquid reached the paper edge and ran over it. That mixture bypassed the filter. Pour more slowly or pause to let it drain.');
    } else if (m.Vf < cap * 0.6) m.flags.overflow = false;
    if (m.Vf > cap * 0.8 && m.Vf <= cap) once('near', 'warn', 'The funnel is nearly full. Stop pouring until the level drops.');
    if (m.Vf < cap * 0.5) m.flags.near = false;

    m.flow = 0; m.passFlux = 0;
    if (m.Vf > 1e-6) {
      once('first', 'info', 'Liquid is entering the filter paper.');
      const ratio = cakeResistanceRatio(m.res, m.dUm), clean = poreFlow(m.pore, m.Vf);
      const q = clean / (1 + ratio);
      m.minRatio = Math.min(m.minRatio, 1 / (1 + ratio));
      if (1 / (1 + ratio) < 0.1) once('clog', 'warn', 'The flow has dropped sharply: fine particles have packed into a dense cake that resists the liquid.');
      const out = Math.min(q * h, m.Vf), c = m.mf / m.Vf;
      const vb = out * bypassFraction(torn, flat), vp = out - vb;
      if (vb > 0) { m.bypassVol += vb; m.filVol += vb; m.filSand += vb * c; }
      if (vb > 0 && flat) once('flat', 'warn', 'Liquid is running between the flat paper and the glass without being filtered.');
      if (vb > 0 && torn) once('torn', 'warn', 'Sand is coming through the tear in the paper.');
      const carried = vp * c, kept = carried * cakeRetention(m.base, m.res);
      m.res += kept; m.filSand += carried - kept;
      const ab = Math.min(vp, m.holdLeft); m.holdLeft -= ab; m.absorbed += ab; m.filVol += vp - ab;
      m.Vf -= out; m.mf -= out * c;
      m.flow = out / h; m.passFlux = (vb * c + carried - kept) / h;
      if (m.res > 0.2) once('residue', 'info', 'Sand is building up on the paper as residue.');
    }
    if (m.filVol > 0.5) once('drops', 'info', 'Filtrate is collecting in the receiving beaker.');
    if (m.filSand > 0.05 && m.filSand / m.filVol > 0.002) once('cloudy', 'warn', 'The filtrate is cloudy: sand is getting through.');
  }

  function update(dt) {
    if (!m.started || m.finished) return;
    let left = dt * V()['simulation-speed'];
    while (left > 1e-9 && !m.finished) { const h = Math.min(left, 0.25); step(h); left -= h; if (m.mixVol <= 0 && m.Vf <= 0.05 && !m.pouring) { finish('auto'); break; } if (m.lab > 7200) { finish('timeout'); break; } }
    if (m.lab - m.lastSample >= 1) { m.vol.push({ x: m.lab, y: m.filVol }); m.flows.push({ x: m.lab, y: m.flow }); m.lastSample = m.lab; }
    uiTick();
  }

  function diagnose() {
    const v = V(), d = [];
    if (v['paper-fold'] === 'flat') d.push('The paper was a flat disc, not a cone. It cannot seal against the funnel wall, so about 40% of the flow ran past it unfiltered. Fold the paper in half twice and open it into a cone.');
    if (v['filter-condition'] === 'torn') d.push('The paper was torn. Liquid through a tear is not filtered, and particles of any size pass through a hole. Always inspect paper before use.');
    if (v['paper-height'] === 'above') d.push('The paper edge stood above the funnel rim, so it folded over and the liquid reached the paper edge at only about 25 mL. Keep the edge a little below the rim.');
    if (m.overflowVol > 0.01) d.push(`${m.overflowVol.toFixed(1)} mL ran over the paper edge because you poured faster than the paper could drain. The level must stay below the edge; pour in pauses.`);
    if (m.base < 0.99) d.push(`${((1 - m.base) * 100).toFixed(1)}% of the sand by mass was smaller than the pores, so some passed through until a cake formed. A finer paper, or filtering the filtrate again, improves separation.`);
    if (m.minRatio < 0.1) d.push(`Flow fell to ${(m.minRatio * 100).toFixed(1)}% of the clean-paper rate. Finer particles pack more tightly (resistance ∝ 1/d²), so very fine sand clogs the paper. Real labs use vacuum filtration or a coarser paper.`);
    if (m.spilled > 0.01) d.push(`${m.spilled.toFixed(1)} mL was lost to splashing because the pour rate was above about 10 mL/s.`);
    if (!d.length) d.push('Clean separation. The sand grains are far larger than the paper pores, so they stayed on the paper as residue, and the water passed through as clear filtrate.');
    return d;
  }

  async function finish(reason) {
    if (m.finished || !m.started) return;
    m.res += m.mf; m.mf = 0;
    m.finished = true; setPouring(false);
    m.vol.push({ x: m.lab, y: m.filVol }); m.flows.push({ x: m.lab, y: 0 });
    engine.complete();
    const retained = m.res + m.filSand > 0 ? (m.res / (m.res + m.filSand)) * 100 : 0;
    const conc = m.filVol > 0.05 ? (m.filSand / m.filVol) * 1000 : 0;
    const look = conc < 0.5 ? 'Clear' : conc < 5 ? 'Slightly cloudy' : 'Cloudy';
    const accounted = m.res + m.filSand + m.spilledSand + m.mixVol * SAND_CONC;
    m.outcome = { filVol: m.filVol, res: m.res, filSand: m.filSand, retained, look, lab: m.lab, reason, faults: diagnose() };
    log('ok', reason === 'timeout' ? 'Stopped at the 2-hour lab-time limit.' : 'Filtration finished. Results are below.');
    if (m.mixVol > 0.01) log('warn', `You finished with ${m.mixVol.toFixed(1)} mL of mixture unpoured.`);
    const vars0 = V(), F = [];
    if (vars0['paper-fold'] === 'flat') F.push({ cat: 'procedure', pts: 8, text: 'The filter paper was a flat disc instead of a folded cone.' });
    if (vars0['filter-condition'] === 'torn') F.push({ cat: 'procedure', pts: 6, text: 'You used torn filter paper without checking it.' });
    if (vars0['paper-height'] === 'above') F.push({ cat: 'procedure', pts: 5, text: 'The paper edge sat above the funnel rim.' });
    if (m.overflowVol > 0.01) F.push({ cat: 'procedure', pts: 6, text: 'You poured faster than the paper could drain, so the funnel overflowed.' });
    if (m.mixVol > 0.5) F.push({ cat: 'procedure', pts: 4, text: 'You finished before pouring all of the mixture.' });
    if (m.base < 0.9) F.push({ cat: 'variables', pts: 8, text: `The pore size was too large for the sand: about ${((1 - m.base) * 100).toFixed(0)}% of it can pass through.` });
    if (vars0['pouring-rate'] > 10) F.push({ cat: 'variables', pts: 4, text: 'The pouring rate was above 10 mL/s, which splashes.' });
    if (m.spilled > 0.01) F.push({ cat: 'safety', pts: 2, text: 'Liquid splashed onto the bench, which is a slip hazard.' });
    const assessment = { faults: F, outcome: 0.7 * (retained / 100) + 0.3 * Math.min(1, m.filVol / Math.max(1, (m.v0 - PAPER_HOLDUP) * 0.95)),
      metrics: { retainedPct: retained, filtrateMl: m.filVol, labMin: m.lab / 60, overflowMl: m.overflowVol }, summary: `${retained.toFixed(1)}% of the sand retained and ${m.filVol.toFixed(1)} mL of filtrate` };
    await renderResults(resultsHost, root, {
      rows: [
        { label: 'Mixture used', value: `${m.v0} mL`, note: `${(m.v0 * SAND_CONC).toFixed(1)} g sand, median ${(m.dUm / 1000).toFixed(3)} mm` },
        { label: 'Filtrate collected', value: `${m.filVol.toFixed(1)} mL`, note: `Appearance: ${look}` },
        { label: 'Residue on paper', value: `${m.res.toFixed(2)} g`, note: 'Sand retained (dry mass)' },
        { label: 'Sand in filtrate', value: `${m.filSand.toFixed(2)} g`, note: `${conc.toFixed(2)} g/L` },
        { label: 'Separation efficiency', value: `${retained.toFixed(1)} %`, note: 'Sand retained ÷ sand that reached the filter' },
        { label: 'Filtrate recovered', value: `${m.poured > 0 ? ((m.filVol / m.poured) * 100).toFixed(1) : '0.0'} %`, note: `of the mixture poured (paper absorbed ${m.absorbed.toFixed(1)} mL, ${m.spilled.toFixed(1)} mL spilled)` },
        { label: 'Lab time', value: formatClock(m.lab), note: 'Time-lapse; the speed was your choice' },
        { label: 'Sand unaccounted for', value: `${Math.abs(m.sandTotal ?? m.v0 * SAND_CONC - accounted).toFixed(3)} g`, note: 'Mass-balance check; should be 0' },
      ],
      diagnosis: m.outcome.faults,
      charts: [
        { title: 'Filtrate volume against lab time', xLabel: 'Lab time (s)', yLabel: 'Filtrate (mL)', color: '#1976D2', data: m.vol },
        { title: 'Flow rate through the filter against lab time', xLabel: 'Lab time (s)', yLabel: 'Flow (mL/s)', color: '#D4145A', data: m.flows },
      ],
    });
    resultsHost.append(recordForm());
    await ctx.assess?.(assessment);
    resultsHost.scrollIntoView({ block: 'nearest', behavior: animation.reducedMotion ? 'auto' : 'smooth' });
    updateUI();
  }

  function recordForm() {
    const f = document.createElement('form');
    f.className = 'record';
    f.innerHTML = `<h4>Record your observations</h4>
      <label>Filtrate volume you read from the receiving beaker (mL)<input type="number" min="0" step="0.1" required name="vol"></label>
      <label>Filtrate appearance<select name="look"><option>Clear</option><option>Slightly cloudy</option><option>Cloudy</option></select></label>
      <label>Residue on the paper<select name="res"><option>Sand</option><option>Nothing</option><option>Dissolved salt crystals</option></select></label>
      <button class="btn btn-primary btn-sm" type="submit">Check my record</button><p class="hint" role="status"></p>`;
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      const err = Math.abs(Number(d.vol) - m.outcome.filVol);
      const volOk = err <= Math.max(3, m.outcome.filVol * 0.05);
      const lookOk = d.look === m.outcome.look, resOk = d.res === 'Sand';
      m.record = { volume: Number(d.vol), volOk, lookOk, resOk };
      const bits = [volOk ? 'Volume within tolerance.' : `Volume is off by ${err.toFixed(1)} mL: read the bottom of the meniscus at eye level.`,
        lookOk ? 'Appearance matches.' : `The filtrate was ${m.outcome.look.toLowerCase()}.`,
        resOk ? 'Residue correct: sand is insoluble, so it stays on the paper.' : 'The residue was sand: it is insoluble and too large to pass the pores.'];
      f.querySelector('.hint').textContent = bits.join(' ');
      log(volOk && lookOk && resOk ? 'ok' : 'info', `Record checked: ${bits.join(' ')}`);
    });
    return f;
  }

  // ---------- drawing ----------
  let tweened = false;
  function draw(c, W, H, dt) {
    const mix = inst('mixture'), rec = inst('receiver'), fun = inst('funnel'), pap = inst('paper');
    const v = V(), now = animation.reducedMotion ? 0 : performance.now() / 1000;
    if (!m.started && !m.finished) { m.v0 = m.mixVol = v['initial-mixture-volume']; }
    [mix, rec].forEach((b) => b?.el.querySelector('[data-part=liquid]')?.setAttribute('display', 'none'));
    if (pap) {
      const dy = v['paper-height'] === 'above' ? -16 : 0, op = v['paper-fold'] === 'flat' ? '0.25' : '1';
      if (pap.dy !== dy) { pap.dy = dy; equip.update(pap); }
      if (pap.el.style.opacity !== op) pap.el.style.opacity = op;
    }
    // pouring beaker tween
    let spout = null;
    if (mix && fun) {
      const on = m.pouring && m.mixVol > 0;
      const tTilt = on ? -(25 + 30 * (1 - m.mixVol / Math.max(m.v0, 1))) : 0;
      let tdx = 0, tdy = 0;
      if (on) { const s0 = toStage(mix, 42, 30, { tilt: tTilt, dx: 0, dy: 0 }), fc = toStage(fun, 80, 30); tdx = fc.x - s0.x; tdy = fc.y - 42 - s0.y; if (!tweened) { mix.el.parentNode.append(mix.el); tweened = true; } }
      const k = animation.reducedMotion ? 1 : 1 - Math.exp(-9 * dt);
      const nt = (mix.tilt || 0) + (tTilt - (mix.tilt || 0)) * k, ndx = (mix.dx || 0) + (tdx - (mix.dx || 0)) * k, ndy = (mix.dy || 0) + (tdy - (mix.dy || 0)) * k;
      if (dt > 0 || !on) { mix.tilt = Math.abs(nt) < 0.05 ? 0 : nt; mix.dx = Math.abs(ndx) < 0.05 ? 0 : ndx; mix.dy = Math.abs(ndy) < 0.05 ? 0 : ndy; equip.update(mix); }
      if (!on) tweened = false;
      if (on) spout = toStage(mix, 42, 30);
    }
    // mixture beaker
    if (mix) {
      const f = levelFill(poly(mix, BEAKER), m.mixVol / BEAKER_CAP);
      if (f) {
        c.save(); trace(c, f.poly); c.fillStyle = mixRGBA(0.0); c.fill(); c.clip();
        const [x0, , x1, y1] = bbox(f.poly), n = Math.min(80, Math.round(80 * (m.mixVol * SAND_CONC) / Math.max(m.v0 * SAND_CONC, 1e-6))), r = Math.max(1, Math.min(4, 1 + 1.1 * Math.log10(Math.max(m.dUm || v['particle-size'] * 1000, 5) / 5)));
        c.fillStyle = SAND;
        for (let i = 0; i < n; i++) { const [u, w] = SPECKS[i]; c.beginPath(); c.arc(x0 + u * (x1 - x0), f.level + 2 + w * (y1 - f.level - 3) + Math.sin(now * 1.5 + i) * 0.8, r, 0, 6.3); c.fill(); }
        c.restore();
      }
    }
    // funnel contents
    let surface = null;
    if (fun) {
      const cone = poly(fun, CONE), resFrac = (m.res / BULK_DENSITY) / FUNNEL_CAP;
      const liq = levelFill(cone, (m.Vf + (m.res / BULK_DENSITY)) / FUNNEL_CAP);
      if (liq) {
        surface = liq.level;
        c.save(); trace(c, liq.poly); c.fillStyle = mixRGBA(Math.min(1, (m.Vf > 0.1 ? (m.mf / m.Vf) / SAND_CONC : 0) * 0.5)); c.fill(); c.clip();
        const [x0, , x1, y1] = bbox(liq.poly), n = m.Vf > 0.1 ? Math.round(40 * Math.min(1, (m.mf / m.Vf) / SAND_CONC)) : 0;
        c.fillStyle = SAND; for (let i = 0; i < n; i++) { const [u, w] = SPECKS[i]; c.beginPath(); c.arc(x0 + u * (x1 - x0), liq.level + w * (y1 - liq.level) + Math.sin(now * 2 + i), 1.6, 0, 6.3); c.fill(); }
        c.restore();
      }
      const pile = levelFill(cone, resFrac);
      if (pile) { c.save(); trace(c, pile.poly); c.fillStyle = SAND; c.fill(); c.clip(); c.fillStyle = 'rgba(90,60,20,.45)'; const [x0, , x1, y1] = bbox(pile.poly); for (let i = 0; i < 30; i++) { const [u, w] = SPECKS[i + 40]; c.beginPath(); c.arc(x0 + u * (x1 - x0), pile.level + w * (y1 - pile.level), 1.2, 0, 6.3); c.fill(); } c.restore(); surface ??= pile.level; }
      if (v['paper-fold'] === 'flat') { const a = toStage(fun, 18, 30), b = toStage(fun, 142, 30); c.strokeStyle = '#E8DCC0'; c.lineWidth = 4; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
    }
    if (pap && v['filter-condition'] === 'torn') { const h = toStage(pap, 66, 92); c.fillStyle = '#101B2D'; c.beginPath(); c.arc(h.x, h.y, 3.5, 0, 6.3); c.fill(); }
    // receiver
    let recLevel = null;
    if (rec) {
      const f = levelFill(poly(rec, BEAKER), m.filVol / BEAKER_CAP);
      const t = Math.min(1, (m.filVol > 0.05 ? m.filSand / m.filVol : 0) / 0.03);
      if (f) { trace(c, f.poly); c.fillStyle = mixRGBA(t); c.fill(); recLevel = f.level; }
      else recLevel = poly(rec, BEAKER)[2][1];
    }
    // streams
    c.lineCap = 'round';
    if (spout && fun) {
      const y1 = surface ?? toStage(fun, 80, 90).y;
      c.strokeStyle = 'rgba(25,118,210,.85)'; c.lineWidth = 3; c.beginPath(); c.moveTo(spout.x, spout.y); c.lineTo(spout.x, y1); c.stroke();
      c.fillStyle = SAND; for (let i = 0; i < 6; i++) { const y = spout.y + (((now * 90 + i * 17) % Math.max(1, y1 - spout.y))); c.beginPath(); c.arc(spout.x + Math.sin(i) , y, 1.5, 0, 6.3); c.fill(); }
    }
    if (fun && m.flow > 1e-4) {
      const a = toStage(fun, 80, 138), y1 = recLevel ?? a.y + 40;
      c.strokeStyle = 'rgba(25,118,210,.8)'; c.lineWidth = Math.min(4, 1.5 + m.flow); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(a.x, y1); c.stroke();
      if (m.passFlux > 1e-5) { c.fillStyle = SAND; const n = Math.min(6, 1 + Math.round(m.passFlux * 40)); for (let i = 0; i < n; i++) { const y = a.y + ((now * 70 + i * 9) % Math.max(1, y1 - a.y)); c.beginPath(); c.arc(a.x + Math.sin(i * 2) * 1.2, y, 1.4, 0, 6.3); c.fill(); } }
    }
  }
  function hintText() {
    const v = V();
    if (!m?.started) { const t = []; if (v['paper-fold'] === 'flat') t.push('fold the paper into a cone'); if (v['filter-condition'] === 'torn') t.push('replace the torn paper'); if (v['paper-height'] === 'above') t.push('lower the paper so its edge is below the funnel rim'); return t.length ? `Before you run, ${t.join(', ')}.` : 'Check the paper settings and choose a pore size smaller than the sand grains, then press Run.'; }
    if (m.finished) return 'Reset to try again.';
    const cap = overflowCapacity(v['paper-height'] === 'above');
    if (m.Vf > 0.8 * cap) return 'The funnel is nearly full. Release the pour button and let it drain.';
    if (m.mixVol > 0 && !m.pouring) return 'Hold the pour button, and release it before the level reaches the marker.';
    if (m.mixVol <= 0) return 'Wait for the funnel to drain, then press Finish.';
    return 'Keep the level below the marker and let the filtrate collect.';
  }
  animation.addLayer(draw);
  store.subscribe((s) => { updateUI(); });
  let prev = store.get().status;
  store.subscribe((s) => { if (prev === 'setup' && s.status === 'running') start(); prev = s.status; });

  return {
    hint: () => hintText(),
    update,
    reset() { m = fresh(); tweened = false; resultsHost._charts?.forEach((x) => x.destroy()); resultsHost.innerHTML = '<p class="hint">Results appear when you finish the experiment.</p>'; btn.setAttribute('aria-pressed', 'false'); updateUI(); },
    measurements: [
      { id: 'lab', label: 'Lab time', get: () => formatClock(m.lab) },
      { id: 'mix', label: 'Mixture beaker', unit: 'mL', get: () => m.mixVol.toFixed(1) },
      { id: 'fun', label: 'Funnel level', unit: 'mL', get: () => m.Vf.toFixed(1) },
      { id: 'fil', label: 'Filtrate', unit: 'mL', get: () => m.filVol.toFixed(1) },
      { id: 'res', label: 'Residue', unit: 'g', get: () => m.res.toFixed(2) },
      { id: 'flow', label: 'Flow rate', unit: 'mL/s', get: () => m.flow.toFixed(2) },
      { id: 'solids', label: 'Filtrate solids', unit: 'g/L', get: () => (m.filVol > 0.05 ? (m.filSand / m.filVol) * 1000 : 0).toFixed(2) },
    ],
    getState: () => m,
  };
}
