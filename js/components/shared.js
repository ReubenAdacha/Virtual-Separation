import { esc } from "../utils/helpers.js";
import { storageAvailable } from "../features/storage.js";

export function storageNotice() {
  return `<aside class="notice" role="note">${
    storageAvailable()
      ? ""
      : "<p><strong>Saving is switched off in this browser</strong> (private browsing can do this). Nothing you do here will be kept.</p>"
  }
    <p>Your scores, achievements and lab notebook entries are stored <strong>in your browser on this device only.</strong>. They are not automatically transferred or synchronised to other devices. To keep a copy of your work or move it to another device, use the <a href="progress.html#data">Export</a> option to download a backup that you can import later.</p></aside>`;
}

export function AchievementsHtml(defs, unlocked) {
  return `<ul class="ach-grid" role="list">${defs
    .map(
      (a) => `<li class="ach" data-got="${!!unlocked[
        a.id
      ]}"><span class="ach-mark" aria-hidden="true">${
        unlocked[a.id] ? "★" : "☆"
      }</span>
    <div><strong>${esc(a.name)}</strong><p>${esc(
        a.description
      )}</p><p class="hint">${
        unlocked[a.id]
          ? `Earned ${esc(new Date(unlocked[a.id]).toLocaleDateString())}`
          : "Not yet earned"
      }</p></div></li>`
    )
    .join("")}</ul>`;
}

export const niceKey = (k) =>
  k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
export const fmtDate = (d) =>
  new Date(d).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
export const fmtDur = (s) =>
  s >= 60
    ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`
    : `${Math.round(s)} s`;
