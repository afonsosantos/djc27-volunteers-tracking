// Seats: summary numbers, team cards, Miguel's inbox, things that need attention, and the
// applicants still waiting for a seat.

import { $, el, norm, fmtDate, safeUrl } from "../dom.js";
import { avatar } from "../avatar.js";
import { S, SOURCE_LABEL, seatsOf, seatedIds, replyStatus, unseatedApplicants, notSelectedNotices, sortSeats, byName, place, unseat, toggleLead, eventInfo } from "../state.js";

const DONE = ["sent", "confirmed", "declined"];

export function init() {
  $("#q").addEventListener("input", () => renderPool());
  $("#teamfilter").addEventListener("change", () => renderPool());
}

/** Refill the team filter after the teams change (keeps the current choice). */
export function setTeams() {
  const tf = $("#teamfilter"), cur = tf.value;
  tf.replaceChildren(el("option", { value: "" }, "All preferred teams"), ...S.teams.filter((t) => t.applyLabel).map((t) => el("option", { value: t.id }, t.name)));
  tf.value = cur;
}

export function render() {
  const seated = seatedIds();
  const pool = unseatedApplicants();
  const openLeads = S.teams.filter((t) => t.leadSeat !== false && !seatsOf(t.id).some((m) => m.role === "lead"));
  // a thread stops counting once its reply has gone out, even before emails.json is updated
  const awaiting = S.emails.threads.filter((t) => t.status === "awaiting-reply" && !DONE.includes(replyStatus((t.email || "").toLowerCase())));
  const applicantsSeated = [...seated].filter((id) => S.people.get(id) && S.people.get(id).rows).length;

  $("#summary").replaceChildren(
    stat(S.teams.length, "Teams"),
    stat(seated.size, "People seated"),
    stat(applicantsSeated, "Applicants placed"),
    stat(pool.length, "Applicants waiting", pool.length ? "warn" : ""),
    stat(openLeads.length, "Lead seats open", openLeads.length ? "crit" : ""),
    stat(awaiting.length, "Emails to answer", awaiting.length ? "warn" : ""),
  );
  $("#all-people").replaceChildren(...[...S.people.values()].sort(byName).map((p) => el("option", { value: personLabel(p) })));
  $("#board").replaceChildren(...S.teams.map((t) => teamCard(t, pool)));
  $("#mails").replaceChildren(...(S.emails.threads.length ? S.emails.threads.map(mailCard) : [el("div", { class: "muted" }, "No threads in data/emails.json")]));
  const flags = computeFlags(openLeads);
  $("#flags").replaceChildren(...(flags.length
    ? flags.map((f) => el("div", { class: "flag " + f.level }, el("span", { class: "dot" }), el("span", {}, f.text)))
    : [el("div", { class: "muted" }, "Nothing to flag.")]));
  renderPool(pool);
}

const stat = (n, label, cls = "") => el("div", { class: "stat " + (n === 0 ? "zero" : cls) }, el("b", {}, n), el("span", { class: "muted" }, label));
const personLabel = (p) => (p.email ? `${p.name} <${p.email}>` : p.name);

/* ---------- team cards ---------- */
function teamCard(t, pool) {
  const seats = sortSeats(seatsOf(t.id));
  const leads = seats.filter((m) => m.role === "lead"), rest = seats.filter((m) => m.role !== "lead");
  const waiting = pool.filter((p) => p.applied.includes(t.id)).length;
  const showLead = !(t.leadSeat === false && !leads.length);
  const n = new Set(seats.map((m) => m.id)).size;
  return el("article", { class: "team", "data-team": t.id },
    el("div", { class: "team-head" }, el("h3", {}, t.name),
      el("span", { class: "count" }, t.target ? `${n} of ${t.target}` : n + (n === 1 ? " person" : " people"))),
    // how full the team is, against its target size in teams.json
    t.target ? el("div", { class: "bar", title: `${n} of ${t.target} seats filled` }, el("i", { style: `width:${Math.min(100, Math.round((100 * n) / t.target))}%` })) : null,
    el("div", { class: "blurb" }, t.blurb),
    confirmLine(seats),
    showLead ? el("div", { class: "seat-label" }, "Lead") : null,
    showLead ? el("div", { class: "seats" }, leads.length ? leads.map(chip) : el("span", { class: "chip ghost crit" }, "Open seat")) : null,
    el("div", { class: "seat-label" }, "Members"),
    el("div", { class: "seats" }, rest.length ? rest.map(chip) : el("span", { class: "chip ghost" }, "No members yet")),
    waiting ? el("button", { class: "waiting", onclick: () => { $("#teamfilter").value = t.id; renderPool(); $(".pool").scrollIntoView({ behavior: "smooth" }); } },
      `${waiting} applicant${waiting > 1 ? "s" : ""} waiting for this team →`) : null,
    addRow(t, seats),
  );
}

function confirmLine(seats) {
  const ids = [...new Set(seats.map((m) => m.id))];
  const count = (s) => ids.filter((id) => replyStatus(id) === s).length;
  const c = count("confirmed"), w = count("sent"), d = count("declined");
  if (!c && !w && !d) return null;
  return el("div", { class: "confirm-line" }, [c && `✓ ${c} confirmed`, w && `${w} awaiting reply`, d && `${d} declined`].filter(Boolean).join(" · "));
}

function chip(m) {
  const p = S.people.get(m.id), conf = replyStatus(m.id);
  const confText = { confirmed: "confirmed by email", declined: "declined by email", sent: "welcome email sent, awaiting reply" }[conf];
  const title = [p.name, p.email, [...m.sources].map((s) => SOURCE_LABEL[s]).join(", "), confText].filter(Boolean).join(" · ");
  const lead = m.role === "lead";
  return el("span", { class: "chip" + (lead ? " lead" : "") + (conf === "declined" ? " declined" : ""), title },
    avatar(p, (lead ? "lg " : "") + m.source), // ring colour = where the seat came from
    el("span", { class: "nm" }, p.name),
    conf === "confirmed" ? el("span", { class: "ok", "aria-label": "confirmed" }, "✓") : null,
    el("button", { class: "x", title: lead ? "Make member" : "Make lead", "aria-label": (lead ? "Make member: " : "Make lead: ") + p.name, onclick: () => toggleLead(m.id, m.team) }, lead ? "↓" : "★"),
    el("button", { class: "x", title: "Remove from team", "aria-label": "Remove " + p.name, onclick: () => unseat(m.id, m.team) }, "×"));
}

/** "Add person" row: anyone known (applicant, organiser, already seated elsewhere). */
function addRow(t, seats) {
  const here = new Set(seats.map((m) => m.id));
  const inp = el("input", { list: "all-people", placeholder: "Add person…", "aria-label": "Add a person to " + t.name, id: "add-" + t.id });
  const role = el("select", { "aria-label": "Role in " + t.name }, el("option", { value: "member" }, "Member"), el("option", { value: "lead" }, "Lead"));
  const go = () => {
    const v = inp.value.trim(), people = [...S.people.values()];
    const p = people.find((x) => personLabel(x) === v) || people.find((x) => norm(x.name) === norm(v) || x.email === v.toLowerCase());
    if (!p) { inp.setCustomValidity("Pick someone from the list"); inp.reportValidity(); return; }
    inp.setCustomValidity("");
    if (here.has(p.id)) {
      if (role.value === "lead" && S.members.get(p.id + "|" + t.id).role !== "lead") toggleLead(p.id, t.id);
      return;
    }
    place(p.id, t.id, role.value);
  };
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  return el("div", { class: "addrow" }, inp, role, el("button", { class: "btn", onclick: go }, "Add"));
}

/* ---------- side panels ---------- */
function mailCard(t) {
  const p = S.people.get((t.email || "").toLowerCase());
  const sug = t.suggest && S.team[t.suggest.team];
  const seated = p && sug && seatsOf(sug.id).some((m) => m.id === p.id);
  const url = safeUrl(t.url);
  // answered (in emails.json, or its reply already went out): a short line, not a to-do
  const done = t.status !== "awaiting-reply" || DONE.includes(replyStatus((t.email || "").toLowerCase()));
  return el("div", { class: "mail" + (done ? " done" : "") },
    el("div", { class: "row muted" }, t.date, el("span", {}, "·"), t.person),
    el("div", { class: "subj" }, t.subject),
    done ? null : el("div", { class: "muted" }, t.summary),
    done ? null : el("div", { class: "act" }, t.action),
    el("div", { class: "row" },
      done ? el("span", { class: "answered" }, "✓ Answered") : null,
      url ? el("a", { href: url, target: "_blank", rel: "noopener" }, "Open in Gmail") : null,
      sug && p ? (seated
        ? el("span", { class: "muted" }, "✓ seated in " + sug.name)
        : el("button", { class: "btn", onclick: () => place(p.id, t.suggest.team, t.suggest.role) }, "Seat in " + sug.name)) : null));
}

function computeFlags(openLeads) {
  const out = [];
  for (const t of openLeads) out.push({ level: "crit", text: `${t.name} has no lead.` });
  for (const t of S.emails.threads.filter((t) => t.status === "awaiting-reply")) {
    const r = S.replies[(t.email || "").toLowerCase()];
    if (r && DONE.includes(r.status)) continue;
    out.push({ level: "warn", text: r && r.status === "drafted" ? `Reply to ${t.person} is in your Gmail drafts, ready to send.` : `Reply to ${t.person}: ${t.action}` });
  }
  // seated but not on the website credits yet
  const byTeam = {};
  for (const m of S.members.values()) if (!m.sources.has("website")) (byTeam[m.team] ||= []).push(S.people.get(m.id).name);
  for (const [team, names] of Object.entries(byTeam))
    out.push({ level: "info", text: `Not on the website credits for ${S.team[team].name} yet: ${names.sort().join(", ")}.` });
  // Programme members who applied through the form but are missing from the Program Team tab
  // (people invited directly, who never filled in the form, aren't expected on the tab)
  const tab = new Set((S.cfg.programTeamTab || []).map((e) => e.toLowerCase()));
  const missing = seatsOf(eventInfo().programTeam).filter((m) => m.sources.has("website") && m.role !== "lead" && !tab.has(m.id) && S.people.get(m.id).rows);
  if (missing.length) out.push({ level: "info", text: `On the website ${S.team[eventInfo().programTeam].name} list but not on the Program Team tab: ${missing.map((m) => S.people.get(m.id).name).join(", ")}.` });
  const dups = [...S.people.values()].filter((p) => p.rows > 1);
  if (dups.length) out.push({ level: "info", text: `Applied more than once: ${dups.map((p) => `${p.name} (${p.rows}×)`).join(", ")}.` });
  return out;
}

/* ---------- applicants without a seat ---------- */
function renderPool(pool = unseatedApplicants()) {
  const q = norm($("#q").value), tf = $("#teamfilter").value;
  const emailed = new Set(S.emails.threads.map((t) => (t.email || "").toLowerCase()));
  const told = notSelectedNotices();
  const TOLD = { sent: "told not selected", drafted: "“not selected” drafted", queued: "“not selected” queued" };
  const rows = pool
    .filter((p) => !tf || p.applied.includes(tf))
    .filter((p) => !q || norm(p.name).includes(q) || p.email.includes(q))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  $("#poolcount").textContent = `${rows.length} of ${pool.length} shown · most recent first`;
  if (!rows.length) { $("#pool").replaceChildren(el("tr", {}, el("td", { colspan: 5, class: "empty" }, "No one matches. Clear the filter or search."))); return; }
  $("#pool").replaceChildren(...rows.map((p) => {
    const sel = el("select", { "aria-label": "Team for " + p.name }, ...S.teams.map((t) => el("option", { value: t.id, selected: t.id === p.applied[0] }, t.name)));
    const role = el("select", { "aria-label": "Role for " + p.name }, el("option", { value: "member" }, "Member"), el("option", { value: "lead" }, "Lead"));
    const why = el("div", { class: "why clamp", title: "Click to expand", onclick: () => why.classList.toggle("clamp") }, p.why.join("\n\n"));
    return el("tr", {},
      el("td", {}, el("div", {}, el("strong", {}, p.name)), el("div", { class: "muted" }, p.email)),
      el("td", {}, p.applied.map((id) => el("span", { class: "tag" }, S.team[id] ? S.team[id].name : id)),
        p.byEmail ? el("span", { class: "tag mail", title: "Applied by email, not through the form" }, "by email")
          : emailed.has(p.id) ? el("span", { class: "tag mail" }, "emailed") : null,
        told.has(p.id) ? el("span", { class: "tag told" }, TOLD[told.get(p.id)]) : null,
        p.rows > 1 ? el("span", { class: "tag dup" }, p.rows + " applications") : null),
      el("td", { class: "date" }, fmtDate(p.ts)),
      el("td", {}, why),
      el("td", {}, el("div", { class: "assign" }, sel, role, el("button", { class: "btn", onclick: () => place(p.id, sel.value, role.value) }, "Seat"))));
  }));
}
