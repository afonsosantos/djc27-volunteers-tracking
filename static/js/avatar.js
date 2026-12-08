// A person's picture: their Gravatar photo if they have one, otherwise their initials on a colour
// derived from their name.
//
// Privacy: asking Gravatar for a photo sends it the SHA-256 hash of the person's email address (never
// the address itself), straight from this browser. Only call this for people who are shown with a
// photo on purpose (seated people), not for every applicant.

import { el } from "./dom.js";

const PIXELS = 96; // drawn at up to 40px; 96 keeps it sharp on a retina screen
const hashes = new Map(); // email -> Promise<hex sha-256>
const known = new Map();  // email -> { hash, ok }: remembered so re-renders don't flicker or re-ask

function hashOf(email) {
  if (!hashes.has(email)) {
    const bytes = new TextEncoder().encode(email.trim().toLowerCase());
    hashes.set(email, crypto.subtle.digest("SHA-256", bytes)
      .then((buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("")));
  }
  return hashes.get(email);
}

function initials(name) {
  const words = (name || "?").trim().split(/\s+/);
  return ((words[0][0] || "") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}
function hue(name) {
  let h = 0;
  for (const c of name || "") h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
}

function photo(hash) {
  // d=404: no placeholder image, so a missing photo fails and the initials stay
  return el("img", { src: `https://gravatar.com/avatar/${hash}?s=${PIXELS}&d=404`, alt: "", draggable: "false", referrerpolicy: "no-referrer", decoding: "async" });
}

/** avatar(person, "lg website") -> <span class="avatar lg website">. Extra classes set the size and ring colour. */
export function avatar(p, cls = "") {
  const box = el("span", { class: "avatar " + cls, "aria-hidden": "true" }, initials(p.name));
  box.style.setProperty("--hue", hue(p.name));
  if (!p.email || !globalThis.crypto?.subtle) return box;
  const seen = known.get(p.email);
  if (seen) {
    if (seen.ok) { const img = photo(seen.hash); img.className = "ok"; box.append(img); }
    return box;
  }
  hashOf(p.email).then((hash) => {
    const img = photo(hash);
    img.addEventListener("load", () => { known.set(p.email, { hash, ok: true }); img.className = "ok"; });
    img.addEventListener("error", () => { known.set(p.email, { hash, ok: false }); img.remove(); });
    box.append(img);
  });
  return box;
}
