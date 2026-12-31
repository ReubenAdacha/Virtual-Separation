import { loadJSON, esc } from "../utils/helpers.js";
import { recordAttempt } from "./achievements.js";
import { showFeedback } from "../components/feedback-modal.js";
import { newEntry, saveEntry } from "./notebook.js";
import { printHtml, reportHtml } from "./export.js";
import { storage } from "./storage.js";

const CATS = [
  { id: "eq", name: "Equipment selection", max: 15 },
  { id: "asm", name: "Apparatus assembly", max: 20 },
  { id: "proc", name: "Experimental procedure", max: 25 },
  { id: "var", name: "Variable management", max: 15 },
  { id: "res", name: "Results and observations", max: 15 },
  { id: "saf", name: "Laboratory safety", max: 10 },
];
const clamp = (x, max) => Math.max(0, Math.min(max, x));
const r1 = (x) => Math.round(x * 10) / 10;

/** Pure scoring: stats from the workbench, payload from the simulation, quiz fraction 0–1. */
export function scoreAttempt({ stats, payload, quiz, challenge }) {
  const notes = { eq: [], asm: [], proc: [], var: [], res: [], saf: [] };
  const ded = (cat, pts, text) => {
    notes[cat].push({ pts, text });
    return pts;
  };
  let eq = 15,
    asm = 20,
    proc = 25,
    vr = 15,
    saf = 10;
  if (stats.wrongType)
    eq -= ded(
      "eq",
      3 * stats.wrongType,
      `Tried to fit the wrong item ${stats.wrongType} time${
        stats.wrongType > 1 ? "s" : ""
      } (3 points each).`
    );
  if (stats.loose)
    eq -= ded(
      "eq",
      2 * stats.loose,
      `Left ${stats.loose} unneeded item${
        stats.loose > 1 ? "s" : ""
      } on the bench (2 points each).`
    );
  const order = stats.order + stats.occupied;
  if (order)
    asm -= ded(
      "asm",
      2 * order,
      `${order} fitting${
        order > 1 ? "s were" : " was"
      } rejected because of the order or because a position was already full (2 points each).`
    );
  for (const f of payload.faults) {
    const text = `${f.text} (${f.pts} point${f.pts > 1 ? "s" : ""})`;
    if (f.cat === "procedure") proc -= ded("proc", f.pts, text);
    else if (f.cat === "variables") vr -= ded("var", f.pts, text);
    else if (f.cat === "safety") saf -= ded("saf", f.pts, text);
  }
  const hintCost = Math.min(8, stats.hints * (challenge ? 2 : 1));
  if (hintCost)
    proc -= ded(
      "proc",
      hintCost,
      `Asked for ${stats.hints} hint${stats.hints > 1 ? "s" : ""} (${
        challenge ? 2 : 1
      } point${challenge ? "s" : ""} each, up to 8).`
    );
  const refusals = Math.min(4, stats.refusals);
  if (refusals)
    proc -= ded(
      "proc",
      refusals,
      `Pressed Run ${stats.refusals} time${
        stats.refusals > 1 ? "s" : ""
      } before the experiment was ready (1 point each, up to 4).`
    );
  const outcome = clamp(payload.outcome, 1),
    res = 9 * outcome + 6 * quiz;
  notes.res.push({
    pts: 0,
    text: `Experiment outcome: ${payload.summary} (${r1(
      9 * outcome
    )} of 9 points).`,
  });
  notes.res.push({
    pts: 0,
    text: `Scientific understanding: ${Math.round(
      quiz * 3
    )} of 3 questions correct (${r1(6 * quiz)} of 6 points).`,
  });
  const cats = {
    eq: clamp(eq, 15),
    asm: clamp(asm, 20),
    proc: clamp(proc, 25),
    var: clamp(vr, 15),
    res: clamp(res, 15),
    saf: clamp(saf, 10),
  };
  Object.keys(cats).forEach((k) => {
    cats[k] = r1(cats[k]);
  });
  const total = r1(Object.values(cats).reduce((a, b) => a + b, 0));
  const rank =
    total >= 90
      ? "Excellent"
      : total >= 75
      ? "Proficient"
      : total >= 60
      ? "Competent"
      : "Needs more practice";
  return { cats, total, rank, notes };
}

const OPS = { ">=": (a, b) => a >= b, "<=": (a, b) => a <= b };
export function checkChallenge(challenge, metrics) {
  const rows = challenge.criteria.map((c) => ({
    ...c,
    actual: metrics[c.metric],
    ok: metrics[c.metric] != null && OPS[c.op](metrics[c.metric], c.value),
  }));
  return { rows, passed: rows.every((r) => r.ok) };
}

const IMPROVE = {
  eq: "Read the equipment descriptions in the library and identify what each position needs before dragging.",
  asm: "Build from the bottom up: supports first, then what rests on them.",
  proc: 'Re-read the procedure on the learning page and use "Check setup" and the observation console as you go.',
  var: "Revisit the scientific principles: the variables you choose must suit the mixture.",
  res: "Study the results page and the explanations of what happened and why.",
  saf: "Review the safety notes for this technique before you start.",
};

export async function runAssessment({
  root,
  id,
  host,
  payload,
  stats,
  wallSec,
  labSec,
  challenge,
  seed,
}) {
  const [data, ach] = await Promise.all([
    loadJSON(`${root}data/assessments.json`),
    loadJSON(`${root}data/achievements.json`),
  ]);
  const quiz = data[id].quiz;
  const box = document.createElement("section");
  box.className = "assessment";
  box.innerHTML = `<h3>Practical assessment</h3>
    <form class="quiz"><p class="hint">Answer these ${
      quiz.length
    } questions to complete your assessment.</p>
      ${quiz
        .map(
          (q, i) =>
            `<fieldset><legend>${i + 1}. ${esc(q.q)}</legend>${q.options
              .map(
                (o, j) =>
                  `<label><input type="radio" name="q${i}" value="${j}" required> ${esc(
                    o
                  )}</label>`
              )
              .join("")}</fieldset>`
        )
        .join("")}
      <button class="btn btn-primary" type="submit">Submit and see my score</button></form>`;
  host.append(box);
  box.querySelector("form").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const right = quiz.map((q, i) => Number(fd.get(`q${i}`)) === q.answer);
    const fraction = right.filter(Boolean).length / quiz.length;
    const result = scoreAttempt({
      stats,
      payload,
      quiz: fraction,
      challenge: !!challenge,
    });
    const chk = challenge ? checkChallenge(challenge, payload.metrics) : null;
    const attempt = {
      id: `a${Date.now()}`,
      module: id,
      challenge: challenge?.id ?? null,
      passed: chk?.passed ?? null,
      date: new Date().toISOString(),
      score: result.total,
      cats: result.cats,
      hints: stats.hints,
      wallSec: Math.round(wallSec),
      labSec: Math.round(labSec),
      outcome: r1(payload.outcome),
      quiz: r1(fraction),
      metrics: payload.metrics,
    };
    const fresh = recordAttempt(attempt, ach);
    box.innerHTML = `<h3>Practical assessment</h3>
      <p class="score"><strong class="num">${
        result.total
      }</strong> / 100 · ${esc(result.rank)}</p>
      ${
        chk
          ? `<div class="challenge-result" data-pass="${chk.passed}"><h4>${
              chk.passed ? "Challenge complete" : "Challenge not yet met"
            }</h4><ul>${chk.rows
              .map(
                (r) =>
                  `<li data-ok="${r.ok}">${r.ok ? "✓" : "✗"} ${esc(
                    r.label
                  )}: ${Number(r.actual ?? 0).toFixed(
                    r.metric === "escapedMol" ? 3 : 1
                  )} (needed ${r.op} ${r.value})</li>`
              )
              .join("")}</ul></div>`
          : ""
      }
      <div class="table-wrap"><table class="table"><thead><tr><th>Category</th><th>Score</th><th>What cost or earned points</th></tr></thead><tbody>
      ${CATS.map(
        (c) =>
          `<tr><th scope="row">${c.name}</th><td class="num">${
            result.cats[c.id]
          } / ${c.max}</td><td>${
            result.notes[c.id].length
              ? `<ul>${result.notes[c.id]
                  .map((n) => `<li>${esc(n.text)}</li>`)
                  .join("")}</ul>`
              : '<span class="hint">Full marks.</span>'
          }${
            result.cats[c.id] < c.max - 0.05 && c.id !== "res"
              ? `<p class="hint">To improve: ${IMPROVE[c.id]}</p>`
              : ""
          }</td></tr>`
      ).join("")}
      </tbody></table></div>
      <h4>Your answers</h4><ul>${quiz
        .map(
          (q, i) =>
            `<li data-ok="${right[i]}">${right[i] ? "✓" : "✗"} ${esc(q.q)} ${
              right[i]
                ? ""
                : `<br><em>Correct: ${esc(q.options[q.answer])}.</em>`
            } <span class="hint">${esc(q.why)}</span></li>`
        )
        .join("")}</ul>
      <p class="hint">Details: ${stats.hints} hint${
      stats.hints === 1 ? "" : "s"
    }, ${Math.round(wallSec)} s of real time, ${Math.round(
      labSec
    )} s of lab time. This virtual practical does not replace supervised laboratory training.</p>`;
    const rowsText = [
      ...host.querySelectorAll(".table-wrap tbody")[0].querySelectorAll("tr"),
    ].map(
      (r) =>
        `${r.children[0].innerText}: ${r.children[1].innerText}${
          r.children[2]?.innerText ? ` (${r.children[2].innerText})` : ""
        }`
    );
    const diag = [...host.querySelectorAll("[data-diagnosis] li")].map(
      (li) => li.innerText
    );
    const acts = document.createElement("div");
    acts.className = "btn-row";
    acts.innerHTML =
      '<button type="button" class="btn btn-secondary btn-sm" data-nb>Save to my notebook</button><button type="button" class="btn btn-secondary btn-sm" data-print>Print this report</button><a class="btn btn-secondary btn-sm" href="' +
      root +
      'notebook.html">Open the notebook</a>';
    box.append(acts);
    acts.querySelector("[data-nb]").addEventListener("click", (ev) => {
      const entry = newEntry({
        module: id,
        attemptId: attempt.id,
        ...seed?.(),
        results: `${rowsText.join("\n")}\n\nAssessment: ${
          result.total
        } / 100 (${result.rank})${
          diag.length
            ? `\n\nWhat happened and why:\n- ${diag.join("\n- ")}`
            : ""
        }`,
        conclusion: "",
      });
      ev.target.textContent = saveEntry(entry)
        ? "Saved. Write your conclusion in the notebook."
        : "Could not save in this browser";
      ev.target.disabled = true;
    });
    acts.querySelector("[data-print]").addEventListener("click", () =>
      printHtml(
        reportHtml({
          title: seed?.().title ?? id,
          date: attempt.date,
          name: storage.get("profile", {}).name,
          score: result.total,
          rank: result.rank,
          cats: result.cats,
          notes: diag,
          metricsRows: rowsText.map((t) => t.split(/: (.+)/).slice(0, 2)),
        })
      )
    );
    if (fresh.length)
      showFeedback({
        title: "Achievement unlocked",
        tone: "ok",
        intro: "You earned:",
        items: fresh,
      });
  });
}
