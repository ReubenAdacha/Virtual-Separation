import { esc } from "../utils/helpers.js";
import {
  FIELDS,
  listEntries,
  saveEntry,
  deleteEntry,
  newEntry,
  entryToText,
} from "../features/notebook.js";
import { download, printHtml } from "../features/export.js";
import { storageNotice, fmtDate } from "./shared.js";

export function renderNotebook(root) {
  const host = document.getElementById("notebook-app");
  if (!host) return;
  let current = null,
    timer = null,
    armed = null;
  host.innerHTML = `${storageNotice()}<div class="notebook"><aside class="nb-list" aria-label="Notebook entries"><button class="btn btn-primary btn-sm" data-new>New entry</button><ul role="list" data-list></ul></aside><section class="nb-editor" data-editor></section></div>`;
  const $ = (s) => host.querySelector(s);

  function renderList() {
    const list = listEntries().sort((a, b) =>
      (b.updated || "").localeCompare(a.updated || "")
    );
    $("[data-list]").innerHTML = list.length
      ? list
          .map(
            (e) =>
              `<li><button type="button" class="nb-item" data-id="${esc(
                e.id
              )}" aria-current="${current?.id === e.id}"><strong>${esc(
                e.title || "Untitled entry"
              )}</strong><span>${esc(e.date || "")}${
                e.module ? ` · ${esc(e.module)}` : ""
              }</span></button></li>`
          )
          .join("")
      : '<li class="hint">No entries yet.</li>';
  }
  function renderEditor() {
    const ed = $("[data-editor]");
    if (!current) {
      ed.innerHTML =
        '<div class="card empty"><h2>Your lab notebook</h2><p>Use your lab notebook to document each practical you complete. Record the aim of the experiment, materials used, procedure followed, observations made, results obtained and your final conclusion.</p> <p> You can create a new notebook entry whenever you start a practical. You can also complete an experiment and select <strong>"Save to my notebook"</strong> to create an entry with your observations already filled in. You can then review and add any other details needed. </p></div>';
      return;
    }
    ed.innerHTML = `<form class="nb-form" novalidate>${FIELDS.map(
      ([k, label, type]) => {
        const id = `nb-${k}`;
        return `<div class="nb-field"><label for="${id}">${label}</label>${
          type === "textarea"
            ? `<textarea id="${id}" name="${k}" rows="${
                k === "observations" || k === "procedure" ? 8 : 4
              }">${esc(current[k] || "")}</textarea>`
            : `<input id="${id}" name="${k}" type="${
                type === "date" ? "date" : "text"
              }" value="${esc(current[k] || "")}">`
        }</div>`;
      }
    ).join("")}
      <div class="btn-row"><span class="status is-ok" role="status" data-saved>Saved</span>
      <button type="button" class="btn btn-secondary btn-sm" data-print>Print</button>
      <button type="button" class="btn btn-secondary btn-sm" data-txt>Download as text</button>
      <button type="button" class="btn btn-secondary btn-sm" data-del>Delete entry</button></div></form>`;
  }
  function select(entry) {
    current = entry;
    renderList();
    renderEditor();
  }
  function persist() {
    const ok = saveEntry(current);
    const st = $("[data-saved]");
    if (st) {
      st.textContent = ok
        ? `Saved ${new Date().toLocaleTimeString()}`
        : "Could not save in this browser";
      st.className = `status ${ok ? "is-ok" : "is-error"}`;
    }
    renderList();
  }

  host.addEventListener("click", (e) => {
    if (e.target.closest("[data-new]")) {
      const n = newEntry();
      saveEntry(n);
      select(n);
      $("#nb-title")?.focus();
      return;
    }
    const item = e.target.closest(".nb-item");
    if (item) {
      select(listEntries().find((x) => x.id === item.dataset.id));
      return;
    }
    if (!current) return;
    if (e.target.closest("[data-print]")) {
      printHtml(
        `<h1>Lab notebook</h1><h2>${esc(
          current.title || "Untitled entry"
        )}</h2>${FIELDS.slice(1)
          .map(([k, l]) => `<h3>${l}</h3><pre>${esc(current[k] || "–")}</pre>`)
          .join("")}<p class="small">Printed from Ruby LabX on ${esc(
          new Date().toLocaleDateString()
        )}.</p>`
      );
    } else if (e.target.closest("[data-txt]")) {
      download(
        `${(current.title || "notebook-entry")
          .replace(/[^a-z0-9]+/gi, "-")
          .toLowerCase()}.txt`,
        entryToText(current),
        "text/plain"
      );
    } else if (e.target.closest("[data-del]")) {
      const b = e.target.closest("[data-del]");
      if (armed !== current.id) {
        armed = current.id;
        b.textContent = "Click again to delete";
        setTimeout(() => {
          armed = null;
          if (b.isConnected) b.textContent = "Delete entry";
        }, 4000);
        return;
      }
      deleteEntry(current.id);
      armed = null;
      const rest = listEntries();
      select(rest[0] ?? null);
    }
  });
  host.addEventListener("input", (e) => {
    if (!current || !e.target.name) return;
    current[e.target.name] = e.target.value;
    $("[data-saved]").textContent = "Saving…";
    clearTimeout(timer);
    timer = setTimeout(persist, 400);
  });
  window.addEventListener("pagehide", () => {
    if (timer) {
      clearTimeout(timer);
      persist();
    }
  });

  const entries = listEntries(),
    wanted = location.hash.slice(1);
  select(
    entries.find((x) => x.id === wanted) ??
      entries.sort((a, b) =>
        (b.updated || "").localeCompare(a.updated || "")
      )[0] ??
      null
  );
}
