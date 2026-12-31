import { storage } from "./storage.js";

export const MODULES = [
  "filtration",
  "decantation",
  "evaporation",
  "distillation",
  "crystallization",
  "extraction",
  "centrifugation",
];
const distinct = (list) => new Set(list.map((a) => a.module)).size;

export function earned(attempts) {
  const ok = new Set();
  if (attempts.length >= 1) ok.add("first-experiment");
  if (distinct(attempts.filter((a) => a.cats.eq >= 14.95)) >= 3)
    ok.add("equipment-master");
  if (attempts.some((a) => a.module === "filtration" && a.score >= 90))
    ok.add("filtration-expert");
  if (attempts.some((a) => a.cats.res >= 14.95)) ok.add("precision-scientist");
  if (attempts.filter((a) => a.cats.saf >= 9.95).length >= 3)
    ok.add("safety-champion");
  if (distinct(attempts.filter((a) => a.score >= 75)) >= 4)
    ok.add("separation-specialist");
  const passed = new Set(
    attempts.filter((a) => a.score >= 50).map((a) => a.module)
  );
  if (MODULES.every((m) => passed.has(m))) ok.add("seven-techniques");
  return ok;
}

const validAttempt = (a) =>
  a &&
  typeof a === "object" &&
  MODULES.includes(a.module) &&
  Number.isFinite(a.score) &&
  a.cats &&
  typeof a.cats === "object";
/** Saved attempts, ignoring any entry that is damaged or from a different version. */
export const getAttempts = () => {
  const raw = storage.get("attempts", []);
  return Array.isArray(raw) ? raw.filter(validAttempt) : [];
};
export const getUnlocked = () => {
  const raw = storage.get("Achievements", {});
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
};

export function recordAttempt(attempt, defs) {
  const attempts = [...getAttempts(), attempt].slice(-300);
  storage.set("attempts", attempts);
  const unlocked = getUnlocked(),
    fresh = [];
  for (const id of earned(attempts))
    if (!unlocked[id]) {
      unlocked[id] = attempt.date;
      fresh.push(defs.find((d) => d.id === id)?.name ?? id);
    }
  storage.set("Achievements", unlocked);
  return fresh;
}
