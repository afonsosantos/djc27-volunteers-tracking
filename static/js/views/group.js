// Group email: one email to many people. Either information for seated volunteers (members, leads or
// both), or the "not selected" answer for applicants without a seat. Queued emails are turned into a
// single Gmail draft by Claude: To the event's organisers address, everyone in BCC. Stored in group.json.

import { $, $$, el, norm, fmtDate, status, safeUrl } from "../dom.js";
import { S, replyStatus, unseatedApplicants, notSelectedNotices, notify, eventInfo, eventAndPlace } from "../state.js";
import { saveStore } from "../api.js";

const AUDIENCE = { all: "Members and leads", members: "Members only", leads: "Leads only", unseated: "Not selected" };
let saveTimer = null;

function save(debounced = false) {
  clearTimeout(saveTimer);
  if (debounced) saveTimer = setTimeout(() => saveStore("group", S.group), 600);
  else saveStore("group", S.group);
}

/* ---------- starting texts ---------- */
const signature = () => "Best,\n" + eventInfo().signature;
const TEMPLATES = {
  info: () => ({
    subject: `${eventInfo().name}: information for volunteers`,
    body: "Hi everyone,\n\n\n\n" + signature(),
  }),
  notSelected: () => ({
    subject: `${eventInfo().name}: your volunteer application`,
    body: [
      "Hi,",
      `Thank you for applying to volunteer at ${eventAndPlace()}, and for the time you put into your application.`,
      "We received many more applications than we have places on the teams, and we're sorry to say that we can't offer you a role this time. It wasn't an easy choice, and it says nothing about what you could bring to the community.",
      "We'd still love to see you at the conference, and we hope you'll apply again for a future edition.",
      signature(),
    ].join("\n\n"),
  }),
};
const templateFor = (audience) => (audience === "unseated" ? TEMPLATES.notSelected() : TEMPLATES.info());
/** True while the text is still one of the starting texts, so switching audience may replace it. */
const untouched = (d) => Object.values(TEMPLATES).some((t) => { const x = t(); return x.subject === d.subject && x.body === d.body; });

/** The email being written. Starts with every team except Core. */
function draft() {
  S.group.draft ||= { audience: "all", teams: S.teams.filter((t) => t.id !== "core").map((t) => t.id), ...TEMPLATES.info() };
  return S.group.draft;
}
function setAudience(audience) {
  const d = draft();
  if (untouched(d)) Object.assign(d, templateFor(audience)); // never overwrite something the person wrote
  d.audience = audience;
}

/* ---------- who gets it ---------- */
/** -> { list: [{ p, label }], skipped: number of people left out because they were already told } */
function recipients(d) {
  if (d.audience === "unseated") {
    // applicants without a seat who asked for one of the ticked teams, minus anyone already told
    const told = notSelectedNotices();
    const pool = unseatedApplicants().filter((p) => !p.applied.length || p.applied.some((t) => d.teams.includes(t)));
    const list = pool.filter((p) => !told.has(p.id))
      .map((p) => ({ p, label: p.applied.map((t) => (S.team[t] || { name: t }).name).join(", ") || "No team chosen" }));
    return { list: list.sort((a, b) => norm(a.p.name).localeCompare(norm(b.p.name))), skipped: pool.length - list.length };
  }
  const byId = new Map();
  for (const m of S.members.values()) {
    if (!d.teams.includes(m.team) || replyStatus(m.id) === "declined") continue;
    if (!byId.has(m.id)) byId.set(m.id, { p: S.people.get(m.id), seats: [] });
    byId.get(m.id).seats.push(m);
  }
  const list = [...byId.values()]
    .filter(({ seats }) => d.audience === "all" || (d.audience === "leads") === seats.some((m) => m.role === "lead"))
    .map(({ p, seats }) => ({ p, label: seats.map((m) => S.team[m.team].name + (m.role === "lead" ? " (lead)" : "")).join(", ") }));
  return { list: list.sort((a, b) => norm(a.p.name).localeCompare(norm(b.p.name))), skipped: 0 };
}

export function init() {
  for (const b of $$("[data-gaud]")) b.addEventListener("click", () => { setAudience(b.dataset.gaud); render(); save(); });
  $("#gsubj").addEventListener("input", (e) => { draft().subject = e.target.value; save(true); });
  $("#gbody").addEventListener("input", (e) => { draft().body = e.target.value; save(true); });
  $("#gcopy").addEventListener("click", async () => {
    const emails = recipients(draft()).list.map((r) => r.p.email).filter(Boolean);
    try { await navigator.clipboard.writeText(emails.join(", ")); status("#gstate", `Copied ${emails.length} addresses`); }
    catch (e) { status("#gstate", "Couldn't copy", true); }
  });
  $("#gqueue").addEventListener("click", () => {
    const d = draft(), { list } = recipients(d), TO = eventInfo().organisers;
    if (!d.subject.trim() || !d.body.trim()) { status("#gstate", "Write a subject and an email first", true); return; }
    if (!TO) { status("#gstate", "Set \"organisers\" (the address the email goes to) in this event's event.json first", true); return; }
    const now = new Date().toISOString();
    S.group.emails.push({
      id: "g" + Date.now(), created: now, updated: now, status: "queued",
      audience: d.audience, teams: [...d.teams], subject: d.subject, body: d.body,
      to: [TO], bcc: list.map((r) => r.p.email).filter(Boolean), missing: list.filter((r) => !r.p.email).map((r) => r.p.name),
    });
    status("#gstate", "Queued. Ask Claude to create the queued Gmail drafts.");
    changed();
  });
}

/** A group email was added, sent or cancelled: other tabs show who was told, so re-render everything. */
function changed() { notify(); save(); }

export function render() {
  const d = draft(), declining = d.audience === "unseated";
  $("#g-to").textContent = eventInfo().organisers || "not set in event.json";
  for (const b of $$("[data-gaud]")) b.setAttribute("aria-pressed", b.dataset.gaud === d.audience ? "true" : "false");
  $("#gteams-label").textContent = declining ? "Applied for" : "Teams";
  $("#gteams").replaceChildren(...S.teams.filter((t) => !declining || t.applyLabel).map((t) => {
    const cb = el("input", { type: "checkbox", value: t.id, checked: d.teams.includes(t.id),
      onchange: () => { d.teams = S.teams.map((x) => x.id).filter((id) => (id === t.id ? cb.checked : d.teams.includes(id))); render(); save(); } });
    return el("label", {}, cb, t.name);
  }));
  // don't overwrite what's being typed
  if (document.activeElement !== $("#gsubj")) $("#gsubj").value = d.subject;
  if (document.activeElement !== $("#gbody")) $("#gbody").value = d.body;

  const { list, skipped } = recipients(d), withEmail = list.filter((r) => r.p.email), noEmail = list.filter((r) => !r.p.email);
  $("#grcount").textContent = `${withEmail.length} ${withEmail.length === 1 ? "person gets" : "people get"} it (BCC)`;
  $("#grlist").replaceChildren(...(list.length ? list.map(({ p, label }) => el("div", { class: "r" },
    el("span", {}, p.name, p.email ? null : el("span", { class: "muted" }, " · no email")),
    el("span", {}, label)))
    : [el("div", { class: "muted" }, skipped ? "Everyone here has already been told." : "No one matches. Pick at least one team.")]));
  $("#grmissing").textContent = [
    declining ? "Applicants without a seat right now. Seat everyone you want first: this tells the rest they weren't selected." : "",
    skipped ? `${skipped} already told (or with a draft waiting) ${skipped === 1 ? "is" : "are"} left out.` : "",
    noEmail.length ? `No email address for ${noEmail.map((r) => r.p.name).join(", ")}, so they won't get it.` : "",
  ].filter(Boolean).join(" ");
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
        g.status === "drafted" ? el("button", { class: "btn", onclick: () => { g.status = "sent"; g.updated = new Date().toISOString(); changed(); } }, "Mark sent") : null,
        g.status === "queued" ? el("button", { class: "btn", onclick: () => { S.group.emails = S.group.emails.filter((x) => x !== g); changed(); } }, "Cancel") : null,
        el("button", { class: "btn", onclick: () => {
          Object.assign(d, { audience: g.audience, teams: [...g.teams], subject: g.subject, body: g.body });
          $("#gsubj").value = d.subject; $("#gbody").value = d.body;
          render(); save(); window.scrollTo({ top: 0, behavior: "smooth" });
        } }, "Reuse"),
        url ? el("a", { href: url, target: "_blank", rel: "noopener", class: "btn" }, "Open draft") : null));
  }) : [el("div", { class: "muted" }, "None yet.")]));
}
