// Entry point: loads the data, wires the header buttons and tabs, and re-renders every view on change.

import { $, $$, el, status } from "./dom.js";
import { loadData, importSheet, syncSheet } from "./api.js";
import { S, setData, subscribe } from "./state.js";
import * as seats from "./views/seats.js";
import * as autopilot from "./views/autopilot.js";
import * as share from "./views/share.js";
import * as replies from "./views/replies.js";
import * as group from "./views/group.js";
import * as theme from "./theme.js";

const VIEWS = { seats, autopilot, share, replies, group };

function renderAll() { for (const v of Object.values(VIEWS)) v.render(); }

/* ---------- tabs ---------- */
function currentView() { const h = location.hash.slice(1); return h in VIEWS ? h : "seats"; }
function showView() {
  const v = currentView();
  for (const name of Object.keys(VIEWS)) $("#view-" + name).hidden = name !== v;
  for (const a of $$("nav.tabs a")) {
    if (a.dataset.view === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
}

/* ---------- loading ---------- */
async function load() {
  $("#banner").replaceChildren();
  try {
    setData(await loadData());
  } catch (e) {
    $("#banner").replaceChildren(el("div", { class: "banner" }, `Couldn't load the data. Run \`uv run dashboard\` in this folder and open http://localhost:8027. (${e.message})`));
    return;
  }
  $("#sources").textContent = `${S.sheet.length} form responses · credits snapshot ${S.cfg.snapshot} · emails snapshot ${S.emails.snapshot}`;
  seats.setTeams();
  autopilot.loadTargets();
  renderAll();
}

/* ---------- header buttons ---------- */
async function onSync() {
  const btn = $("#sync");
  btn.disabled = true; btn.textContent = "Updating…";
  try {
    const j = await syncSheet();
    await load();
    const name = (e) => (S.people.get(e) || {}).name || e;
    const changed = j.selectedChanges.map((c) => `${name(c.email)}: ${c.from || "—"} → ${c.to || "—"}`);
    status("#savestate", [
      `Sheet updated: ${j.rows} responses`, j.newRows ? `${j.newRows} new` : "no new ones",
      changed.length ? "Selected changed for " + changed.join("; ") : "Selected unchanged",
      j.programTeam != null ? `Program Team tab: ${j.programTeam}` : null,
    ].filter(Boolean).join(" · "));
  } catch (e) {
    status("#savestate", e.message, true);
  } finally { btn.disabled = false; btn.textContent = "Update from Google Sheets"; }
}

async function onImport(e) {
  const f = e.target.files[0];
  if (!f) return;
  try {
    await importSheet(await f.text());
    status("#savestate", "Imported " + f.name);
    await load();
  } catch (err) { status("#savestate", "Import failed: " + err.message, true); }
  e.target.value = "";
}

for (const v of Object.values(VIEWS)) v.init?.();
theme.init();
subscribe(renderAll);
// a new tab starts at its top, not wherever the last one was scrolled to
window.addEventListener("hashchange", () => { showView(); window.scrollTo(0, 0); });
$("#reload").addEventListener("click", load);
$("#sync").addEventListener("click", onSync);
$("#csvfile").addEventListener("change", onImport);
showView();
load();
