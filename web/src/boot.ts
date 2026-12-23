// Runs before the first paint, so a collapsed sidebar never flashes open, nor a resized one jumps.
try {
  const panels = JSON.parse(localStorage.getItem('navmd:panels')!) ?? {};
  // In a window this narrow (see app.css) an open sidebar would cover the file just chosen.
  const covers = matchMedia('(max-width: 760px)').matches;
  for (const [panel, state] of Object.entries<string>(panels)) {
    if (!(covers && state === 'open')) document.documentElement.dataset[panel] = state;
  }
} catch {}
try {
  const widths = JSON.parse(localStorage.getItem('navmd:widths')!) ?? {};
  for (const [panel, width] of Object.entries(widths)) {
    document.documentElement.style.setProperty(`--${panel}-width`, `${width}px`);
  }
} catch {}
