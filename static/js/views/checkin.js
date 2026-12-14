// Check-in: one sheet with everyone, to print and tick people off as they arrive at the venue.

import { $, el } from "../dom.js";
import { S, seatsOf, replyStatus, byName, eventInfo } from "../state.js";

// empty lines at the end of the sheet, for people who join on the day
const SPARE_ROWS = 5;

export function init() {
  for (const s of ["#ci-core", "#ci-email"]) $(s).addEventListener("change", render);
  $("#ci-print").addEventListener("click", () => window.print());
}

/** Everyone with a seat, by name, each with their teams (in the teams' own order). People who declined are left out. */
function roster(teams) {
  const rows = new Map();
  for (const t of teams) for (const m of seatsOf(t.id)) {
    if (replyStatus(m.id) === "declined") continue;
    if (!rows.has(m.id)) rows.set(m.id, { p: S.people.get(m.id), seats: [] });
    rows.get(m.id).seats.push({ team: t.name, lead: m.role === "lead" });
  }
  return [...rows.values()].sort((a, b) => byName(a.p, b.p));
}

export function render() {
  const withCore = $("#ci-core").checked, withEmail = $("#ci-email").checked;
  const ev = eventInfo();
  const teams = S.teams.filter((t) => withCore || t.id !== "core");
  const people = roster(teams);
  const teamCount = new Set(people.flatMap((r) => r.seats.map((s) => s.team))).size;
  const count = `${people.length} ${people.length === 1 ? "person" : "people"}`;

  const blank = () => el("span", { class: "ci-blank" });
  const row = (cells) => el("tr", {}, cells.filter(Boolean));
  // The heading is part of the table's head, so it is printed again on every page.
  const sheet = () => el("section", { class: "ci-sheet" },
    el("table", {},
      el("thead", {},
        row([el("th", { class: "ci-top", colspan: withEmail ? 6 : 5 }, el("div", { class: "ci-head" },
          el("div", {},
            el("div", { class: "ci-event" }, [ev.name, ev.place].filter(Boolean).join(" · ")),
            el("h2", {}, "Volunteer check-in"),
            el("div", { class: "ci-count" }, `${count} · ${teamCount} ${teamCount === 1 ? "team" : "teams"}`)),
          el("div", { class: "ci-fill" }, el("span", {}, "Day"), blank(), el("span", {}, "Checked in by"), blank())))]),
        row([
          el("th", { class: "ci-tick" }, el("span", { class: "ci-sr" }, "Arrived")), el("th", {}, "Name"), el("th", { class: "ci-team" }, "Team"),
          withEmail && el("th", {}, "Email"), el("th", { class: "ci-time" }, "Time"), el("th", { class: "ci-notes" }, "Notes")])),
      el("tbody", {},
        people.map(({ p, seats }) => row([
          el("td", { class: "ci-tick" }, el("span", { class: "ci-box" })),
          el("td", { class: seats.some((s) => s.lead) ? "ci-name lead" : "ci-name" }, p.name),
          el("td", { class: "ci-team" }, seats.map((s) => s.team + (s.lead ? " (lead)" : "")).join(", ")),
          withEmail && el("td", { class: "ci-email" }, p.email || ""),
          el("td", { class: "ci-time" }), el("td", { class: "ci-notes" })])),
        Array.from({ length: SPARE_ROWS }, () => row([
          el("td", { class: "ci-tick" }, el("span", { class: "ci-box" })), el("td", {}), el("td", {}),
          withEmail && el("td", {}), el("td", {}), el("td", {})])))));

  $("#ci-note").replaceChildren(
    people.length
      ? `One sheet with all the teams: ${count}, by name, each with their team. Someone in several teams is listed once, and leads are in bold. The sheet ends with ${SPARE_ROWS} empty lines for people who join on the day. Volunteers who declined are left out. `
      : "",
    "Print opens your browser's print dialog, where you can also save the sheet as a PDF.");
  $("#checkin").replaceChildren(people.length ? sheet() : el("div", { class: "empty" }, "Nobody is seated yet, so there is nothing to print. Seat people in the Seats view."));
  $("#ci-print").disabled = !people.length;
}
