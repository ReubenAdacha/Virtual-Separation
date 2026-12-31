import { storage } from "./storage.js";
import { getAttempts, getUnlocked, earned, MODULES } from "./achievements.js";
import { listEntries, FIELDS } from "./notebook.js";
import { esc } from "../utils/helpers.js";

export function download(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportAll() {
  let theme = null;
  try {
    theme = localStorage.getItem("rubylabx:theme");
  } catch {
    /* ignore */
  }
  return JSON.stringify(
    {
      app: "Ruby LabX",
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: storage.get("profile", {}),
      preferences: { theme },
      attempts: getAttempts(),
      Achievements: getUnlocked(),
      notebook: listEntries(),
    },
    null,
    2
  );
}

// CSV cells that start with = + - @ could run as formulas in a spreadsheet, so they get a leading apostrophe.
const cell = (v) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
export const toCsv = (header, rows) =>
  [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");

export function attemptsCsv() {
  return toCsv(
    [
      "date",
      "module",
      "challenge",
      "challenge_passed",
      "score",
      "equipment",
      "assembly",
      "procedure",
      "variables",
      "results",
      "safety",
      "hints",
      "real_seconds",
      "lab_seconds",
      "outcome",
      "quiz",
    ],
    getAttempts().map((a) => [
      a.date,
      a.module,
      a.challenge ?? "",
      a.passed ?? "",
      a.score,
      a.cats.eq,
      a.cats.asm,
      a.cats.proc,
      a.cats.var,
      a.cats.res,
      a.cats.saf,
      a.hints,
      a.wallSec,
      a.labSec,
      a.outcome,
      a.quiz,
    ])
  );
}
export function notebookCsv() {
  return toCsv(
    FIELDS.map(([, l]) => l),
    listEntries().map((e) => FIELDS.map(([k]) => e[k]))
  );
}

const num = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;
/** Validate and clean an imported file. Throws a readable Error if it is not a Ruby LabX export. */
export function parseImport(text) {
  let d;
  try {
    d = JSON.parse(text);
  } catch {
    throw new Error("That file is not valid JSON.");
  }
  if (
    !d ||
    d.app !== "Ruby LabX" ||
    !Array.isArray(d.attempts) ||
    !Array.isArray(d.notebook)
  )
    throw new Error("This is not a Ruby LabX export file.");
  const attempts = d.attempts
    .slice(0, 1000)
    .filter(
      (a) =>
        a &&
        typeof a.id === "string" &&
        MODULES.includes(a.module) &&
        num(a.score, 0, 100) &&
        a.cats &&
        typeof a.cats === "object"
    )
    .map((a) => ({
      id: a.id.slice(0, 40),
      module: a.module,
      challenge:
        typeof a.challenge === "string" ? a.challenge.slice(0, 40) : null,
      passed: typeof a.passed === "boolean" ? a.passed : null,
      date:
        typeof a.date === "string"
          ? a.date.slice(0, 40)
          : new Date().toISOString(),
      score: a.score,
      cats: Object.fromEntries(
        ["eq", "asm", "proc", "var", "res", "saf"].map((k) => [
          k,
          num(a.cats[k], 0, 25) ? a.cats[k] : 0,
        ])
      ),
      hints: num(a.hints, 0, 999) ? a.hints : 0,
      wallSec: num(a.wallSec, 0, 1e6) ? a.wallSec : 0,
      labSec: num(a.labSec, 0, 1e7) ? a.labSec : 0,
      outcome: num(a.outcome, 0, 1) ? a.outcome : 0,
      quiz: num(a.quiz, 0, 1) ? a.quiz : 0,
      metrics: {},
    }));
  const notebook = d.notebook
    .slice(0, 500)
    .filter((e) => e && typeof e.id === "string")
    .map((e) => {
      const o = {
        id: e.id.slice(0, 40),
        module: MODULES.includes(e.module) ? e.module : null,
        attemptId:
          typeof e.attemptId === "string" ? e.attemptId.slice(0, 40) : null,
        created: String(e.created ?? "").slice(0, 40),
        updated: String(e.updated ?? "").slice(0, 40),
      };
      FIELDS.forEach(([k]) => {
        o[k] = String(e[k] ?? "").slice(0, 20000);
      });
      return o;
    });
  return {
    attempts,
    notebook,
    theme:
      d.preferences?.theme === "dark" || d.preferences?.theme === "light"
        ? d.preferences.theme
        : null,
    name:
      typeof d.profile?.name === "string" ? d.profile.name.slice(0, 80) : "",
  };
}

/** mode: 'merge' keeps what is here and adds what is new; 'replace' overwrites everything. */
export function applyImport(clean, mode, defs) {
  const mergeBy = (a, b) => {
    const m = new Map(a.map((x) => [x.id, x]));
    b.forEach((x) => m.set(x.id, x));
    return [...m.values()];
  };
  const attempts =
    mode === "replace"
      ? clean.attempts
      : mergeBy(getAttempts(), clean.attempts);
  const notebook =
    mode === "replace"
      ? clean.notebook
      : mergeBy(listEntries(), clean.notebook);
  storage.set("attempts", attempts);
  storage.set("notebook", notebook);
  const unlocked = mode === "replace" ? {} : getUnlocked(),
    now = new Date().toISOString();
  for (const id of earned(attempts))
    if (defs.some((x) => x.id === id) && !unlocked[id]) unlocked[id] = now;
  storage.set("Achievements", unlocked);
  if (clean.name)
    storage.set("profile", { ...storage.get("profile", {}), name: clean.name });
  if (clean.theme) {
    try {
      localStorage.setItem("rubylabx:theme", clean.theme);
    } catch {
      /* ignore */
    }
  }
  return { attempts: attempts.length, notebook: notebook.length };
}

export function resetAll() {
  ["attempts", "Achievements", "notebook", "profile"].forEach((k) =>
    storage.remove(k)
  );
}

/** Print through a dedicated area so only the report is printed. */
export function printHtml(html) {
  document.getElementById("print-area")?.remove();
  const area = document.createElement("div");
  area.id = "print-area";
  area.innerHTML = html;
  document.body.append(area);
  document.body.classList.add("printing");
  const done = () => {
    document.body.classList.remove("printing");
    area.remove();
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  window.print();
  setTimeout(() => {
    if (document.getElementById("print-area")) done();
  }, 60000);
}

export function reportHtml({
  title,
  date,
  name,
  score,
  rank,
  cats,
  notes = [],
  metricsRows = [],
}) {
  const CATS = [
    ["eq", "Equipment selection", 15],
    ["asm", "Apparatus assembly", 20],
    ["proc", "Experimental procedure", 25],
    ["var", "Variable management", 15],
    ["res", "Results and observations", 15],
    ["saf", "Laboratory safety", 10],
  ];
  return `<h1>Ruby LabX practical report</h1><h2>${esc(title)}</h2>
    <p><strong>Date:</strong> ${esc(new Date(date).toLocaleString())}${
    name ? `<br><strong>Student:</strong> ${esc(name)}` : ""
  }</p>
    <p><strong>Score:</strong> ${score} / 100${
    rank ? ` (${esc(rank)})` : ""
  }</p>
    <table><thead><tr><th>Category</th><th>Score</th></tr></thead><tbody>${CATS.map(
      ([k, n, m]) => `<tr><td>${n}</td><td>${cats[k]} / ${m}</td></tr>`
    ).join("")}</tbody></table>
    ${
      metricsRows.length
        ? `<h3>Results</h3><table><tbody>${metricsRows
            .map((r) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`)
            .join("")}</tbody></table>`
        : ""
    }
    ${
      notes.length
        ? `<h3>Notes</h3><ul>${notes
            .map((n) => `<li>${esc(n)}</li>`)
            .join("")}</ul>`
        : ""
    }
    <p class="small">Produced by a virtual simulation. It does not replace supervised practical laboratory work.</p>`;
}
