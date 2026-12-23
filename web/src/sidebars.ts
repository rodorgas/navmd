// Which sidebars are open, and how wide.

import { stored } from './stored';

const SIDEBARS = ['explorer', 'outline'] as const;
export type Sidebar = (typeof SIDEBARS)[number];

export interface SidebarParts {
  panel: HTMLElement;
  toggle: HTMLElement;
  /** Dragged to resize it. */
  handle: HTMLElement;
}

// What the reader chose, as kept between pages and versions of navmd. A sidebar
// without a choice is open if the window is wide enough, and has its usual width.
type Choices = Partial<Record<Sidebar, 'open' | 'closed'>>;
type Widths = Partial<Record<Sidebar, number>>;
const CHOICES_KEY = 'navmd:panels';
const WIDTHS_KEY = 'navmd:widths';
const storedChoices = () => stored<Choices>(() => localStorage, CHOICES_KEY, {});
const storedWidths = () => stored<Widths>(() => localStorage, WIDTHS_KEY, {});

// The stylesheet has its own copy of these.
const NARROW = '(max-width: 760px)';
const LEAST_WIDTH = 160;
const MOST_OF_WINDOW = 0.4;

function choose(sidebar: Sidebar, choice?: 'open' | 'closed') {
  const { dataset } = document.documentElement;
  if (choice) dataset[sidebar] = choice;
  else delete dataset[sidebar];
}

function setWidth(sidebar: Sidebar, width?: number) {
  const { style } = document.documentElement;
  if (width === undefined) style.removeProperty(`--${sidebar}-width`);
  else style.setProperty(`--${sidebar}-width`, `${width}px`);
}

/**
 * Applies what the reader chose on earlier pages. To be called before the first
 * paint, so a collapsed sidebar never flashes open, nor a resized one jumps.
 */
export function restoreSidebars() {
  const choices = storedChoices();
  const widths = storedWidths();
  // In a window this narrow an open sidebar would cover the file just chosen.
  const covers = matchMedia(NARROW).matches;
  for (const sidebar of SIDEBARS) {
    const choice = choices[sidebar];
    if (choice === 'closed' || (choice === 'open' && !covers)) choose(sidebar, choice);
    const width = widths[sidebar];
    if (typeof width === 'number') setWidth(sidebar, width);
  }
}

/** Lets the reader toggle and resize the sidebars. */
export function controlSidebars(parts: Record<Sidebar, SidebarParts>) {
  const isShown = (sidebar: Sidebar) => getComputedStyle(parts[sidebar].panel).display !== 'none';
  const widthOf = (sidebar: Sidebar) => parts[sidebar].panel.getBoundingClientRect().width;

  /** Tells assistive technology how things stand. */
  function describe() {
    for (const sidebar of SIDEBARS) {
      const { toggle, handle } = parts[sidebar];
      toggle.setAttribute('aria-expanded', String(isShown(sidebar)));
      handle.setAttribute('aria-valuenow', String(Math.round(widthOf(sidebar))));
      handle.setAttribute('aria-valuemin', String(LEAST_WIDTH));
      handle.setAttribute('aria-valuemax', String(Math.round(innerWidth * MOST_OF_WINDOW)));
    }
  }

  function toggle(sidebar: Sidebar) {
    const show = !isShown(sidebar);
    // Without a choice the window width decides, so only remember choices that differ from it.
    choose(sidebar);
    if (isShown(sidebar) !== show) choose(sidebar, show ? 'open' : 'closed');
    const { explorer, outline } = document.documentElement.dataset;
    localStorage.setItem(CHOICES_KEY, JSON.stringify({ explorer, outline }));
    describe();
  }

  /** Sets a sidebar's width, or without one gives it back its default. */
  function resize(sidebar: Sidebar, width?: number) {
    const widths = storedWidths();
    setWidth(sidebar, width);
    if (width === undefined) {
      delete widths[sidebar];
    } else {
      // As limited by the stylesheet, so dragging back responds at once.
      widths[sidebar] = Math.round(widthOf(sidebar));
      setWidth(sidebar, widths[sidebar]);
    }
    localStorage.setItem(WIDTHS_KEY, JSON.stringify(widths));
    describe();
  }

  for (const sidebar of SIDEBARS) {
    const { toggle: button, handle } = parts[sidebar];
    button.addEventListener('click', () => toggle(sidebar));

    // The outline is on the right, so it grows leftwards.
    const direction = sidebar === 'explorer' ? 1 : -1;
    let grabbed: { x: number; width: number } | undefined;
    // Or the browser would select text along the way, then drag that instead.
    handle.addEventListener('mousedown', (event) => event.preventDefault());
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      handle.setPointerCapture(event.pointerId);
      grabbed = { x: event.clientX, width: widthOf(sidebar) };
    });
    handle.addEventListener('pointermove', (event) => {
      // A click that does not move must not fix the width.
      if (!grabbed || event.clientX === grabbed.x) return;
      resize(sidebar, grabbed.width + direction * (event.clientX - grabbed.x));
    });
    handle.addEventListener('lostpointercapture', () => (grabbed = undefined));
    handle.addEventListener('dblclick', () => resize(sidebar));
    handle.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0;
      if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      resize(sidebar, widthOf(sidebar) + direction * step);
    });
  }
  addEventListener('resize', describe);
  describe();
}
