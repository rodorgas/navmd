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

// The stylesheet has its own copy of this.
const NARROW = '(max-width: 760px)';

function choose(sidebar: Sidebar, choice?: 'open' | 'closed') {
  const { dataset } = document.documentElement;
  if (choice) dataset[sidebar] = choice;
  else delete dataset[sidebar];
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
    if (typeof width === 'number') {
      document.documentElement.style.setProperty(`--${sidebar}-width`, `${width}px`);
    }
  }
}

interface Limits {
  min: number;
  max: number;
}

/** Lets the reader toggle and resize the sidebars. */
export function controlSidebars(parts: Record<Sidebar, SidebarParts>) {
  const isShown = (sidebar: Sidebar) => getComputedStyle(parts[sidebar].panel).display !== 'none';
  const widthOf = (sidebar: Sidebar) => parts[sidebar].panel.getBoundingClientRect().width;

  /** How narrow and wide the stylesheet lets a sidebar be. */
  function limitsOf(sidebar: Sidebar): Limits {
    const { minWidth, maxWidth } = getComputedStyle(parts[sidebar].panel);
    return { min: parseFloat(minWidth), max: parseFloat(maxWidth) };
  }

  /** Tells assistive technology how things stand. */
  function describe() {
    for (const sidebar of SIDEBARS) {
      const { toggle, handle } = parts[sidebar];
      const { min, max } = limitsOf(sidebar);
      toggle.setAttribute('aria-expanded', String(isShown(sidebar)));
      handle.setAttribute('aria-valuenow', String(Math.round(widthOf(sidebar))));
      handle.setAttribute('aria-valuemin', String(Math.round(min)));
      handle.setAttribute('aria-valuemax', String(Math.round(max)));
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

  /** Shows a sidebar at a width within its limits, which it returns. */
  function setWidth(sidebar: Sidebar, width: number, { min, max }: Limits) {
    const allowed = Math.round(Math.max(min, Math.min(width, max)));
    // Not through the variable on <html>: changing that restyles every element of the page.
    parts[sidebar].panel.style.flexBasis = `${allowed}px`;
    return allowed;
  }

  /** Remembers a sidebar's width, or without one gives it back its default. */
  function keepWidth(sidebar: Sidebar, width?: number) {
    if (width === undefined) {
      document.documentElement.style.removeProperty(`--${sidebar}-width`);
      parts[sidebar].panel.style.removeProperty('flex-basis');
    }
    localStorage.setItem(WIDTHS_KEY, JSON.stringify({ ...storedWidths(), [sidebar]: width }));
    describe();
  }

  for (const sidebar of SIDEBARS) {
    const { toggle: button, handle } = parts[sidebar];
    button.addEventListener('click', () => toggle(sidebar));

    // The outline is on the right, so it grows leftwards.
    const direction = sidebar === 'explorer' ? 1 : -1;
    let grabbed: { from: number; to?: number; width: number; limits: Limits; frame?: number } | undefined;
    // Or the browser would select text along the way, then drag that instead.
    handle.addEventListener('mousedown', (event) => event.preventDefault());
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      handle.setPointerCapture(event.pointerId);
      grabbed = { from: event.clientX, width: widthOf(sidebar), limits: limitsOf(sidebar) };
    });
    const follow = ({ from, to = from, width, limits }: NonNullable<typeof grabbed>) =>
      setWidth(sidebar, width + direction * (to - from), limits);
    handle.addEventListener('pointermove', (event) => {
      if (!grabbed) return;
      // A click that does not move must not fix the width.
      if (grabbed.to === undefined && event.clientX === grabbed.from) return;
      const held = grabbed;
      held.to = event.clientX;
      // Laying out a long Document takes a while, so at most once a frame.
      held.frame ??= requestAnimationFrame(() => {
        held.frame = undefined;
        follow(held);
      });
    });
    handle.addEventListener('lostpointercapture', () => {
      if (grabbed?.to !== undefined) {
        if (grabbed.frame !== undefined) cancelAnimationFrame(grabbed.frame);
        keepWidth(sidebar, follow(grabbed));
      }
      grabbed = undefined;
    });
    handle.addEventListener('dblclick', () => keepWidth(sidebar));
    handle.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0;
      if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      keepWidth(sidebar, setWidth(sidebar, widthOf(sidebar) + direction * step, limitsOf(sidebar)));
    });
  }
  addEventListener('resize', describe);
  describe();
}
