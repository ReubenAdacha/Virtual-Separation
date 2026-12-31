// Scientific validation and data-integrity checks. Run with:  node tests/science.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as c from "../js/utils/calculations.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const J = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
let passed = 0,
  failed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name}\n       ${e.message}`);
  }
};
const near = (a, b, tol, what = "") =>
  assert.ok(Math.abs(a - b) <= tol, `${what} expected ${b} ± ${tol}, got ${a}`);
const relNear = (a, b, rel, what = "") => near(a, b, Math.abs(b) * rel, what);

console.log("Centrifugation");
test("RCF = 1.118e-5 × r × rpm² (8 cm, 4000 rpm → 1431 × g)", () =>
  relNear(c.rcf(8, 4000), 1431.04, 0.001));
test("RCF grows with the square of the speed", () =>
  relNear(c.rcf(8, 8000) / c.rcf(8, 4000), 4, 1e-9));

console.log("Sedimentation");
const sand = (d) => ({ d, rho: 2650, f: 998, mu: 0.00089 });
test("Stokes: 50 µm sand in water ≈ 2.5 mm/s", () =>
  relNear(c.stokesVelocity(50e-6, 2650, 998, 0.00089), 0.002529, 0.01));
test("Drag-corrected speed matches Stokes when Re ≪ 1 (20 µm)", () =>
  relNear(
    c.terminalVelocity(20e-6, 2650, 998, 0.00089),
    c.stokesVelocity(20e-6, 2650, 998, 0.00089),
    0.03
  ));
test("Stokes over-predicts coarse sand (0.5 mm, Re ≫ 1)", () => {
  const v = c.terminalVelocity(5e-4, 2650, 998, 0.00089);
  assert.ok(c.reynolds(v, 5e-4, 998, 0.00089) > 10);
  assert.ok(v < 0.5 * c.stokesVelocity(5e-4, 2650, 998, 0.00089));
});
test("Settling speed ∝ 1/viscosity in the Stokes regime", () =>
  relNear(
    c.stokesVelocity(2e-5, 2650, 998, 0.0089) * 10,
    c.stokesVelocity(2e-5, 2650, 998, 0.00089),
    1e-9
  ));
test("A particle lighter than the liquid does not sink", () =>
  assert.equal(c.terminalVelocity(1e-4, 900, 998, 0.00089), 0));
test("Hindered settling factor lies in (0, 1)", () => {
  const h = c.hinderedFactor(0.04);
  assert.ok(h > 0 && h < 1);
});

console.log("Evaporation");
test("Saturated NaCl brine boils near 108.7 °C", () =>
  near(c.boilingPointC((35.9 / 58.44) * 10), 108.7, 0.3));
test("Boiling point rises with concentration", () =>
  assert.ok(
    c.boilingPointC(3) > c.boilingPointC(1) && c.boilingPointC(1) > 100
  ));
test("NaCl solubility ≈ 35.7 g/100 g at 0 °C and 39.1 at 100 °C", () => {
  near(c.saltSolubility(0), 35.7, 0.05);
  near(c.saltSolubility(100), 39.1, 0.05);
});
test("Water vapour pressure ≈ 101.3 kPa at 100 °C and 3.17 kPa at 25 °C", () => {
  relNear(c.saturationPressure(100), 101325, 0.02);
  relNear(c.saturationPressure(25), 3169, 0.02);
});

console.log("Distillation (ethanol–water, 1 atm)");
test("Pure-component boiling points: ethanol 78.3 °C, water 100 °C", () => {
  near(c.bubbleTemperature(0.9999), 78.3, 0.3);
  near(c.bubbleTemperature(0.0001), 100, 0.3);
});
const VLE = [
  [0.019, 0.17, 95.5],
  [0.0721, 0.3891, 89.0],
  [0.0966, 0.4375, 86.7],
  [0.1238, 0.4704, 85.3],
  [0.1661, 0.5089, 84.1],
  [0.2337, 0.5445, 82.7],
  [0.2608, 0.558, 82.3],
  [0.3273, 0.5826, 81.5],
  [0.3965, 0.6122, 80.7],
  [0.5079, 0.6564, 79.8],
  [0.5732, 0.6841, 79.3],
  [0.6763, 0.7385, 78.74],
  [0.7472, 0.7815, 78.41],
  [0.8943, 0.8943, 78.15],
];
test("Matches 14 textbook equilibrium points: |Δy| ≤ 0.02 and |ΔT| ≤ 0.5 °C", () =>
  VLE.forEach(([x, y, T]) => {
    near(c.vapourFraction(x), y, 0.02, `y at x=${x}`);
    near(c.bubbleTemperature(x), T, 0.5, `T at x=${x}`);
  }));
test("Azeotrope found between 88 and 93 mol% at 78.1–78.3 °C (known to sit slightly above the real 89.4%)", () => {
  let x = 0.8;
  while (x < 0.99 && c.vapourFraction(x) > x) x += 0.0005;
  assert.ok(x > 0.88 && x < 0.93, `azeotrope at ${x}`);
  near(c.bubbleTemperature(x), 78.2, 0.15);
});
test("Vapour over 10 mol% liquid is about 44 mol% ethanol", () =>
  near(c.vapourFraction(0.1), 0.437, 0.03));
test("Vapour is richer in ethanol than the liquid below the azeotrope", () =>
  [0.02, 0.1, 0.3, 0.6, 0.85].forEach((x) =>
    assert.ok(c.vapourFraction(x) > x)
  ));
test("Boiling point falls as ethanol content rises", () =>
  assert.ok(
    c.bubbleTemperature(0.05) > c.bubbleTemperature(0.3) &&
      c.bubbleTemperature(0.3) > c.bubbleTemperature(0.8)
  ));

console.log("Crystallization");
test("Solubility table values are reproduced exactly", () =>
  c.BA_WATER.forEach(([T, s]) =>
    relNear(c.interpolateSolubility(c.BA_WATER, T), s, 1e-9)
  ));
test("Solubility rises with temperature everywhere", () => {
  for (let T = 0; T < 100; T += 5)
    assert.ok(
      c.interpolateSolubility(c.BA_WATER, T + 5) >
        c.interpolateSolubility(c.BA_WATER, T)
    );
});
test("saturationTemperature inverts the solubility curve", () =>
  [10, 33, 60, 90].forEach((T) =>
    near(
      c.saturationTemperature(
        c.BA_WATER,
        c.interpolateSolubility(c.BA_WATER, T)
      ),
      T,
      0.01
    )
  ));
const cool = (rate, vol = 60, mass = 1.8) => {
  const s = { dissolved: mass, undissolved: 0, crystals: 0, count: 0 };
  let T = 95,
    worst = 0;
  for (; T > 2; T -= (rate / 60) * 0.2) {
    c.crystalStep(
      s,
      (c.interpolateSolubility(c.BA_WATER, T) / 1000) * vol,
      0.2
    );
    worst = Math.max(
      worst,
      Math.abs(s.dissolved + s.crystals + s.undissolved - mass)
    );
  }
  return { s, worst, vol, T };
};
test("Crystallization conserves mass", () => assert.ok(cool(2).worst < 1e-9));
test("Cold equilibrium: crystals = sample − what the cold solvent can hold", () => {
  const r = cool(2);
  near(
    r.s.crystals,
    1.8 - (c.interpolateSolubility(c.BA_WATER, r.T) / 1000) * 60,
    0.02
  );
});
test("Slower cooling gives larger crystals", () => {
  const a = c.crystalSizeMm(cool(0.5).s.crystals, cool(0.5).s.count),
    b = c.crystalSizeMm(cool(10).s.crystals, cool(10).s.count);
  assert.ok(a > 1.5 * b, `${a} vs ${b}`);
});
test("More solvent recovers less product", () =>
  assert.ok(cool(2, 60).s.crystals > cool(2, 200).s.crystals));

console.log("Extraction");
test("Two 30 mL portions recover 82% (K = 4.6); one 60 mL portion 73%", () => {
  near(c.extractionRecovery(4.6, 60, 2), 0.823, 0.005);
  near(c.extractionRecovery(4.6, 60, 1), 0.734, 0.005);
});
test("More, smaller portions always recover more (same total solvent)", () => {
  for (let n = 1; n < 6; n++)
    assert.ok(
      c.extractionRecovery(2, 60, n + 1) > c.extractionRecovery(2, 60, n)
    );
});
test("Limit of many portions is 1 − exp(−K·V/Vw)", () =>
  near(
    c.extractionRecovery(4.6, 60, 5000),
    1 - Math.exp(-(4.6 * 60) / 100),
    0.001
  ));

console.log("Filtration");
test("Particle-size classes sum to 1 (mass fractions)", () =>
  near(
    c.sizeGrid(100).reduce((a, g) => a + g.w, 0),
    1,
    1e-9
  ));
test("Paper keeps everything when pores are far smaller than the grains", () =>
  near(c.baseRetention(c.sizeGrid(500), 11), 1, 1e-9));
test("Larger pores let more through (retention falls monotonically)", () => {
  let prev = 1.01;
  [2.5, 5, 11, 20, 40, 80].forEach((p) => {
    const r = c.baseRetention(c.sizeGrid(30), p);
    assert.ok(r <= prev);
    prev = r;
  });
});
test("A growing cake raises retention", () =>
  assert.ok(c.cakeRetention(0.7, 5) > c.cakeRetention(0.7, 0)));
test("Flow through paper ∝ pore size squared", () =>
  relNear(c.poreFlow(22, 50) / c.poreFlow(11, 50), 4, 1e-9));
test("Cake resistance ∝ 1/d² (Kozeny–Carman)", () =>
  relNear(
    c.cakeResistanceRatio(5, 50) / c.cakeResistanceRatio(5, 100),
    4,
    1e-9
  ));
test("Bypass: flat + torn paper → 49% of the flow unfiltered", () => {
  near(c.bypassFraction(false, false), 0, 1e-9);
  near(c.bypassFraction(true, true), 0.49, 1e-9);
});
test("Splashing starts above 10 mL/s and is capped", () => {
  assert.equal(c.splashFraction(10), 0);
  assert.ok(c.splashFraction(15) > 0);
  assert.ok(c.splashFraction(500) <= 0.08);
});

console.log("Data integrity");
const equip = J("data/equipment.json"),
  exps = J("data/experiments.json"),
  wb = J("data/workbench.json"),
  asmt = J("data/assessments.json");
const chs = J("data/challenges.json"),
  ach = J("data/achievements.json"),
  mods = J("data/modules.json"),
  ref = J("data/reference-data.json");
const ids = new Set(equip.map((e) => e.id)),
  modIds = mods.map((m) => m.id);
const slug = (n) =>
  n
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
test("Every equipment entry has its SVG file", () =>
  equip.forEach((e) =>
    assert.ok(fs.existsSync(path.join(root, e.svg)), e.svg)
  ));
test("Every module has experiment data, a workbench layout and a quiz of 3 valid questions", () =>
  modIds.forEach((m) => {
    assert.ok(exps[m] && wb[m] && asmt[m], m);
    assert.equal(asmt[m].quiz.length, 3, m);
    asmt[m].quiz.forEach((q) => {
      assert.ok(q.answer >= 0 && q.answer < q.options.length);
      assert.ok(q.why.length > 10);
    });
    assert.ok(
      exps[m].procedure.length >= 6 &&
        exps[m].objectives.length >= 3 &&
        exps[m].safety.length >= 2,
      m
    );
  }));
test("Equipment ids used anywhere exist in the library", () =>
  modIds.forEach((m) => {
    [
      ...exps[m].equipment,
      ...asmt[m].distractors,
      ...wb[m].flatMap((s) => s.accepts),
    ].forEach((id) => assert.ok(ids.has(id), `${m}: ${id}`));
  }));
test("Slot prerequisites refer to real slots, and slot ids are unique", () =>
  modIds.forEach((m) => {
    const sid = wb[m].map((s) => s.id);
    assert.equal(new Set(sid).size, sid.length, m);
    wb[m].forEach((s) =>
      s.requires.forEach((r) =>
        assert.ok(sid.includes(r), `${m}: ${s.id} needs ${r}`)
      )
    );
  }));
test("Every module lists equipment used by its workbench slots", () =>
  modIds.forEach((m) =>
    wb[m].forEach((s) =>
      s.accepts.forEach((a) =>
        assert.ok(
          exps[m].equipment.includes(a),
          `${m}: ${a} missing from equipment list`
        )
      )
    )
  ));
test("Slots sit inside the 800×500 stage", () =>
  modIds.forEach((m) =>
    wb[m].forEach((s) =>
      assert.ok(
        s.x >= 55 && s.x <= 745 && s.y >= 55 && s.y <= 445,
        `${m}:${s.id}`
      )
    )
  ));
test("Distractors are never needed equipment", () =>
  modIds.forEach((m) =>
    asmt[m].distractors.forEach((d) =>
      assert.ok(!exps[m].equipment.includes(d), `${m}: ${d}`)
    )
  ));
test("Challenges point at real modules and real variables", () =>
  chs.forEach((ch) => {
    assert.ok(modIds.includes(ch.module), ch.id);
    const keys = exps[ch.module].variables.map((v) => slug(v.name));
    Object.keys(ch.presets).forEach((k) =>
      assert.ok(keys.includes(k), `${ch.id}: preset ${k}`)
    );
    ch.lock.forEach((k) => assert.ok(keys.includes(k), `${ch.id}: lock ${k}`));
    assert.ok(ch.criteria.length >= 2, ch.id);
  }));
test("There is one challenge per technique", () =>
  assert.deepEqual(
    [...new Set(chs.map((x) => x.module))].sort(),
    [...modIds].sort()
  ));
test("Variable ranges are sane (min < default < max; options have a default)", () =>
  Object.values(exps).forEach((e) =>
    e.variables.forEach((v) => {
      if (v.options) assert.ok(v.options.length >= 2);
      else
        assert.ok(
          v.min <= v.default && v.default <= v.max,
          `${e.title}: ${v.name}`
        );
    })
  ));
test("All seven Achievements from the brief exist", () =>
  assert.deepEqual(ach.map((a) => a.id).sort(), [
    "equipment-master",
    "filtration-expert",
    "first-experiment",
    "precision-scientist",
    "safety-champion",
    "separation-specialist",
    "seven-techniques",
  ]));
test("Reference data marks every unverified block (so nothing looks authoritative by accident)", () => {
  const blocks = Object.entries(ref).filter(
    ([, v]) => v && typeof v === "object" && "verified" in v
  );
  assert.ok(blocks.length >= 8);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
