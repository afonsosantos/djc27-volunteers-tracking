// Theme button: Auto (follow the system) → Light → Dark. The choice is a per-browser preference.
// The CSS reads data-theme on <html>; index.html applies a stored choice before the first paint.

import { $ } from "./dom.js";

const KEY = "djc27-theme";
const ORDER = ["auto", "light", "dark"];
const LABEL = { auto: "Theme: Auto", light: "Theme: Light", dark: "Theme: Dark" };

function current() {
  const t = document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : "auto";
}

function apply(theme) {
  if (theme === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try {
    if (theme === "auto") localStorage.removeItem(KEY); else localStorage.setItem(KEY, theme);
  } catch (e) { /* private window: the choice lasts until reload */ }
  $("#theme").textContent = LABEL[theme];
}

export function init() {
  $("#theme").textContent = LABEL[current()];
  $("#theme").addEventListener("click", () => apply(ORDER[(ORDER.indexOf(current()) + 1) % ORDER.length]));
}
