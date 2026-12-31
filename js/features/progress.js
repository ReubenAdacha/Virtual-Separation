import { getAttempts, getUnlocked, MODULES } from "./achievements.js";

const CAT_MAX = { eq: 15, asm: 20, proc: 25, var: 15, res: 15, saf: 10 };
export const CAT_NAMES = {
  eq: "Equipment selection",
  asm: "Apparatus assembly",
  proc: "Experimental procedure",
  var: "Variable management",
  res: "Results and observations",
  saf: "Laboratory safety",
};

export function summarise(attempts = getAttempts()) {
  const per = Object.fromEntries(
    MODULES.map((m) => [m, { count: 0, best: null, last: null, passed: false }])
  );
  const sums = Object.fromEntries(Object.keys(CAT_MAX).map((k) => [k, 0]));
  attempts.forEach((a) => {
    const p = per[a.module];
    if (!p) return;
    p.count += 1;
    p.last = a.score;
    p.best = Math.max(p.best ?? 0, a.score);
    if (a.score >= 50) p.passed = true;
    Object.keys(sums).forEach((k) => {
      sums[k] += a.cats?.[k] ?? 0;
    });
  });
  const n = attempts.length;
  const cats = Object.fromEntries(
    Object.keys(sums).map((k) => [k, n ? sums[k] / n : 0])
  );
  const completed = MODULES.filter((m) => per[m].passed).length;
  const bests = MODULES.map((m) => per[m].best).filter((x) => x != null);
  return {
    per,
    cats,
    catMax: CAT_MAX,
    completed,
    attempts: n,
    avgBest: bests.length ? bests.reduce((a, b) => a + b, 0) / bests.length : 0,
    unlocked: getUnlocked(),
  };
}

/** Suggest what to do next: untried techniques first, then the weakest, then an open challenge. */
export function recommend(sum, challenges, attempts = getAttempts()) {
  const fresh = MODULES.find((m) => !sum.per[m].passed);
  if (fresh)
    return {
      kind: "module",
      module: fresh,
      why: sum.per[fresh].count
        ? "You have tried this one but not yet passed it."
        : "You have not tried this technique yet.",
    };
  const weak = MODULES.filter((m) => (sum.per[m].best ?? 0) < 90).sort(
    (a, b) => sum.per[a].best - sum.per[b].best
  )[0];
  if (weak)
    return {
      kind: "module",
      module: weak,
      why: `Your best score here is ${sum.per[weak].best}. Aim for 90 or more.`,
    };
  const open = challenges.find(
    (c) => !attempts.some((a) => a.challenge === c.id && a.passed)
  );
  if (open)
    return {
      kind: "challenge",
      challenge: open,
      why: "Test yourself without step-by-step instructions.",
    };
  return null;
}
