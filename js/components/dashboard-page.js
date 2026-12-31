import { loadJSON, esc } from "../utils/helpers.js";
import { getAttempts, MODULES } from "../features/achievements.js";
import { summarise, recommend } from "../features/progress.js";
import { storageNotice, AchievementsHtml, fmtDate } from "./shared.js";

export async function renderDashboard(root) {
  const host = document.getElementById("dashboard-app");
  if (!host) return;
  const [mods, defs, chs] = await Promise.all([
    loadJSON(`${root}data/modules.json`),
    loadJSON(`${root}data/achievements.json`),
    loadJSON(`${root}data/challenges.json`),
  ]);
  const names = Object.fromEntries(mods.map((m) => [m.id, m.name])),
    attempts = getAttempts(),
    sum = summarise(attempts),
    rec = recommend(sum, chs, attempts);
  const unlocked = sum.unlocked,
    earnedList = defs.filter((d) => unlocked[d.id]);
  const recHtml = !attempts.length
    ? `<p>Start with the first technique and work through the seven.</p><a class="btn btn-primary" href="modules/filtration.html">Begin with filtration</a>`
    : rec
    ? rec.kind === "module"
      ? `<p><strong>${esc(names[rec.module])}</strong></p><p>${esc(
          rec.why
        )}</p><a class="btn btn-primary" href="modules/${
          rec.module
        }.html">Open ${esc(names[rec.module])}</a>`
      : `<p><strong>${esc(rec.challenge.title)}</strong></p><p>${esc(
          rec.why
        )}</p><a class="btn btn-primary" href="modules/${
          rec.challenge.module
        }.html?challenge=${rec.challenge.id}">Start the challenge</a>`
    : "<p>You have 90 or more in every technique and have passed every challenge. Excellent work.</p>";
  host.innerHTML = `${storageNotice()}
    <div class="grid grid-2">
      <section class="card"><h2>Learning progress</h2><p class="stat-big"><strong class="num">${
        sum.completed
      }</strong> of 7 Techniques Completed</p>
        <div class="progress" role="progressbar" aria-label="Techniques completed" aria-valuemin="0" aria-valuemax="7" aria-valuenow="${
          sum.completed
        }"><span style="width:${(sum.completed / 7) * 100}%"></span></div>
        <p class="hint">A technique counts as completed when an assessed attempt scores 50 or more. ${
          sum.attempts ? `Average Best Score: ${sum.avgBest.toFixed(0)}.` : ""
        }</p></section>
      <section class="card"><h2>Recommended next</h2>${recHtml}</section>
    </div>
    <section class="card"><h2>Recent activity</h2>${
      attempts.length
        ? `<ul class="activity" role="list">${[...attempts]
            .reverse()
            .slice(0, 5)
            .map(
              (a) =>
                `<li><span>${esc(fmtDate(a.date))}</span><span>${esc(
                  names[a.module]
                )}${
                  a.challenge ? " (challenge)" : ""
                }</span><strong class="num">${a.score}</strong></li>`
            )
            .join(
              ""
            )}</ul><p><a href="progress.html">See the full history</a></p>`
        : "<p>Nothing yet. Your assessed experiments will appear here.</p>"
    }</section>
    <section class="card"><h2>Achievements <span class="hint">${
      earnedList.length
    } of ${defs.length}</span></h2>${AchievementsHtml(defs, unlocked)}</section>
    <section aria-labelledby="dm"><h2 id="dm">Available modules</h2><div class="grid grid-modules">${MODULES.map(
      (m, i) => {
        const p = sum.per[m];
        return `<a class="card module-card" href="modules/${m}.html"><h3><span class="idx" aria-hidden="true">${
          i + 1
        }</span>${esc(
          names[m]
        )}</h3><div class="progress" role="progressbar" aria-label="${esc(
          names[m]
        )} best score" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${
          p.best ?? 0
        }"><span style="width:${p.best ?? 0}%"></span></div><p>${
          p.count
            ? `Best score ${p.best} · ${p.count} attempt${
                p.count > 1 ? "s" : ""
              }`
            : "Not started"
        }</p></a>`;
      }
    ).join("")}</div></section>`;
}
