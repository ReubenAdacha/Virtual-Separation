import { loadJSON, esc } from "../utils/helpers.js";
import { getAttempts, MODULES } from "../features/achievements.js";
import { summarise, CAT_NAMES } from "../features/progress.js";
import { loadChartJs } from "../core/results-manager.js";
import {
  download,
  exportAll,
  attemptsCsv,
  notebookCsv,
  parseImport,
  applyImport,
  resetAll,
  printHtml,
  reportHtml,
} from "../features/export.js";
import { storage } from "../features/storage.js";
import {
  storageNotice,
  AchievementsHtml,
  niceKey,
  fmtDate,
  fmtDur,
} from "./shared.js";

const rankOf = (s) =>
  s >= 90
    ? "Excellent"
    : s >= 75
    ? "Proficient"
    : s >= 60
    ? "Competent"
    : "Needs more practice";

export async function renderProgress(root) {
  const host = document.getElementById("progress-app");
  if (!host) return;
  const [mods, defs, chs] = await Promise.all([
    loadJSON(`${root}data/modules.json`),
    loadJSON(`${root}data/achievements.json`),
    loadJSON(`${root}data/challenges.json`),
  ]);
  const names = Object.fromEntries(mods.map((m) => [m.id, m.name])),
    chTitle = Object.fromEntries(chs.map((c) => [c.id, c.title]));
  const draw = async () => {
    const attempts = getAttempts(),
      sum = summarise(attempts);
    const total = Object.values(sum.cats).length;
    host.innerHTML = `${storageNotice()}
      <section class="stat-row" aria-label="Summary">
        <div class="stat"><strong class="num">${
          sum.completed
        } / 7</strong><span>Techniques Completed</span></div>
        <div class="stat"><strong class="num">${
          sum.attempts
        }</strong><span>Asessed Attempts</span></div>
        <div class="stat"><strong class="num">${
          sum.attempts ? sum.avgBest.toFixed(0) : "–"
        }</strong><span>Average Best Score</span></div>
        <div class="stat"><strong class="num">${
          Object.keys(sum.unlocked).length
        } / ${defs.length}</strong><span>Achievements</span></div>
      </section>
      <section class="card"><h2>Completed modules and scores</h2><div class="table-wrap"><table class="table"><thead><tr><th>Technique</th><th>Attempts</th><th>Best</th><th>Latest</th><th>Status</th></tr></thead><tbody>
      ${MODULES.map((m) => {
        const p = sum.per[m];
        return `<tr><th scope="row"><a href="modules/${m}.html">${esc(
          names[m]
        )}</a></th><td class="num">${p.count}</td><td class="num">${
          p.best ?? "–"
        }</td><td class="num">${p.last ?? "–"}</td><td>${
          p.passed
            ? '<span class="status is-ok">Completed</span>'
            : p.count
            ? '<span class="status is-warn">Below 50</span>'
            : '<span class="status">Not started</span>'
        }</td></tr>`;
      }).join("")}</tbody></table></div></section>
      <section class="card"><h2>Practical performance</h2>${
        attempts.length
          ? `<p class="hint">Average score in each category across all your attempts.</p><div class="bars">${Object.keys(
              CAT_NAMES
            )
              .map(
                (k) =>
                  `<div class="bar-row"><span>${
                    CAT_NAMES[k]
                  }</span><div class="bar" role="img" aria-label="${
                    CAT_NAMES[k]
                  }: ${sum.cats[k].toFixed(1)} of ${
                    sum.catMax[k]
                  }"><i style="width:${
                    (sum.cats[k] / sum.catMax[k]) * 100
                  }%"></i></div><span class="num">${sum.cats[k].toFixed(1)} / ${
                    sum.catMax[k]
                  }</span></div>`
              )
              .join("")}</div>
        <div class="chart-box"><canvas id="score-chart" role="img" aria-label="Score for each attempt over time"></canvas></div>`
          : "<p>Finish and assess an experiment to see your performance here.</p>"
      }</section>
      <section class="card"><h2>Achievements</h2>${AchievementsHtml(
        defs,
        sum.unlocked
      )}</section>
      <section class="card"><h2>Learning history</h2>${
        attempts.length
          ? `<div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th>Technique</th><th>Score</th><th>Hints</th><th>Time</th><th><span class="sr-only">Report</span></th></tr></thead><tbody>
        ${[...attempts]
          .reverse()
          .slice(0, 100)
          .map(
            (a) =>
              `<tr><td>${esc(fmtDate(a.date))}</td><td>${esc(names[a.module])}${
                a.challenge
                  ? `<br><span class="hint">Challenge: ${esc(
                      chTitle[a.challenge] ?? a.challenge
                    )} · ${a.passed ? "passed" : "not met"}</span>`
                  : ""
              }</td><td class="num">${a.score}</td><td class="num">${
                a.hints
              }</td><td class="num">${esc(
                fmtDur(a.wallSec)
              )}</td><td><button class="btn btn-secondary btn-sm" data-report="${esc(
                a.id
              )}">Print report</button></td></tr>`
          )
          .join("")}</tbody></table></div>`
          : '<p>No attempts yet. <a href="modules.html">Choose a technique</a> to begin.</p>'
      }</section>
      <section class="card" id="data"><h2>Your data</h2>
        <p>Back up your progress, move it to another device, or start again. Files stay on your device; nothing is uploaded.</p>
        <div class="field"><label for="student-name">Your name (printed on reports)</label><input id="student-name" type="text" maxlength="80" value="${esc(
          storage.get("profile", {}).name ?? ""
        )}"></div>
        <div class="btn-row"><button class="btn btn-primary btn-sm" data-export>Export everything (JSON)</button><button class="btn btn-secondary btn-sm" data-csv-a>Attempts (CSV)</button><button class="btn btn-secondary btn-sm" data-csv-n>Notebook (CSV)</button></div>
        <form class="import" data-import><h3>Import a backup</h3><div class="field"><label for="imp-file">Ruby LabX export file</label><input id="imp-file" type="file" accept="application/json,.json" required></div>
        <fieldset><legend>If this device already has data</legend><label><input type="radio" name="mode" value="merge" checked> Merge: keep what is here and add what is new</label><label><input type="radio" name="mode" value="replace"> Replace everything with the file</label></fieldset>
        <button class="btn btn-secondary btn-sm" type="submit">Import</button><p class="hint" role="status" data-msg></p></form>
        <div class="btn-row"><button class="btn btn-secondary btn-sm" data-reset>Erase all my data</button></div></section>`;
    if (attempts.length)
      loadChartJs(root)
        .then((Chart) => {
          const text = getComputedStyle(document.body).color,
            c = host.querySelector("#score-chart");
          if (!c) return;
          new Chart(c, {
            type: "line",
            data: {
              datasets: [
                {
                  label: "Score",
                  data: attempts.map((a, i) => ({ x: i + 1, y: a.score })),
                  borderColor: "#D4145A",
                  backgroundColor: "#D4145A",
                  tension: 0.2,
                  pointRadius: 3,
                },
              ],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              animation: false,
              parsing: false,
              scales: {
                x: {
                  type: "linear",
                  title: { display: true, text: "Attempt number", color: text },
                  ticks: { color: text, precision: 0 },
                },
                y: {
                  min: 0,
                  max: 100,
                  title: { display: true, text: "Score", color: text },
                  ticks: { color: text },
                },
              },
              plugins: { legend: { display: false } },
            },
          });
        })
        .catch(() => {});
  };
  await draw();

  host.addEventListener("click", (e) => {
    const t = (s) => e.target.closest(s);
    if (t("[data-export]"))
      download(
        `ruby-labx-backup-${new Date().toISOString().slice(0, 10)}.json`,
        exportAll()
      );
    else if (t("[data-csv-a]"))
      download("ruby-labx-attempts.csv", attemptsCsv(), "text/csv");
    else if (t("[data-csv-n]"))
      download("ruby-labx-notebook.csv", notebookCsv(), "text/csv");
    else if (t("[data-report]")) {
      const a = getAttempts().find(
        (x) => x.id === t("[data-report]").dataset.report
      );
      if (!a) return;
      printHtml(
        reportHtml({
          title: `${names[a.module]}${
            a.challenge ? `: ${chTitle[a.challenge] ?? ""}` : ""
          }`,
          date: a.date,
          name: storage.get("profile", {}).name,
          score: a.score,
          rank: rankOf(a.score),
          cats: a.cats,
          metricsRows: Object.entries(a.metrics ?? {})
            .filter(([, v]) => typeof v === "number")
            .map(([k, v]) => [niceKey(k), Number(v).toFixed(2)])
            .concat([
              ["Hints used", a.hints],
              ["Time", fmtDur(a.wallSec)],
            ]),
        })
      );
    } else if (t("[data-reset]")) {
      const b = t("[data-reset]");
      if (b.dataset.armed) {
        resetAll();
        draw();
        return;
      }
      b.dataset.armed = "1";
      b.textContent = "Click again to erase everything";
      setTimeout(() => {
        if (b.isConnected) {
          delete b.dataset.armed;
          b.textContent = "Erase all my data";
        }
      }, 4000);
    }
  });
  host.addEventListener("input", (e) => {
    if (e.target.id === "student-name")
      storage.set("profile", {
        ...storage.get("profile", {}),
        name: e.target.value.slice(0, 80),
      });
  });
  host.addEventListener("submit", async (e) => {
    if (!e.target.matches("[data-import]")) return;
    e.preventDefault();
    const msg = e.target.querySelector("[data-msg]"),
      file = e.target.querySelector("input[type=file]").files[0];
    try {
      if (file.size > 5e6)
        throw new Error("That file is too large to be a Ruby LabX export.");
      const clean = parseImport(await file.text()),
        r = applyImport(clean, new FormData(e.target).get("mode"), defs);
      await draw();
      host.querySelector(
        "[data-msg]"
      ).textContent = `Imported. You now have ${r.attempts} attempts and ${r.notebook} notebook entries.`;
    } catch (err) {
      msg.textContent = err.message;
      msg.dataset.error = "true";
    }
  });
}
