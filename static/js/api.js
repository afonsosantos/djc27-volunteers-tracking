// Talking to the FastAPI server (src/dashboard/app.py).

import { status } from "./dom.js";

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

/** Everything the page needs: teams, emails, event, sheet rows and the three stores. */
export const loadData = () => call("GET", "api/data");

/** Save overrides, replies or group. The server checks the shape before writing data/<name>.json. */
export async function saveStore(name, obj) {
  try {
    await call("PUT", "api/stores/" + name, JSON.stringify(obj));
    status("#savestate", "Saved to data/" + name + ".json");
  } catch (e) {
    status("#savestate", "Couldn't save: " + e.message, true);
  }
}

/** Set a team's size (target) in data/teams.json. */
export async function saveTarget(teamId, target) {
  try {
    await call("PUT", `api/teams/${encodeURIComponent(teamId)}/target`, JSON.stringify({ target }));
    status("#savestate", "Saved to data/teams.json");
  } catch (e) {
    status("#savestate", "Couldn't save: " + e.message, true);
  }
}

export const importSheet = (text) => call("PUT", "api/sheet", text, "text/csv");
export const syncSheet = () => call("POST", "api/sync-sheet");
