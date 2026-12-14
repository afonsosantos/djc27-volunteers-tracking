// Small DOM and text helpers shared by every view.

export const $ = (s) => document.querySelector(s);
export const $$ = (s) => [...document.querySelectorAll(s)];

// Markers that tell password managers to leave a field alone (Bitwarden, 1Password, LastPass, Dashlane).
// Static fields have them in index.html; fields made here get them on creation.
const NO_AUTOFILL = { autocomplete: "off", "data-bwignore": "true", "data-1p-ignore": "", "data-lpignore": "true", "data-form-type": "other" };
const FIELD_TAGS = new Set(["input", "textarea", "select"]);

/** el("div", {class, onclick, ...attrs}, ...children). Children may be nodes, strings, arrays, null or false. */
export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  const all = FIELD_TAGS.has(tag) ? { ...NO_AUTOFILL, ...attrs } : attrs;
  for (const [k, v] of Object.entries(all)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k.nodeType ? k : String(k));
  return n;
}

/** Lowercase, accents and extra spaces removed: for matching names. */
export const norm = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** The form's timestamps: M/D/YYYY in an English sheet, D/M/YYYY ("dmy", event.json dateOrder) in some
 *  others. YYYY/MM/DD (a Portuguese sheet) is recognised by its four-digit first part, whatever the order. */
export function parseDate(s, order = "mdy") {
  const m = /^(\d+)\/(\d+)\/(\d+)/.exec(s || "");
  if (!m) return null;
  if (m[1].length === 4) return new Date(+m[1], +m[2] - 1, +m[3]);
  const [month, day] = order === "dmy" ? [m[2], m[1]] : [m[1], m[2]];
  return new Date(+m[3], +month - 1, +day);
}
export const fmtDate = (d) => (d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");

/** Show a short status message in one of the .savestate spans. */
export function status(target, text, isError = false) {
  const s = typeof target === "string" ? $(target) : target;
  s.textContent = text;
  s.className = "savestate" + (isError ? " err" : "");
}

/** A button that toggles aria-pressed inside a .seg group. */
export function pressOnly(selector, active) {
  for (const b of $$(selector)) b.setAttribute("aria-pressed", b === active ? "true" : "false");
}

export const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? u : null);
