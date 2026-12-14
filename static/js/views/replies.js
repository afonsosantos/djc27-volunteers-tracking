// Replies: a welcome email per person, written from their seat. Queued ones are turned into
// Gmail drafts by Claude ("create the queued Gmail drafts"); "check confirmations" marks who answered.

import { $, $$, el, norm, pressOnly, safeUrl } from "../dom.js";
import { S, seatsOf, notify, eventInfo, eventAndPlace } from "../state.js";
import { saveStore } from "../api.js";

const HANDLED = ["queued", "drafted", "sent", "confirmed", "declined"];
let mode = "open";

export function init() {
  for (const b of $$("[data-rshow]")) b.addEventListener("click", () => { mode = b.dataset.rshow; pressOnly("[data-rshow]", b); render(); });
  $("#queueall").addEventListener("click", () => {
    let n = 0;
    for (const c of candidates()) {
      if (!c.draft || (c.saved && HANDLED.includes(c.saved.status))) continue;
      const edited = c.saved && c.saved.body ? { subject: c.saved.subject, body: c.saved.body } : {};
      S.replies[c.p.id] = { ...c.draft, ...edited, status: "queued", updated: new Date().toISOString() };
      n++;
    }
    if (n) save();
  });
}

function save() { notify(); saveStore("replies", S.replies); }
function setReply(id, patch) { S.replies[id] = { ...S.replies[id], ...patch, updated: new Date().toISOString() }; save(); }

// "Surname, Given names" (as some people fill in the form) greets by the given name; never keep a trailing comma.
function firstName(p, thread) {
  if (thread && thread.greet) return thread.greet;
  const name = (p.name || "").trim();
  const given = name.includes(",") ? name.split(",")[1] : name;
  return (given.trim().split(/\s+/)[0] || "").replace(/[,;]+$/, "") || "there";
}
// Lowercase the first letter of a team description for use mid-sentence, unless it starts with a name.
// The last comma of a list becomes "and": "a, b, c" -> "a, b and c".
const midSentence = (s) => (/^(Django|Python|PyCon)/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1)).replace(/, ([^,]+)$/, " and $1");

/** The welcome email for a person's current seats, or null if they have none. */
function compose(p, thread) {
  const ms = [...S.members.values()].filter((m) => m.id === p.id && m.team !== "core").sort((a, b) => (b.role === "lead") - (a.role === "lead"));
  if (!ms.length) return null;
  const main = ms[0], team = S.team[main.team];
  const lead = seatsOf(main.team).find((m) => m.role === "lead" && m.id !== p.id);
  const also = ms.slice(1).map((m) => S.team[m.team].name + (m.role === "lead" ? " (as lead)" : ""));
  let next = also.length ? `You'll also be helping the ${also.join(" and ")} team${also.length > 1 ? "s" : ""}. ` : "";
  if (main.role === "lead") next += "We'll set up a short call to walk you through the role and introduce you to the rest of the organisers.";
  else if (lead) next += `${S.people.get(lead.id).name}, who leads the team, will be in touch with the next steps.`;
  else next += "We'll be in touch soon with the next steps and how the team will coordinate.";
  const lines = [
    `Hi ${firstName(p, thread)},`,
    `Thank you for applying to volunteer at ${eventAndPlace()}. ` +
      (main.role === "lead" ? `We'd love for you to lead the ${team.name} team` : `We'd love to have you on the ${team.name} team`) +
      `, which looks after ${midSentence(team.blurb)}.`,
    next,
    thread && thread.replyExtra,
    "Could you reply to confirm you're still available and happy with this role?",
    "Best,\n" + eventInfo().signature,
  ].filter(Boolean);
  const { name, organisers } = eventInfo();
  return {
    id: p.id, name: p.name, to: [p.email],
    cc: thread ? thread.replyCc || [] : organisers ? [organisers] : [],
    subject: thread ? (/^re:/i.test(thread.subject) ? thread.subject : "Re: " + thread.subject) : `${name}: welcome to the ${team.name} team`,
    body: lines.join("\n\n"),
    replyToMessageId: thread ? thread.messageId : null,
    seat: ms.map((m) => m.team + ":" + m.role).join(","),
  };
}

/** People who should hear from us: open email threads, applicants seated from the sheet or here, and anyone already in replies.json. */
function candidates() {
  const threads = new Map(S.emails.threads.filter((t) => t.status === "awaiting-reply").map((t) => [(t.email || "").toLowerCase(), t]));
  const ids = new Set([...threads.keys()].filter((id) => S.people.has(id)));
  // people already on the website credits or the Program Team tab already know
  for (const m of S.members.values()) {
    const p = S.people.get(m.id);
    if (p.rows && m.team !== "core" && !m.sources.has("website") && !m.sources.has("tab")) ids.add(p.id);
  }
  for (const id of Object.keys(S.replies)) if (S.people.has(id)) ids.add(id);
  return [...ids].map((id) => {
    const p = S.people.get(id), thread = threads.get(id) || S.emails.threads.find((t) => (t.email || "").toLowerCase() === id);
    return { p, thread, draft: compose(p, thread), saved: S.replies[id] };
  }).sort((a, b) => !!b.thread - !!a.thread || norm(a.p.name).localeCompare(norm(b.p.name)));
}

export function render() {
  const list = candidates();
  const todo = list.filter((c) => c.draft && !(c.saved && HANDLED.includes(c.saved.status))).length;
  const badge = $("#badge-replies"); badge.hidden = !todo; badge.textContent = todo;

  const queued = Object.values(S.replies).filter((r) => r.status === "queued").length;
  $("#replynote").replaceChildren(
    "Replies are written from each person's current seat. Edit the text if you like, then queue it. ",
    queued ? el("strong", {}, `${queued} queued. Ask Claude to "create the queued Gmail drafts" and they'll appear in your Gmail drafts, not sent. `)
      : "Queued replies become Gmail drafts when you ask Claude; nothing is sent automatically. ",
    el("span", {}, `When people answer, ask Claude to "check confirmations" and their seats get a ✓, or mark them yourself.`));
  // "To do" hides finished conversations; sent ones stay until they confirm or decline
  const shown = list.filter((c) => mode === "all" || !(c.saved && ["confirmed", "declined"].includes(c.saved.status)));
  $("#replies").replaceChildren(...(shown.length ? shown.map(card) : [el("div", { class: "empty" }, "No replies to write. Seat someone or check the All filter.")]));
}

function card({ p, thread, draft, saved }) {
  const st = saved ? saved.status : "new";
  const src = saved && saved.body ? saved : draft;
  const stale = saved && draft && saved.seat && saved.seat !== draft.seat && st !== "sent";
  const head = el("div", { class: "head" },
    el("div", {}, el("strong", {}, p.name), el("div", { class: "meta" }, thread ? "Reply in thread: " + thread.subject : "New email · applied via the form")),
    el("span", { class: "pill " + st }, st));
  if (!src) {
    const url = thread && safeUrl(thread.url);
    return el("article", { class: "reply" }, head,
      el("div", { class: "note warn" }, `${p.name} has no seat yet, so there's nothing to tell them. Seat them in the Seats view and the reply is written for you.`),
      url ? el("a", { href: url, target: "_blank", rel: "noopener", class: "meta" }, "Open thread in Gmail") : null);
  }
  const subj = el("input", { "aria-label": "Subject for " + p.name, value: src.subject });
  const body = el("textarea", { "aria-label": "Email to " + p.name }); body.value = src.body;
  const current = () => ({ ...(draft || saved), subject: subj.value, body: body.value, seat: draft ? draft.seat : saved.seat });
  const btn = (label, onclick, primary) => el("button", { class: "btn" + (primary ? " primary" : ""), onclick }, label);
  const draftUrl = saved && safeUrl(saved.draftUrl);
  const out = st === "sent" || st === "drafted"; // waiting for their answer (or for you to press send)
  // The next step for this email, always visible.
  const next = el("div", { class: "btns" },
    st === "new" ? btn("Queue Gmail draft", () => setReply(p.id, { ...current(), status: "queued" }), true) : null,
    draftUrl && st === "drafted" ? el("a", { href: draftUrl, target: "_blank", rel: "noopener", class: "btn primary" }, "Open draft") : null,
    !["sent", "confirmed", "declined"].includes(st) ? btn("Mark sent", () => setReply(p.id, { ...current(), status: "sent" })) : null,
    out ? btn("✓ Confirmed", () => setReply(p.id, { status: "confirmed" })) : null,
    out ? btn("Declined", () => setReply(p.id, { status: "declined" })) : null,
    st === "confirmed" || st === "declined" ? btn("Undo", () => setReply(p.id, { status: "sent" })) : null);
  // The email itself: open while it still needs writing, folded once it's on its way.
  const editor = el("details", { open: st === "new" || stale },
    el("summary", {}, st === "new" ? "Email" : "Show email"),
    subj, body,
    el("div", { class: "btns" },
      st !== "new" ? btn("Save edits", () => setReply(p.id, { ...current(), status: st })) : null,
      btn("Copy", async (e) => {
        try { await navigator.clipboard.writeText(`Subject: ${subj.value}\n\n${body.value}`); e.target.textContent = "Copied"; }
        catch (err) { body.select(); e.target.textContent = "Press ⌘C"; }
      }),
      st !== "new" ? btn("Reset", () => { delete S.replies[p.id]; save(); }) : null));
  return el("article", { class: "reply" }, head,
    el("div", { class: "meta" }, "To: " + src.to.join(", ") + (src.cc && src.cc.length ? " · Cc: " + src.cc.join(", ") : "")),
    stale ? el("div", { class: "note warn" }, "Their seat changed after this reply was saved. ", btn("Rewrite from new seat", () => setReply(p.id, { ...draft, status: "new" }))) : null,
    saved && saved.confirmNote ? el("div", { class: "their" }, el("span", { class: "muted" }, "Their reply: "), saved.confirmNote) : null,
    next, editor);
}
