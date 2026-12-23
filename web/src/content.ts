// The open Document or Image.

import { drawMermaid } from './mermaid';
import { patch } from './patch';
import { percentDecode } from './urls';

/** The URL paths of Images whose files changed, or 'all' if any may have. */
export type ChangedImages = readonly string[] | 'all';

export interface Content {
  /**
   * Shows a newly sent version, without moving what is being read or disturbing
   * what did not change. If this throws, what is shown matches no version sent,
   * so no later one can be shown either.
   */
  show(next: HTMLElement, changed: ChangedImages): void;
}

/**
 * Takes charge of an element that holds the content as the server sent it.
 * `covered` tells how much of the window's top is hidden under other things.
 */
export function createContent(element: HTMLElement, covered: () => number): Content {
  // As the server sent it. The live one drifts from this as diagrams are drawn
  // and <details> opened, but its nodes stay in the same places.
  let sent = element.cloneNode(true);
  const diagrams = new Map<Element, string>();
  const darkTheme = matchMedia('(prefers-color-scheme: dark)');

  /**
   * Runs a change to the content without moving what is being read. The change
   * adds to `touched` the elements it alters inside, as those cannot hold the place.
   */
  function keepPlace(change: (touched: Set<Node>) => void) {
    const { style } = document.documentElement;
    const top = covered();
    const visible = [...element.querySelectorAll('*')]
      .filter((node) => node instanceof HTMLElement)
      .map((node) => ({ node, box: node.getBoundingClientRect() }))
      .filter(({ box }) => box.bottom > top && box.top < innerHeight);
    // The browser's own scroll anchoring would correct the position a second time.
    style.overflowAnchor = 'none';
    try {
      const scroll = scrollY;
      const touched = new Set<Node>();
      change(touched);
      if (scroll > 0) {
        const anchor = visible.find(({ node }) => node.isConnected && !touched.has(node));
        const to = anchor ? scrollY + anchor.node.getBoundingClientRect().top - anchor.box.top : scroll;
        scrollTo({ top: to, behavior: 'instant' });
      }
    } finally {
      requestAnimationFrame(() => style.removeProperty('overflow-anchor'));
    }
  }

  /** Adds what the server's HTML leaves to the browser. */
  function prepare(elements: Element[]) {
    const all = <T extends Element>(selector: string) =>
      elements.flatMap((element) => [
        ...(element.matches(selector) ? [element as T] : []),
        ...element.querySelectorAll<T>(selector),
      ]);
    for (const link of all<HTMLAnchorElement>('a[href]')) {
      if (/^https?:$/.test(link.protocol) && link.origin !== location.origin) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
    }
    for (const code of all('pre > code.language-mermaid')) {
      const diagram = document.createElement('div');
      diagram.className = 'diagram';
      const pre = code.parentElement!;
      pre.replaceWith(diagram);
      diagram.append(pre);
      diagrams.set(diagram, code.textContent!);
      draw(diagram);
    }
  }

  async function draw(diagram: Element) {
    const text = diagrams.get(diagram)!;
    const result = document.createElement('div');
    try {
      result.innerHTML = await drawMermaid(text, darkTheme.matches);
    } catch (error) {
      const reason = document.createElement('p');
      reason.setAttribute('role', 'alert');
      reason.textContent = `This diagram could not be drawn: ${(error as Error).message ?? error}`;
      const pre = document.createElement('pre');
      pre.textContent = text;
      result.append(reason, pre);
    }
    if (!diagram.isConnected) return;
    keepPlace((touched) => {
      for (let around = diagram.parentElement!; around !== element; around = around.parentElement!) touched.add(around);
      diagram.replaceChildren(...result.childNodes);
    });
  }

  function reloadImages(changed: ChangedImages) {
    const paths = changed === 'all' ? changed : new Set(changed.map(percentDecode));
    for (const img of element.querySelectorAll<HTMLImageElement>('img[src]')) {
      // Anyone can write anything in a Document.
      if (!URL.canParse(img.src)) continue;
      const url = new URL(img.src);
      if (url.origin !== location.origin) continue;
      if (paths !== 'all' && !paths.has(percentDecode(url.pathname))) continue;
      url.searchParams.set('v', String(Date.now()));
      img.src = url.href;
    }
  }

  darkTheme.addEventListener('change', () => {
    for (const diagram of diagrams.keys()) {
      if (diagram.isConnected) draw(diagram);
      else diagrams.delete(diagram);
    }
  });
  prepare([...element.children]);

  return {
    show(next, changed) {
      keepPlace((touched) => {
        const added: Element[] = [];
        patch(element, sent, next, touched, added);
        sent = next;
        prepare(added);
        reloadImages(changed);
      });
    },
  };
}
