// Share: a compact image of every team, to copy or download for WhatsApp.

import { $, el, status } from "../dom.js";
import { S, seatsOf, replyStatus, sortSeats, eventInfo } from "../state.js";


export function init() {
  for (const s of ["#sh-core", "#sh-conf", "#sh-email"]) $(s).addEventListener("change", render);
  $("#sh-dl").addEventListener("click", async () => {
    try {
      const canvas = await toCanvas();
      const a = el("a", { href: canvas.toDataURL("image/png"), download: `${S.eventId}-teams-${new Date().toISOString().slice(0, 10)}.png` });
      document.body.append(a); a.click(); a.remove();
      status("#sh-state", "Downloaded");
    } catch (e) { status("#sh-state", e.message, true); }
  });
  $("#sh-copy").addEventListener("click", async () => {
    // Browsers only allow writing images to the clipboard over HTTPS or on localhost. On the LAN
    // server (plain HTTP) show the image in a new tab instead, where right-click > Copy image works.
    // The tab is opened now, before rendering, so the popup blocker still sees the click.
    const tab = navigator.clipboard && typeof ClipboardItem === "function" ? null : window.open("", "_blank");
    try {
      const canvas = await toCanvas();
      const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
      if (tab) {
        tab.location.href = URL.createObjectURL(blob);
        status("#sh-state", "Opened in a new tab: right-click the image and choose Copy image");
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      status("#sh-state", "Copied. Paste it in WhatsApp");
    } catch (e) {
      tab?.close();
      status("#sh-state", `Couldn't copy (${e.message}). Use Download PNG instead.`, true);
    }
  });
}

export function render() {
  const withCore = $("#sh-core").checked, withConf = $("#sh-conf").checked, withEmail = $("#sh-email").checked;
  const teams = S.teams.filter((t) => withCore || t.id !== "core");
  const nameNode = (m) => {
    const p = S.people.get(m.id), conf = replyStatus(m.id);
    return el("span", {}, p.name, withConf && conf === "confirmed" ? el("span", { class: "ok" }, " ✓") : null,
      withEmail && p.email ? el("span", { class: "dim" }, ` (${p.email})`) : null);
  };
  const joined = (nodes) => nodes.flatMap((n, i) => (i ? [" · ", n] : [n]));
  const cells = teams.map((t) => {
    const seats = sortSeats(seatsOf(t.id).filter((m) => replyStatus(m.id) !== "declined"));
    const leads = seats.filter((m) => m.role === "lead"), rest = seats.filter((m) => m.role !== "lead");
    const n = new Set(seats.map((m) => m.id)).size;
    return el("div", { class: "sc-team" },
      el("div", { class: "sc-name" }, el("b", {}, t.name), el("span", {}, n + (n === 1 ? " person" : " people"))),
      leads.length ? el("div", { class: "sc-lead" }, el("em", {}, leads.length > 1 ? "Leads" : "Lead"), joined(leads.map(nameNode)))
        : t.leadSeat === false ? null : el("div", { class: "sc-lead open" }, el("em", {}, "Lead"), "open"),
      el("div", { class: "sc-members" }, rest.length ? joined(rest.map(nameNode)) : el("span", { class: "dim" }, "No members yet")));
  });
  if (cells.length % 2) cells[cells.length - 1].style.gridColumn = "1 / -1";
  const total = new Set(teams.flatMap((t) => seatsOf(t.id).map((m) => m.id))).size;
  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const ev = eventInfo();
  // the card's header is dark, so it takes the logo made for dark backgrounds; without one, the event's name
  const brand = ev.logo && ev.logo.dark ? el("img", { src: ev.logo.dark, alt: ev.name, width: "176", height: "44" }) : el("div", { class: "sc-event" }, ev.name);
  $("#sharecard").replaceChildren(
    el("div", { class: "sc-head" },
      el("div", {}, brand,
        el("h2", {}, "Volunteer teams"), el("div", { class: "sub" }, [ev.place, `${teams.length} teams`, `${total} people`].filter(Boolean).join(" · "))),
      el("div", { class: "date" }, "Updated " + today)),
    el("div", { class: "sc-grid" }, cells),
    el("div", { class: "sc-foot" }, el("span", {}, withConf ? "✓ confirmed by email" : ""), el("span", {}, ev.website)));
}

async function toCanvas() {
  if (typeof html2canvas !== "function") throw new Error("Image library didn't load (are you offline?)");
  await document.fonts.ready;
  const backgroundColor = getComputedStyle($("#sharecard")).backgroundColor; // the event's --sc-paper
  return html2canvas($("#sharecard"), { scale: 2, backgroundColor, logging: false }); // eslint-disable-line no-undef
}
