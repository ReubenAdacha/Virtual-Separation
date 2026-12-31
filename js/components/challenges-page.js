import { loadJSON, esc } from "../utils/helpers.js";
import { getAttempts } from "../features/achievements.js";

export async function renderChallenges(root) {
  const grid = document.getElementById("challenge-grid");
  if (!grid) return;
  try {
    const [list, mods] = await Promise.all([
      loadJSON(`${root}data/challenges.json`),
      loadJSON(`${root}data/modules.json`),
    ]);
    const names = Object.fromEntries(mods.map((m) => [m.id, m.name]));
    const attempts = getAttempts().filter((a) => a.challenge);
    grid.innerHTML = list
      .map((c) => {
        const mine = attempts.filter((a) => a.challenge === c.id);
        const done = mine.some((a) => a.passed),
          best = mine.length ? Math.max(...mine.map((a) => a.score)) : null;
        return `<article class="card challenge-card">
        <p class="eyebrow">${esc(names[c.module])} · ${esc(c.level)}</p>
        <h3>${esc(c.title)}</h3><p>${esc(c.scenario)}</p>
        <p class="hint"><strong>Goal:</strong> ${esc(c.goal)}</p>
        <p class="status ${done ? "is-ok" : mine.length ? "is-warn" : ""}">${
          done
            ? `Completed · best score ${best}`
            : mine.length
            ? `Attempted ${mine.length}× · best score ${best}`
            : "Not attempted"
        }</p>
        <a class="btn btn-primary btn-sm" href="${root}modules/${
          c.module
        }.html?challenge=${c.id}">${
          mine.length ? "Try again" : "Start the challenge"
        }</a></article>`;
      })
      .join("");
  } catch {
    grid.innerHTML =
      '<p class="card">Challenges could not load. Please check your internet connection and reload the page.</p>';
  }
}
