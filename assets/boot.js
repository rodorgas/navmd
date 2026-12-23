// Compiled from web/src. Edit it there, then run `npm run build` in web/.
"use strict";
(() => {
  // src/stored.ts
  function stored(storage, key, fallback) {
    try {
      return JSON.parse(storage().getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  // src/sidebars.ts
  var SIDEBARS = ["explorer", "outline"];
  var CHOICES_KEY = "navmd:panels";
  var WIDTHS_KEY = "navmd:widths";
  var storedChoices = () => stored(() => localStorage, CHOICES_KEY, {});
  var storedWidths = () => stored(() => localStorage, WIDTHS_KEY, {});
  var NARROW = "(max-width: 760px)";
  function choose(sidebar, choice) {
    const { dataset } = document.documentElement;
    if (choice) dataset[sidebar] = choice;
    else delete dataset[sidebar];
  }
  function restoreSidebars() {
    const choices = storedChoices();
    const widths = storedWidths();
    const covers = matchMedia(NARROW).matches;
    for (const sidebar of SIDEBARS) {
      const choice = choices[sidebar];
      if (choice === "closed" || choice === "open" && !covers) choose(sidebar, choice);
      const width = widths[sidebar];
      if (typeof width === "number") {
        document.documentElement.style.setProperty(`--${sidebar}-width`, `${width}px`);
      }
    }
  }

  // src/boot.ts
  restoreSidebars();
})();
