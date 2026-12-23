// Compiled from web/src. Edit it there, then run `npm run build` in web/.
"use strict";
(() => {
  // src/boot.ts
  try {
    const panels = JSON.parse(localStorage.getItem("navmd:panels")) ?? {};
    const covers = matchMedia("(max-width: 760px)").matches;
    for (const [panel, state] of Object.entries(panels)) {
      if (!(covers && state === "open")) document.documentElement.dataset[panel] = state;
    }
  } catch {
  }
  try {
    const widths = JSON.parse(localStorage.getItem("navmd:widths")) ?? {};
    for (const [panel, width] of Object.entries(widths)) {
      document.documentElement.style.setProperty(`--${panel}-width`, `${width}px`);
    }
  } catch {
  }
})();
