// Autopilot: suggests seats for applicants still waiting, learning from who the organisers
// marked in the sheet's Selected column. Nothing changes until Apply is pressed.

import { $, el } from "../dom.js";
import { S, seatsOf, seatedIds, placeMany, notify, eventInfo } from "../state.js";
import { saveTarget } from "../api.js";

// Signals read from the "Why should you be chosen?" answers. Their weights are learned below.
const SIGNALS = [
  { key: "conf", short: "Conference experience", label: "Has attended or worked on a Python or Django conference", re: /djangocon|pycon|europython|pydata|django ?girls|in dublin|ndc |devoxx|rsecon|infosecurity/i },
  { key: "organise", short: "Organiser", label: "Has organised or led events or teams", re: /organi[sz](?:ed|ing|er)|\blead(?:ing)?\b|led |coordinat|facilitat|front of house|manag(?:er|ing)/i },
  { key: "volunteer", short: "Volunteered before", label: "Has volunteered at events before", re: /volunteered|volunteering (?:at|for|experience)|active volunteer|experience volunteering/i },
  { key: "contrib", short: "Django/OSS contributor", label: "Contributes to Django or open source", re: /contribut|ticket #|fellow|triage|merger|release manager|open.source|maintain/i },
  { key: "nearby", get short() { return "Near " + (eventInfo().place || "the venue"); }, get label() { return "Lives near " + (eventInfo().place || "the venue"); },
    test: (p) => { const re = eventInfo().nearby; return !!re && re.test(p.why.join(" ")); } }, // places from event.json "nearby"
  { key: "flexible", short: "Open to any role", label: "Says they're happy to help in any role", re: /any capacity|all categories|wherever|any (?:role|team)|number of options|different tasks/i },
  { key: "early", short: "Applied early", label: "Applied in the first two weeks", test: (p) => p.ts && firstTs && p.ts - firstTs < 14 * 864e5 },
];
const TARGETS_KEY = "djc27-targets"; // where sizes used to be kept per browser; now in teams.json
const scoreTag = (score) => el("span", { class: "score", title: "Score: the sum of the weights of the signals in their answer" }, score.toFixed(1));
let firstTs = null, weights = {}, learned = { pos: 0, neg: 0, rows: [] }, targets = {};

const hasSignal = (s, p) => (s.test ? !!s.test(p) : s.re.test(p.why.join(" ")));

function learnWeights() {
  const apps = [...S.people.values()].filter((p) => p.rows);
  firstTs = apps.reduce((m, p) => (p.ts && (!m || p.ts < m) ? p.ts : m), null);
  const pos = apps.filter((p) => p.selected.length), neg = apps.filter((p) => !p.selected.length);
  learned = { pos: pos.length, neg: neg.length, rows: [] };
  for (const s of SIGNALS) {
    const a = pos.filter((p) => hasSignal(s, p)).length, b = neg.filter((p) => hasSignal(s, p)).length;
    // smoothed log odds ratio: how much more common the signal is among selected applicants
    const w = Math.log((a + 0.5) / (pos.length - a + 0.5)) - Math.log((b + 0.5) / (neg.length - b + 0.5));
    weights[s.key] = Math.max(-1, Math.min(3, w));
    learned.rows.push({ s, a, b, w: weights[s.key] });
  }
}
function scoreOf(p) {
  const hits = SIGNALS.filter((s) => hasSignal(s, p));
  return { score: hits.reduce((t, s) => t + weights[s.key], 0), hits: hits.filter((s) => weights[s.key] > 0).sort((x, y) => weights[y.key] - weights[x.key]) };
}

/** Team sizes come from data/teams.json ("target"), the same numbers the Seats tab's fill bars use. */
export function loadTargets() {
  // Sizes used to be kept per browser. Move any that differ into teams.json once, then forget them.
  let old = null;
  try { old = JSON.parse(localStorage.getItem(TARGETS_KEY)); localStorage.removeItem(TARGETS_KEY); } catch (e) { /* private window */ }
  for (const [id, v] of Object.entries(old || {})) {
    if (S.team[id] && Number.isFinite(v) && S.team[id].target !== v) { S.team[id].target = v; saveTarget(id, v); }
  }
  targets = {};
  for (const t of S.teams) if (t.target != null) targets[t.id] = t.target;
}
function setTarget(id, v) {
  targets[id] = v;
  S.team[id].target = v; // the Seats tab reads this
  saveTarget(id, v);
  notify();
}

function buildPlan() {
  learnWeights();
  const seated = seatedIds();
  const count = (id) => new Set(seatsOf(id).map((m) => m.id)).size;
  const slots = {};
  for (const [id, n] of Object.entries(targets)) slots[id] = Math.max(0, n - count(id));
  const pool = [...S.people.values()].filter((p) => p.rows && !seated.has(p.id))
    .map((p) => ({ p, ...scoreOf(p) }))
    .sort((a, b) => b.score - a.score || (a.p.ts || 0) - (b.p.ts || 0));
  const plan = Object.fromEntries(Object.keys(targets).map((id) => [id, []])), wait = {};
  // never re-suggest someone for a team they were removed from
  const removed = new Set(S.ovr.remove);
  const allowed = (id, t) => !removed.has(id + "|" + t);
  // pass 1: seat people in a team they asked for
  const left = [];
  for (const c of pool) {
    const team = c.p.applied.find((t) => slots[t] > 0 && allowed(c.p.id, t));
    if (team) { plan[team].push({ team, via: null, ...c }); slots[team]--; } else left.push(c);
  }
  // pass 2: seats nobody asked for go to people who said they'd help anywhere
  const flex = SIGNALS.find((s) => s.key === "flexible");
  for (const c of left) {
    const open = hasSignal(flex, c.p) && Object.entries(slots).filter(([t, n]) => n > 0 && allowed(c.p.id, t)).sort((a, b) => b[1] - a[1])[0];
    if (open) { plan[open[0]].push({ team: open[0], via: "open to any role", ...c }); slots[open[0]]--; }
    else (wait[c.p.applied[0] || "other"] ||= []).push(c);
  }
  // lead suggestions for teams with an empty lead seat
  const declined = new Set((S.cfg.declinedLead || []).map((e) => e.toLowerCase()));
  const leads = {};
  for (const t of S.teams) {
    if (t.leadSeat === false || seatsOf(t.id).some((m) => m.role === "lead")) continue;
    const cands = [
      ...seatsOf(t.id).map((m) => S.people.get(m.id)).filter((p) => p.rows).map((p) => ({ p, seated: true, ...scoreOf(p) })),
      ...(plan[t.id] || []).map((c) => ({ seated: false, ...c })),
    ].filter((c) => !declined.has(c.p.id) && c.hits.some((s) => s.key === "organise"));
    cands.sort((a, b) => b.score - a.score);
    leads[t.id] = cands[0] || null;
  }
  return { plan, wait, leads, count };
}

/** Plan entries for one team, with the suggested lead marked. */
function entriesFor(id, list, lead) {
  const entries = list.map((c) => ({ id: c.p.id, team: id, role: "member" }));
  if (lead) {
    const le = entries.find((e) => e.id === lead.p.id);
    if (le) le.role = "lead"; else entries.push({ id: lead.p.id, team: id, role: "lead" });
  }
  return entries;
}

export function render() {
  const { plan, wait, leads, count } = buildPlan();
  const total = Object.values(plan).reduce((n, l) => n + l.length, 0);
  const leadN = Object.values(leads).filter(Boolean).length;
  const badge = $("#badge-autopilot"); badge.hidden = !total; badge.textContent = total;
  $("#apnote").textContent = `Suggestions only: nothing changes until you press Apply. Applied people get a purple "placed here" dot in Seats and a welcome email in Replies. ` +
    `${total} applicant${total === 1 ? "" : "s"} suggested for a seat and ${leadN} lead${leadN === 1 ? "" : "s"} proposed.`;

  // what the Selected column says
  $("#aplearn-sub").textContent = `Compares the ${learned.pos} applicants with something in the Selected column against the ${learned.neg} without. A green bar means selected applicants mention it more often, so it raises a score.`;
  $("#aplearn").replaceChildren(...learned.rows.slice().sort((x, y) => y.w - x.w).map(({ s, a, b, w }) => {
    const bar = el("i", { class: w < 0 ? "neg" : "" });
    bar.style.cssText = w >= 0 ? `left:30%;width:${Math.min(70, (w / 3) * 70)}%` : `left:${30 - Math.min(30, -w * 30)}%;width:${Math.min(30, -w * 30)}%`;
    return el("div", { class: "sig" }, el("span", { title: s.label }, s.label),
      el("span", { class: "n" }, `${a}/${learned.pos} vs ${b}/${learned.neg}`), el("div", { class: "wbar", title: "weight " + w.toFixed(2) }, bar));
  }));

  // team sizes
  $("#aptargets").replaceChildren(...Object.keys(targets).map((id) => {
    const inp = el("input", { type: "number", min: "0", max: "99", id: "target-" + id, value: targets[id], "aria-label": S.team[id].name + " team size",
      onchange: () => setTarget(id, Math.max(0, Math.min(99, parseInt(inp.value, 10) || 0))) });
    return el("label", { for: "target-" + id }, el("span", {}, S.team[id].name, el("span", { class: "muted" }, ` (${count(id)} now)`)), inp);
  }));

  // plan per team
  const teamIds = S.teams.filter((t) => targets[t.id] != null || leads[t.id] !== undefined).map((t) => t.id);
  $("#applan").replaceChildren(...teamIds.map((id) => {
    const t = S.team[id], list = plan[id] || [], lead = leads[id], now = count(id), target = targets[id];
    const entries = entriesFor(id, list, lead);
    return el("article", { class: "team" },
      el("div", { class: "team-head" }, el("h3", {}, t.name),
        el("span", { class: "count" }, target != null ? `${now} + ${list.length} → ${now + list.length} of ${target}` : `${now} seated`)),
      leads[id] === undefined ? null : lead
        ? el("div", { class: "lead-sug" }, el("span", {}, "Suggested lead: ", el("strong", {}, lead.p.name), lead.seated ? " (already on the team)" : ""),
            el("button", { class: "btn", onclick: () => placeMany([{ id: lead.p.id, team: id, role: "lead" }]) }, "Make lead"))
        : el("div", { class: "lead-sug" }, "Lead seat is open and no candidate mentions organising experience. Pick one yourself."),
      list.length ? list.map((c) => el("div", { class: "cand" },
        el("div", { class: "info" }, el("strong", {}, c.p.name), scoreTag(c.score),
          el("div", { class: "why-tags" }, c.hits.map((s) => el("span", { class: "tag" }, s.short)),
            c.via ? el("span", { class: "tag mail" }, "asked for " + (S.team[c.p.applied[0]] || {}).name + ", " + c.via) : null,
            !c.hits.length ? el("span", { class: "tag" }, "no strong signals") : null)),
        el("button", { class: "btn", onclick: () => placeMany([{ id: c.p.id, team: id, role: lead && lead.p.id === c.p.id ? "lead" : "member" }]) }, "Seat")))
        : el("div", { class: "muted" }, target != null && now >= target ? "Already at its size." : "No applicants left for this team."),
      entries.length ? el("button", { class: "btn primary", onclick: () => placeMany(entries) }, `Apply ${entries.length} for ${t.name}`) : null);
  }));
  $("#apapplyall").disabled = !total && !leadN;
  $("#apapplyall").onclick = () => {
    const all = Object.keys(plan).flatMap((id) => entriesFor(id, plan[id], leads[id]));
    for (const [id, lead] of Object.entries(leads)) if (lead && !plan[id]) all.push({ id: lead.p.id, team: id, role: "lead" });
    if (all.length) placeMany(all);
  };

  // waitlist
  const wl = Object.entries(wait);
  // A table: one row per person, grouped by the team they asked for, best score first.
  $("#apwait").replaceChildren(...(wl.length ? wl.flatMap(([id, list]) => [
    el("tr", { class: "group" }, el("th", { colspan: 5 }, (S.team[id] || { name: "Other" }).name, el("span", { class: "count" }, `${list.length} waiting`))),
    ...list.map((c, i) => el("tr", {},
      el("td", { class: "rank" }, i + 1),
      el("td", {}, el("strong", {}, c.p.name)),
      el("td", {}, scoreTag(c.score)),
      el("td", {}, el("div", { class: "why-tags" }, c.hits.length ? c.hits.map((s) => el("span", { class: "tag" }, s.short)) : el("span", { class: "muted" }, "No strong signals"))),
      el("td", { class: "act" }, el("button", { class: "btn", onclick: () => placeMany([{ id: c.p.id, team: id, role: "member" }]) }, "Seat anyway")))),
  ]) : [el("tr", {}, el("td", { colspan: 5, class: "empty" }, "No one is waiting."))]));
}
