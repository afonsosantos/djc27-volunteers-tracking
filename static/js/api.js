// Talking to the FastAPI server (src/dashboard/app.py). Everything but the list of events belongs to
// one event; setEvent() picks which.

import { status } from "./dom.js";

let base = null; // "api/events/<id>/"

async function call(method, path, body, contentType = "application/json") {
  let r;
  try {
    r = await fetch(path, { method, cache: "no-store", headers: body != null ? { "Content-Type": contentType } : {}, body });
  } catch (e) {
    throw new Error("The server isn't running. Start it with `uv run dashboard`.");
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `${path}: ${r.status}`);
  return j;
}
const ev = (method, path, body, contentType) => {
  if (!base) throw new Error("No event chosen.");
  return call(method, base + path, body, contentType);
};

/** The events this server holds: [{id, name}]. */
export const loadEvents = () => call("GET", "api/events");
export function setEvent(id) { base = `api/events/${encodeURIComponent(id)}/`; }

/** Everything the page needs for the event: teams, emails, event, sheet rows and the three stores. */
export const loadData = () => ev("GET", "data");

/** Save overrides, replies or group. The server checks the shape before writing <name>.json. */
export async function saveStore(name, obj) {
  try {
    await ev("PUT", "stores/" + name, JSON.stringify(obj));
    status("#savestate", "Saved " + name + ".json");
  } catch (e) {
    status("#savestate", "Couldn't save: " + e.message, true);
  }
}

/** Set a team's size (target) in teams.json. */
export async function saveTarget(teamId, target) {
  try {
    await ev("PUT", `teams/${encodeURIComponent(teamId)}/target`, JSON.stringify({ target }));
    status("#savestate", "Saved teams.json");
  } catch (e) {
    status("#savestate", "Couldn't save: " + e.message, true);
  }
}

export const importSheet = (text) => ev("PUT", "sheet", text, "text/csv");
export const syncSheet = () => ev("POST", "sync-sheet");
