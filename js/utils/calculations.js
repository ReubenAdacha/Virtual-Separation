/* Filtration model constants and equations. Each function states its assumptions. */
export const SAND_CONC = 0.1;      // g of sand per mL of mixture (assumed, well-mixed suspension)
export const BULK_DENSITY = 1.6;   // g/mL, packed wet sand residue (approximate)
export const FUNNEL_CAP = 50;      // mL of liquid the paper cone holds up to its edge
export const PAPER_HOLDUP = 1.5;   // mL of water absorbed by dry filter paper (approximate)
const Q_REF = 0.7;                 // mL/s through 11 µm paper at reference head (illustrative scale)
const GEO_SD = 0.26;               // ln-standard deviation of the particle size distribution

/** Mass-weighted size classes of a lognormal powder with number-median dMeanUm. Deterministic. */
export function sizeGrid(dMeanUm, n = 41) {
  const raw = Array.from({ length: n }, (_, i) => {
    const z = -3 + (6 * i) / (n - 1);
    const d = dMeanUm * Math.exp(GEO_SD * z);
    return { d, w: Math.exp(-z * z / 2) * d ** 3 };
  });
  const sum = raw.reduce((a, c) => a + c.w, 0);
  return raw.map((c) => ({ d: c.d, w: c.w / sum }));
}

/** Chance that a particle of diameter d is trapped by paper with pores of size pore (both µm). */
export function captureProbability(d, pore) {
  return d >= pore ? 1 : (d / pore) ** 2;
}

/** Mass fraction of the powder retained by clean paper. */
export function baseRetention(grid, pore) {
  return grid.reduce((a, c) => a + c.w * captureProbability(c.d, pore), 0);
}

/** A growing cake of residue traps finer particles as well (cake filtration). */
export function cakeRetention(base, residueG, mCake = 3) {
  return 1 - (1 - base) * Math.exp(-residueG / mCake);
}

/** Flow through paper: permeability scales with pore diameter squared; head raises flow. */
export function poreFlow(poreUm, volumeMl) {
  const head = 0.5 + 0.5 * Math.min(1, volumeMl / FUNNEL_CAP);
  return Q_REF * (poreUm / 11) ** 2 * head;
}

/** Cake resistance relative to the paper (Kozeny–Carman: finer powder packs tighter, ∝ 1/d²). */
export function cakeResistanceRatio(residueG, dMeanUm, k = 0.05) {
  return k * residueG * (500 / dMeanUm) ** 2;
}

/** Fraction of liquid that bypasses the paper (flat disc seals poorly; a tear is an open hole). */
export function bypassFraction(torn, flat) {
  return 1 - (1 - (flat ? 0.4 : 0)) * (1 - (torn ? 0.15 : 0));
}

/** Liquid volume at which the mixture reaches the paper edge. A paper edge above the rim folds over sooner. */
export function overflowCapacity(aboveRim) {
  return aboveRim ? FUNNEL_CAP * 0.5 : FUNNEL_CAP;
}

/** Fraction of sprayed liquid lost as splash when pouring faster than about 10 mL/s. */
export function splashFraction(rate) {
  return rate > 10 ? Math.min(0.08, 0.04 * (rate - 10) / 10) : 0;
}

/* ---------- Sedimentation (decantation) ---------- */
const G = 9.81;
export const LIQUIDS = { // approximate values near 20 °C; see reference-data.json (verified: false)
  water: { name: 'Water', rho: 998, mu: 0.00089 },
  gly50: { name: '50% glycerol in water', rho: 1126, mu: 0.0060 },
  gly80: { name: '80% glycerol in water', rho: 1209, mu: 0.062 },
  gly100: { name: 'Glycerol', rho: 1261, mu: 1.41 },
};

/** Stokes' law (m/s). Valid only for Reynolds number below about 1. */
export function stokesVelocity(dM, rhoP, rhoF, mu) {
  return Math.max(0, ((rhoP - rhoF) * G * dM * dM) / (18 * mu));
}

export function reynolds(v, dM, rhoF, mu) { return (rhoF * v * dM) / mu; }

/** Terminal settling velocity (m/s) of a sphere. Balances weight − buoyancy against Schiller–Naumann drag (Re < 1000). */
export function terminalVelocity(dM, rhoP, rhoF, mu) {
  if (rhoP <= rhoF) return 0;
  const target = (4 * (rhoP - rhoF) * G * dM) / (3 * rhoF);
  const f = (v) => { const re = (rhoF * v * dM) / mu; const cd = (24 / re) * (1 + 0.15 * re ** 0.687); return v * v * cd - target; };
  let lo = 1e-14, hi = 5;
  for (let i = 0; i < 60; i++) { const mid = Math.sqrt(lo * hi); if (f(mid) > 0) hi = mid; else lo = mid; }
  return lo;
}

/** Richardson–Zaki hindered settling factor for solids volume fraction phi (n ≈ 4.65, low Re). */
export const hinderedFactor = (phi, n = 4.65) => (1 - phi) ** n;

/* ---------- Evaporation ---------- */
/** Boiling point (°C) of NaCl solution of molality b. Empirical i(b) chosen to give about 108.7 °C when saturated. */
export function boilingPointC(b) { return 100 + 0.512 * b * (1.85 + 0.15 * b); }
/** NaCl solubility, g per 100 g water (linear fit through 35.7 at 0 °C and 39.1 at 100 °C). */
export const saltSolubility = (T) => 35.7 + 0.034 * T;
/** Saturation vapour pressure of water (Pa), from the Antoine equation (accurate to about 0.1% from 1 to 100 °C). */
export const saturationPressure = (T) => psatWater(T) * 133.322; // Antoine equation, converted from mmHg

/* ---------- Ethanol–water vapour–liquid equilibrium (1 atm) ---------- */
const P_ATM = 760; // mmHg
/** Antoine equation, mmHg and °C. Ethanol constants valid about 20–93 °C; water 1–100 °C. */
export const psatEthanol = (T) => 10 ** (8.20417 - 1642.89 / (T + 230.3));
export const psatWater = (T) => 10 ** (8.07131 - 1730.63 / (T + 233.426));
const VL_A12 = 1.65, VL_A21 = 0.93; // Van Laar constants, ethanol (1) – water (2); re-fitted to 14 textbook points near the published 1.68 / 0.92

/** Activity coefficients [ethanol, water] from the Van Laar model; x1 is the ethanol mole fraction. */
export function activity(x1) {
  const x = Math.min(1 - 1e-9, Math.max(1e-9, x1)), x2 = 1 - x;
  return [Math.exp(VL_A12 * (1 + (VL_A12 * x) / (VL_A21 * x2)) ** -2), Math.exp(VL_A21 * (1 + (VL_A21 * x2) / (VL_A12 * x)) ** -2)];
}

/** Bubble-point temperature (°C) of a liquid with ethanol mole fraction x1. */
export function bubbleTemperature(x1) {
  const [g1, g2] = activity(x1);
  let lo = 60, hi = 105;
  for (let i = 0; i < 50; i++) {
    const T = (lo + hi) / 2, p = x1 * g1 * psatEthanol(T) + (1 - x1) * g2 * psatWater(T);
    if (p > P_ATM) hi = T; else lo = T;
  }
  return (lo + hi) / 2;
}

/** Ethanol mole fraction in the vapour in equilibrium with liquid x1 at its bubble point. */
export function vapourFraction(x1) {
  const T = bubbleTemperature(x1), [g1] = activity(x1);
  return (x1 * g1 * psatEthanol(T)) / P_ATM;
}

/* ---------- Benzoic acid solubility (g per litre of water) ---------- */
const BA_WATER = [[0, 1.7], [18, 2.7], [25, 3.44], [40, 5.51], [75, 21.45], [100, 56.31]];
/** Log-linear interpolation of tabulated solubility; clamps outside the table. */
export function interpolateSolubility(table, T) {
  if (T <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (T <= table[i][0]) { const [t0, s0] = table[i - 1], [t1, s1] = table[i]; return Math.exp(Math.log(s0) + ((Math.log(s1) - Math.log(s0)) * (T - t0)) / (t1 - t0)); }
  }
  return table[table.length - 1][1];
}
/** Temperature at which solubility equals s (g/L); inverse of interpolateSolubility. */
export function saturationTemperature(table, s) {
  let lo = -20, hi = 140;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (interpolateSolubility(table, mid) > s) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
}
export { BA_WATER };

/* ---------- Crystallization kinetics (illustrative; no measured constants) ---------- */
export const CRYSTAL = { kDissolve: 0.05, kNuc: 2e10, sigma0: 0.08, mNucleus: 1e-7, kGrow: 0.05 };
/**
 * Advance one time step. s = { dissolved, undissolved, crystals, count } in g and crystal numbers; V in mL;
 * capacityG is the grams the solvent can hold at this temperature (solubility × volume).
 * Nucleation starts above a supersaturation threshold; growth scales with crystal surface (N^1/3·m^2/3) and supersaturation.
 */
export function crystalStep(s, capacityG, h, k = CRYSTAL) {
  if (s.undissolved > 0 && s.dissolved < capacityG) {
    const d = Math.min(s.undissolved, capacityG - s.dissolved, k.kDissolve * s.undissolved * (1 - s.dissolved / capacityG) * h + 1e-9);
    s.undissolved -= d; s.dissolved += d;
  }
  const sigma = capacityG > 0 ? s.dissolved / capacityG - 1 : 0;
  if (sigma > 0) {
    const excess = s.dissolved - capacityG;
    const dN = k.kNuc * Math.max(0, sigma - k.sigma0) ** 2 * h, seed = Math.min(excess, dN * k.mNucleus);
    s.count += dN; s.crystals += seed; s.dissolved -= seed;
    if (s.count > 0 && s.crystals > 0) {
      const dm = Math.min(s.dissolved - capacityG, k.kGrow * Math.cbrt(s.count) * s.crystals ** (2 / 3) * sigma * h);
      if (dm > 0) { s.crystals += dm; s.dissolved -= dm; }
    }
  } else if (sigma < 0 && s.crystals > 0) {
    const dm = Math.min(s.crystals, Math.min(-sigma * capacityG, k.kDissolve * s.crystals * -sigma * 4 * h));
    const frac = (s.crystals - dm) / s.crystals; s.crystals -= dm; s.dissolved += dm; s.count *= frac;
  }
  return sigma;
}
/** Equivalent-sphere diameter (mm) of the mean crystal, benzoic acid density 1.27 g/cm³. */
export const crystalSizeMm = (massG, count) => (count > 0 ? 10 * Math.cbrt((6 * massG) / (Math.PI * 1.27 * count)) : 0);

/* ---------- Centrifugation ---------- */
/** Relative centrifugal force (× g). r in centimetres, speed in revolutions per minute. */
export const rcf = (rCm, rpm) => 1.118e-5 * rCm * rpm * rpm;

/* ---------- Liquid–liquid extraction ---------- */
/** Fraction of solute extracted into n equal portions of solvent (total volume vTotal) from vWater, partition coefficient K. */
export const extractionRecovery = (K, vTotal, n, vWater = 100) => 1 - (1 / (1 + (K * vTotal) / (n * vWater))) ** n;
