// The dashboard's data and the seat model built from it. Views read `S`, change seats through the
// actions below, and re-render when `commit()` notifies them.

import { norm, parseDate } from "./dom.js";
import { saveStore } from "./api.js";

export const S = {
  eventId: null,      // the event shown: its folder in the data directory
  cfg: {},            // data/teams.json
  teams: [],          // cfg.teams
  team: {},           // team id -> team
  emails: { threads: [] },
  event: {},          // event.json: name, place, website, organisers, signature, ... (see eventInfo)
  sheet: [],          // form responses, one object per row
  ovr: { add: [], remove: [], role: {} },
  replies: {},
  group: { draft: null, emails: [] },
  people: new Map(),  // person id (email, or "name:<name>") -> person
  members: new Map(), // "<person id>|<team id>" -> seat
};

/** Where a seat came from. Higher wins when two sources disagree. */
export const SOURCE_RANK = { sheet: 1, tab: 2, website: 3, manual: 4 };
/** Display order inside a team: green (website), yellow (tab), blue (sheet), purple (placed here). */
export const SOURCE_ORDER = { website: 0, tab: 1, sheet: 2, manual: 3 };
export const SOURCE_LABEL = { website: "on website credits", tab: "on Program Team tab", sheet: "marked in sheet 'Selected'", manual: "placed in this dashboard" };

export function setData(d) {
  S.cfg = d.teams;
  S.teams = d.teams.teams;
  S.team = Object.fromEntries(S.teams.map((t) => [t.id, t]));
  S.emails = d.emails && d.emails.threads ? d.emails : { threads: [] };
  S.event = d.event || {};
  S.sheet = d.sheet || [];
  S.ovr = { add: [], remove: [], role: {}, ...d.overrides };
  S.replies = d.replies || {};
  S.group = { draft: null, emails: [], ...d.group };
  build();
}

/** The event's details from event.json, with defaults for what it leaves out. */
export function eventInfo() {
  const e = S.event;
  return {
    name: e.name || "the conference",          // "DjangoCon Europe 2027", used in emails
    place: e.place || "",                       // "Innsbruck"
    website: e.website || "",                   // "2027.djangocon.eu", on the Share image
    organisers: e.organisers || "",             // the organisers' address: CC on welcome emails, To on group emails
    signature: e.signature || "",
    logo: e.logo || null,                       // { light, dark }: image paths under static/, for light and dark backgrounds
    stylesheet: e.stylesheet || null,           // a CSS file under static/ loaded after app.css: the event's colours and fonts
    nearby: e.nearby ? new RegExp(e.nearby, "i") : null, // Autopilot's "lives nearby" signal: places, as a regex
    programTeam: e.programTeam || "programme",  // the team the sheet's Program Team tab fills
  };
}
/** "DjangoCon Europe 2027 in Innsbruck", or just the name when there's no place. */
export const eventAndPlace = () => { const e = eventInfo(); return e.place ? `${e.name} in ${e.place}` : e.name; };

/* ---------- reading the form ---------- */
function teamFromApplied(text) {
  const label = (text || "").split(":")[0].trim().toLowerCase();
  const t = S.teams.find((t) => t.applyLabel && t.applyLabel.toLowerCase() === label);
  return t ? t.id : null;
}
// The Selected column is free text: "yes", "Programme", "CoC lead", ...
const SELECTED_KEYS = [["program", "programme"], ["comm", "communications"], ["coc", "coc"], ["conduct", "coc"], ["support", "support"],
  ["hosp", "support"], ["sponsor", "sponsors"], ["divers", "diversity"], ["financial", "diversity"], ["aid", "diversity"],
  ["girls", "djangogirls"], ["core", "core"]];
function teamFromSelected(s, applied) {
  const v = s.toLowerCase();
  if (["yes", "y", "x", "selected", "true", "ok"].includes(v.replace(/\(.*\)/, "").trim())) return applied;
  for (const [k, id] of SELECTED_KEYS) if (v.includes(k) && S.team[id]) return id;
  return applied;
}

/* ---------- building people and seats ---------- */
export function build() {
  const people = new Map(), members = new Map(), byName = new Map();
  S.people = people; S.members = members;
  const getPerson = (id, name) => {
    if (!people.has(id)) people.set(id, { id, name, email: id.includes("@") ? id : "", applied: [], rows: 0, why: [], ts: null, selected: [] });
    const p = people.get(id);
    if (name && (!p.name || p.name.length < name.length)) p.name = name;
    byName.set(norm(p.name), id);
    return p;
  };
  // 1. form responses
  for (const r of S.sheet) {
    const email = (r["Email"] || "").toLowerCase();
    if (!email) continue;
    const p = getPerson(email, r["Name"]);
    p.rows++;
    const applied = teamFromApplied(r["I'd like to help with"]);
    if (applied && !p.applied.includes(applied)) p.applied.push(applied);
    const why = r["Why should you be chosen?"];
    if (why && !p.why.includes(why)) p.why.push(why);
    const d = parseDate(r["Timestamp"], S.event.dateOrder);
    if (d && (!p.ts || d > p.ts)) p.ts = d;
    if (r["Selected"]) {
      p.selected.push(r["Selected"]);
      const team = teamFromSelected(r["Selected"], applied);
      if (team) addMember(email, team, /lead/i.test(r["Selected"]) ? "lead" : "member", "sheet");
    }
  }
  // 1b. people who applied by email instead of the form (emails.json threads with "applicant": true)
  for (const t of S.emails.threads) {
    const email = (t.email || "").toLowerCase();
    if (!t.applicant || !email) continue;
    const p = getPerson(email, t.person);
    if (p.rows) continue; // also filled in the form: the form wins
    p.rows = 1; p.byEmail = true;
    const team = t.suggest && S.team[t.suggest.team] ? t.suggest.team : null;
    if (team && !p.applied.includes(team)) p.applied.push(team);
    if (t.summary) p.why.push(t.summary);
    const d = t.date ? new Date(t.date) : null;
    if (d && !isNaN(d)) p.ts = d;
  }
  // 2. website credits
  for (const t of S.teams) for (const c of t.credits) {
    const id = c.email ? c.email.toLowerCase() : byName.get(norm(c.name)) || "name:" + norm(c.name);
    addMember(getPerson(id, c.name).id, t.id, c.role || "member", "website");
  }
  // 3. Program Team tab
  const programTeam = eventInfo().programTeam;
  for (const e of S.team[programTeam] ? S.cfg.programTeamTab || [] : []) {
    const id = e.toLowerCase();
    getPerson(id, (S.cfg.knownNames || {})[id] || (people.get(id) || {}).name || id.split("@")[0]);
    addMember(id, programTeam, "member", "tab");
  }
  // 4. changes made in the dashboard
  for (const a of S.ovr.add) if (people.has(a.id)) addMember(a.id, a.team, a.role || "member", "manual", true);
  for (const k of S.ovr.remove) members.delete(k);
  for (const [k, role] of Object.entries(S.ovr.role)) if (members.has(k)) members.get(k).role = role;
}
function addMember(id, team, role, source, force) {
  const k = id + "|" + team;
  const prev = S.members.get(k);
  if (prev && !force && SOURCE_RANK[prev.source] > SOURCE_RANK[source]) { prev.sources.add(source); return; }
  const sources = prev ? prev.sources : new Set();
  sources.add(source);
  S.members.set(k, { id, team, role: prev && prev.role === "lead" ? "lead" : role, source, sources });
}

/* ---------- queries ---------- */
export const seatsOf = (teamId) => [...S.members.values()].filter((m) => m.team === teamId);
export const seatedIds = () => new Set([...S.members.values()].map((m) => m.id));
export const replyStatus = (id) => S.replies[id] && S.replies[id].status;
export const unseatedApplicants = () => { const seated = seatedIds(); return [...S.people.values()].filter((p) => p.rows && !seated.has(p.id)); };
/** Who has had the "not selected" group email: person id -> "queued" | "drafted" | "sent" (the furthest along). */
export function notSelectedNotices() {
  const rank = { queued: 1, drafted: 2, sent: 3 }, out = new Map();
  for (const g of S.group.emails) {
    if (g.audience !== "unseated") continue;
    for (const email of g.bcc) {
      const id = email.toLowerCase();
      if (!out.has(id) || rank[g.status] > rank[out.get(id)]) out.set(id, g.status);
    }
  }
  return out;
}
export const byName = (a, b) => norm(a.name).localeCompare(norm(b.name));
export const sortSeats = (seats) => seats.sort((a, b) => (SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source]) || byName(S.people.get(a.id), S.people.get(b.id)));

/* ---------- changing seats ---------- */
const listeners = [];
/** Views register here to re-render after any change. */
export const subscribe = (fn) => listeners.push(fn);
export function notify() { for (const fn of listeners) fn(); }
export function commit() { build(); notify(); saveStore("overrides", S.ovr); }

function placeOne(id, team, role) {
  const k = id + "|" + team;
  S.ovr.remove = S.ovr.remove.filter((x) => x !== k);
  S.ovr.add = S.ovr.add.filter((a) => !(a.id === id && a.team === team));
  S.ovr.add.push({ id, team, role });
  if (role === "lead") S.ovr.role[k] = "lead";
}
export function place(id, team, role = "member") { placeOne(id, team, role); commit(); }
/** Seat several people at once (Autopilot). */
export function placeMany(entries) { for (const e of entries) placeOne(e.id, e.team, e.role); commit(); }
export function unseat(id, team) {
  const k = id + "|" + team;
  S.ovr.add = S.ovr.add.filter((a) => !(a.id === id && a.team === team));
  delete S.ovr.role[k];
  build();
  if (S.members.has(k)) S.ovr.remove.push(k); // still seated by the sheet, website or tab: hide it
  commit();
}
export function toggleLead(id, team) {
  const k = id + "|" + team;
  const m = S.members.get(k);
  S.ovr.role[k] = m && m.role === "lead" ? "member" : "lead";
  commit();
}
