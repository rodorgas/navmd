// The sidebar with the headings of the open Document.

import { percentDecode } from './urls';

export interface Outline {
  /**
   * Shows a newly sent Outline. To be called after every change to the content,
   * even if the Outline is the same: the headings may have moved.
   */
  show(next: HTMLElement): void;
}

/**
 * Takes charge of an element that holds the Outline as the server sent it.
 * `covered` tells how much of the window's top is hidden under other things.
 */
export function createOutline(element: HTMLElement, covered: () => number): Outline {
  // To tell whether a later one differs.
  let sent = element.innerHTML;

  /** Marks the heading being read. */
  function mark() {
    const links = [...element.querySelectorAll('a')];
    const headings = links.map((link) => document.getElementById(percentDecode(link.hash.slice(1))));
    const line = covered() + 80;
    let current = headings.findLastIndex((heading) => heading && heading.getBoundingClientRect().top <= line);
    const atEnd = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    if (atEnd) current = headings.length - 1;
    links.forEach((link, i) => {
      if (i === Math.max(current, 0)) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  }

  let marking = false;
  function markSoon() {
    if (marking) return;
    marking = true;
    requestAnimationFrame(() => {
      marking = false;
      mark();
    });
  }
  addEventListener('scroll', markSoon, { passive: true });
  addEventListener('resize', markSoon);
  mark();

  return {
    show(next) {
      if (next.innerHTML !== sent) {
        sent = next.innerHTML;
        element.innerHTML = sent;
      }
      mark();
    },
  };
}
