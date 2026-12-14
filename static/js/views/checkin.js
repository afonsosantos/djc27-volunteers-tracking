// Check-in: one table with everyone, grouped by team, to print and tick people off as they arrive at the venue.

import { $, el } from "../dom.js";
import { S, seatsOf, replyStatus, byName, eventInfo } from "../state.js";

// empty lines at the end of the table, for people who join on the day
const SPARE_ROWS = 5;

export function init() {
  for (const s of ["#ci-core", "#ci-email"]) $(s).addEventListener("change", render);
  $("#ci-print").addEventListener("click", () => window.print());
}

/** A team's people for the table: leads first, then by name. People who declined are left out. */
function roster(teamId) {
  return seatsOf(teamId)
    .filter((m) => replyStatus(m.id) !== "declined")
    .sort((a, b) => (b.role === "lead") - (a.role === "lead") || byName(S.people.get(a.id), S.people.get(b.id)));
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function render() {
  const withCore = $("#ci-core").checked, withEmail = $("#ci-email").checked;
  const ev = eventInfo();
  // the teams in their own order, without the ones where nobody is seated
  const groups = S.teams.filter((t) => withCore || t.id !== "core").map((t) => ({ t, seats: roster(t.id) })).filter((g) => g.seats.length);
  const people = new Set(groups.flatMap((g) => g.seats.map((m) => m.id))).size;
  const columns = withEmail ? 6 : 5;

  const blank = () => el("span", { class: "ci-blank" });
  const row = (cells, attrs = {}) => el("tr", attrs, cells.filter(Boolean));
  const tick = () => el("td", { class: "ci-tick" }, el("span", { class: "ci-box" }));
  const group = (name, count) => row([el("th", { colspan: columns, scope: "colgroup" }, name, count ? el("span", { class: "ci-count" }, count) : null)], { class: "ci-group" });

  // The title is above the table, so it is printed once; only the column names repeat on each page.
  const sheet = () => el("section", { class: "ci-sheet" },
    el("div", { class: "ci-head" },
      el("div", {},
        el("div", { class: "ci-event" }, [ev.name, ev.place].filter(Boolean).join(" · ")),
        el("h2", {}, "Volunteer check-in"),
        el("div", { class: "ci-count" }, `${plural(people, "person", "people")} · ${plural(groups.length, "team", "teams")}`)),
      el("div", { class: "ci-fill" }, el("span", {}, "Day"), blank(), el("span", {}, "Checked in by"), blank())),
    el("table", {},
      el("thead", {}, row([
        el("th", { class: "ci-tick" }, el("span", { class: "ci-sr" }, "Arrived")), el("th", {}, "Name"), el("th", { class: "ci-role" }, "Role"),
        withEmail && el("th", {}, "Email"), el("th", { class: "ci-time" }, "Time"), el("th", { class: "ci-notes" }, "Notes")])),
      el("tbody", {},
        groups.flatMap(({ t, seats }) => [
          group(t.name, plural(seats.length, "person", "people")),
          ...seats.map((m) => {
            const p = S.people.get(m.id);
            return row([
              tick(),
              el("td", { class: m.role === "lead" ? "ci-name lead" : "ci-name" }, p.name),
              el("td", { class: "ci-role" }, m.role === "lead" ? "Lead" : "Member"),
              withEmail && el("td", { class: "ci-email" }, p.email || ""),
              el("td", { class: "ci-time" }), el("td", { class: "ci-notes" })]);
          })]),
        group("Joined on the day"),
        Array.from({ length: SPARE_ROWS }, () => row([tick(), el("td", {}), el("td", {}), withEmail && el("td", {}), el("td", {}), el("td", {})])))));

  $("#ci-note").replaceChildren(
    groups.length
      ? `One table with ${plural(people, "person", "people")} in ${plural(groups.length, "team", "teams")}, grouped by team: leads first, then everyone by name. Someone in several teams is listed under each of them. It ends with ${SPARE_ROWS} empty lines for people who join on the day. Volunteers who declined are left out. `
      : "",
    "Print opens your browser's print dialog, where you can also save the sheet as a PDF.");
  $("#checkin").replaceChildren(groups.length ? sheet() : el("div", { class: "empty" }, "Nobody is seated yet, so there is nothing to print. Seat people in the Seats view."));
  $("#ci-print").disabled = !groups.length;
}
