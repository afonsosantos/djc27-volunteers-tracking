// Check-in: a sheet per team to print and tick people off as they arrive at the venue.

import { $, el } from "../dom.js";
import { S, seatsOf, replyStatus, byName, eventInfo } from "../state.js";

// empty lines at the end of each sheet, for people who join on the day
const SPARE_ROWS = 3;

export function init() {
  for (const s of ["#ci-core", "#ci-email", "#ci-pages"]) $(s).addEventListener("change", render);
  $("#ci-print").addEventListener("click", () => window.print());
}

/** A team's people for the sheet: leads first, then by name. People who declined are left out. */
function roster(teamId) {
  return seatsOf(teamId)
    .filter((m) => replyStatus(m.id) !== "declined")
    .sort((a, b) => (b.role === "lead") - (a.role === "lead") || byName(S.people.get(a.id), S.people.get(b.id)));
}

export function render() {
  const withCore = $("#ci-core").checked, withEmail = $("#ci-email").checked;
  const ev = eventInfo();
  const teams = S.teams.filter((t) => withCore || t.id !== "core").map((t) => ({ t, seats: roster(t.id) }));
  const listed = teams.filter((x) => x.seats.length), empty = teams.filter((x) => !x.seats.length);
  const people = new Set(listed.flatMap((x) => x.seats.map((m) => m.id))).size;

  const blank = () => el("span", { class: "ci-blank" });
  const row = (cells) => el("tr", {}, cells.filter(Boolean));
  // The heading is part of the table's head, so a team that runs over one page has it on every page.
  const sheet = ({ t, seats }) => el("section", { class: "ci-sheet" },
    el("table", {},
      el("thead", {},
        row([el("th", { class: "ci-top", colspan: withEmail ? 6 : 5 }, el("div", { class: "ci-head" },
          el("div", {},
            el("div", { class: "ci-event" }, [ev.name, ev.place, "Volunteer check-in"].filter(Boolean).join(" · ")),
            el("h2", {}, t.name),
            el("div", { class: "ci-count" }, seats.length + (seats.length === 1 ? " person" : " people"))),
          el("div", { class: "ci-fill" }, el("span", {}, "Day"), blank(), el("span", {}, "Checked in by"), blank())))]),
        row([
          el("th", { class: "ci-tick" }, el("span", { class: "ci-sr" }, "Arrived")), el("th", {}, "Name"), el("th", { class: "ci-role" }, "Role"),
          withEmail && el("th", {}, "Email"), el("th", { class: "ci-time" }, "Time"), el("th", { class: "ci-notes" }, "Notes")])),
      el("tbody", {},
        seats.map((m) => {
          const p = S.people.get(m.id);
          return row([
            el("td", { class: "ci-tick" }, el("span", { class: "ci-box" })),
            el("td", { class: m.role === "lead" ? "ci-name lead" : "ci-name" }, p.name),
            el("td", { class: "ci-role" }, m.role === "lead" ? "Lead" : "Member"),
            withEmail && el("td", { class: "ci-email" }, p.email || ""),
            el("td", { class: "ci-time" }), el("td", { class: "ci-notes" })]);
        }),
        Array.from({ length: SPARE_ROWS }, () => row([
          el("td", { class: "ci-tick" }, el("span", { class: "ci-box" })), el("td", {}), el("td", {}),
          withEmail && el("td", {}), el("td", {}), el("td", {})])))));

  $("#ci-note").replaceChildren(
    listed.length
      ? `${listed.length} ${listed.length === 1 ? "sheet" : "sheets"}, ${people} ${people === 1 ? "person" : "people"}. Leads come first, then everyone by name, and each sheet ends with ${SPARE_ROWS} empty lines for people who join on the day. Volunteers who declined are left out. `
      : "",
    empty.length ? `No sheet for ${empty.map((x) => x.t.name).join(", ")}: nobody is seated there yet. ` : "",
    "Print opens your browser's print dialog, where you can also save the sheets as a PDF.");
  $("#checkin").className = "checkin" + ($("#ci-pages").checked ? " paged" : "");
  $("#checkin").replaceChildren(...(listed.length ? listed.map(sheet) : [el("div", { class: "empty" }, "Nobody is seated yet, so there is nothing to print. Seat people in the Seats view.")]));
  $("#ci-print").disabled = !listed.length;
}
