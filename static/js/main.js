// Entry point: loads the data, wires the header buttons and tabs, and re-renders every view on change.

import { $, $$, el, status } from "./dom.js";
import { loadData, loadEvents, setEvent, importSheet, syncSheet } from "./api.js";
import { S, setData, subscribe, eventInfo } from "./state.js";
import * as seats from "./views/seats.js";
import * as autopilot from "./views/autopilot.js";
import * as share from "./views/share.js";
import * as checkin from "./views/checkin.js";
import * as replies from "./views/replies.js";
import * as group from "./views/group.js";
import * as theme from "./theme.js";

const VIEWS = { seats, autopilot, share, checkin, replies, group };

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

/* ---------- events ---------- */
// The event is in the address (?event=<id>), so a link or bookmark opens the right one. Without it, the
// last event used in this browser, or else the first.
const LAST_EVENT = "seats-event";
function remember(id) { try { localStorage.setItem(LAST_EVENT, id); } catch (e) { /* private mode */ } }
function chooseEvent(events) {
  const ids = events.map((e) => e.id);
  const fromUrl = new URLSearchParams(location.search).get("event");
  let last = null;
  try { last = localStorage.getItem(LAST_EVENT); } catch (e) { /* private mode */ }
  return [fromUrl, last].find((id) => id && ids.includes(id)) || ids[0];
}
function switchEvent(id) {
  const url = new URL(location.href);
  url.searchParams.set("event", id);
  remember(id);
  location.assign(url); // a fresh page, so no view keeps state from the other event
}

function showBrand() {
  const ev = eventInfo();
  document.title = `${ev.name} · Volunteer seats`;
  const css = $("#event-css");
  if (ev.stylesheet && css.getAttribute("href") !== ev.stylesheet) css.setAttribute("href", ev.stylesheet);
  else if (!ev.stylesheet) css.removeAttribute("href");
  $("#brand").replaceChildren(...(ev.logo
    ? [el("img", { class: "logo for-light", src: ev.logo.light || ev.logo.dark, alt: ev.name, width: "160", height: "40" }),
      el("img", { class: "logo for-dark", src: ev.logo.dark || ev.logo.light, alt: ev.name, width: "160", height: "40" })]
    : [el("div", { class: "event-name" }, ev.name)]));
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
  showBrand();
  $("#sources").textContent = [`${S.sheet.length} form responses`, S.cfg.snapshot && `credits snapshot ${S.cfg.snapshot}`,
    S.emails.snapshot && `emails snapshot ${S.emails.snapshot}`].filter(Boolean).join(" · ");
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
$("#event").addEventListener("change", (e) => switchEvent(e.target.value));
showView();

async function start() {
  let events;
  try {
    events = await loadEvents();
  } catch (e) {
    $("#banner").replaceChildren(el("div", { class: "banner" }, `Couldn't load the events. (${e.message})`));
    return;
  }
  if (!events.length) {
    $("#banner").replaceChildren(el("div", { class: "banner" }, "No events yet. Each event is a folder in the data directory with at least a teams.json (see README)."));
    return;
  }
  const id = chooseEvent(events);
  S.eventId = id;
  setEvent(id);
  remember(id);
  $("#event").replaceChildren(...events.map((e) => el("option", { value: e.id, selected: e.id === id }, e.name)));
  $("#eventpick").hidden = events.length < 2;
  await load();
}
start();
