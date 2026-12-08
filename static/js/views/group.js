// Group email: one email to many volunteers. Queued emails are turned into a single Gmail draft by
// Claude: To 2027@djangocon.eu, everyone in BCC. Stored in data/group.json.

import { $, $$, el, norm, fmtDate, status, safeUrl } from "../dom.js";
import { S, replyStatus } from "../state.js";
import { saveStore } from "../api.js";

const TO = "2027@djangocon.eu";
const AUDIENCE = { all: "Members and leads", members: "Members only", leads: "Leads only" };
let saveTimer = null;

function save(debounced = false) {
  clearTimeout(saveTimer);
  if (debounced) saveTimer = setTimeout(() => saveStore("group", S.group), 600);
  else saveStore("group", S.group);
}

/** The email being written. Starts with every team except Core. */
function draft() {
  S.group.draft ||= {
    audience: "all",
    teams: S.teams.filter((t) => t.id !== "core").map((t) => t.id),
    subject: "DjangoCon Europe 2027: information for volunteers",
    body: "Hi everyone,\n\n\n\nBest,\n" + (S.event.signature || ""),
  };
  return S.group.draft;
}

/** People in the chosen teams with the chosen role, minus anyone who declined. One entry per person. */
function recipients(d) {
  const byId = new Map();
  for (const m of S.members.values()) {
    if (!d.teams.includes(m.team) || replyStatus(m.id) === "declined") continue;
    if (!byId.has(m.id)) byId.set(m.id, { p: S.people.get(m.id), seats: [] });
    byId.get(m.id).seats.push(m);
  }
  return [...byId.values()]
    .filter(({ seats }) => d.audience === "all" || (d.audience === "leads") === seats.some((m) => m.role === "lead"))
    .sort((a, b) => norm(a.p.name).localeCompare(norm(b.p.name)));
}

export function init() {
  for (const b of $$("[data-gaud]")) b.addEventListener("click", () => { draft().audience = b.dataset.gaud; render(); save(); });
  $("#gsubj").addEventListener("input", (e) => { draft().subject = e.target.value; save(true); });
  $("#gbody").addEventListener("input", (e) => { draft().body = e.target.value; save(true); });
  $("#gcopy").addEventListener("click", async () => {
    const emails = recipients(draft()).map((r) => r.p.email).filter(Boolean);
    try { await navigator.clipboard.writeText(emails.join(", ")); status("#gstate", `Copied ${emails.length} addresses`); }
    catch (e) { status("#gstate", "Couldn't copy", true); }
  });
  $("#gqueue").addEventListener("click", () => {
    const d = draft(), rs = recipients(d);
    if (!d.subject.trim() || !d.body.trim()) { status("#gstate", "Write a subject and an email first", true); return; }
    const now = new Date().toISOString();
    S.group.emails.push({
      id: "g" + Date.now(), created: now, updated: now, status: "queued",
      audience: d.audience, teams: [...d.teams], subject: d.subject, body: d.body,
      to: [TO], bcc: rs.map((r) => r.p.email).filter(Boolean), missing: rs.filter((r) => !r.p.email).map((r) => r.p.name),
    });
    status("#gstate", "Queued. Ask Claude to create the queued Gmail drafts.");
    render(); save();
  });
}

export function render() {
  const d = draft();
  for (const b of $$("[data-gaud]")) b.setAttribute("aria-pressed", b.dataset.gaud === d.audience ? "true" : "false");
  $("#gteams").replaceChildren(...S.teams.map((t) => {
    const cb = el("input", { type: "checkbox", value: t.id, checked: d.teams.includes(t.id),
      onchange: () => { d.teams = S.teams.map((x) => x.id).filter((id) => (id === t.id ? cb.checked : d.teams.includes(id))); render(); save(); } });
    return el("label", {}, cb, t.name);
  }));
  // don't overwrite what's being typed
  if (document.activeElement !== $("#gsubj")) $("#gsubj").value = d.subject;
  if (document.activeElement !== $("#gbody")) $("#gbody").value = d.body;

  const rs = recipients(d), withEmail = rs.filter((r) => r.p.email), noEmail = rs.filter((r) => !r.p.email);
  $("#grcount").textContent = `${withEmail.length} ${withEmail.length === 1 ? "person gets" : "people get"} it (BCC)`;
  $("#grlist").replaceChildren(...(rs.length ? rs.map(({ p, seats }) => el("div", { class: "r" },
    el("span", {}, p.name, p.email ? null : el("span", { class: "muted" }, " · no email")),
    el("span", {}, seats.map((m) => S.team[m.team].name + (m.role === "lead" ? " (lead)" : "")).join(", "))))
    : [el("div", { class: "muted" }, "No one matches. Pick at least one team.")]));
  $("#grmissing").textContent = noEmail.length ? `No email address for ${noEmail.map((r) => r.p.name).join(", ")}, so they won't get it.` : "";
  $("#gqueue").disabled = !withEmail.length;
  renderHistory(d);
}

function renderHistory(d) {
  const hist = [...S.group.emails].reverse();
  const teamNames = (ids) => ids.map((id) => (S.team[id] || { name: id }).name).join(", ");
  $("#ghistory").replaceChildren(...(hist.length ? hist.map((g) => {
    const url = safeUrl(g.draftUrl);
    return el("div", { class: "reply" },
      el("div", { class: "head" }, el("strong", {}, g.subject), el("span", { class: "pill " + g.status }, g.status)),
      el("div", { class: "meta" }, `${AUDIENCE[g.audience]} · ${teamNames(g.teams)} · ${g.bcc.length} people · ${fmtDate(new Date(g.created))}`),
      el("div", { class: "meta" }, g.body.split("\n").filter(Boolean).slice(0, 2).join(" ").slice(0, 200)),
      el("div", { class: "row" },
        g.status === "drafted" ? el("button", { class: "btn", onclick: () => { g.status = "sent"; g.updated = new Date().toISOString(); render(); save(); } }, "Mark sent") : null,
        g.status === "queued" ? el("button", { class: "btn", onclick: () => { S.group.emails = S.group.emails.filter((x) => x !== g); render(); save(); } }, "Cancel") : null,
        el("button", { class: "btn", onclick: () => {
          Object.assign(d, { audience: g.audience, teams: [...g.teams], subject: g.subject, body: g.body });
          $("#gsubj").value = d.subject; $("#gbody").value = d.body;
          render(); save(); window.scrollTo({ top: 0, behavior: "smooth" });
        } }, "Reuse"),
        url ? el("a", { href: url, target: "_blank", rel: "noopener", class: "btn" }, "Open draft") : null));
  }) : [el("div", { class: "muted" }, "None yet.")]));
}
