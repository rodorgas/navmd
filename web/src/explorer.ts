// The sidebar with the Root's folder tree.

import { currentFile, folderPath } from './page';
import { stored } from './stored';

export interface Explorer {
  /** Shows a newly sent tree, keeping folders and filter as the reader left them. */
  show(next: HTMLElement): void;
  /** Takes on what later pages remembered, for a page back from the browser's cache. */
  restore(): void;
}

interface Remembered {
  open: string[];
  scroll: number;
}

/** Takes charge of an element that holds the tree as the server sent it. */
export function createExplorer({ element, panel, filter, root }: {
  element: HTMLElement;
  /** What the tree scrolls in. */
  panel: HTMLElement;
  filter: HTMLInputElement;
  root: string;
}): Explorer {
  // Another Root may have used this port before, in this same tab.
  const key = `navmd:explorer:${root}`;
  const remembered = () => stored<Remembered>(() => sessionStorage, key, { open: [], scroll: 0 });
  const folders = () => [...element.querySelectorAll('details')];

  // To tell whether a later one differs.
  let sent = element.innerHTML;
  let openFolders = new Set(remembered().open);

  /** Shows what matches the filter, or the folders as the reader left them. */
  function arrange() {
    const wanted = filter.value.trim().normalize().toLowerCase();
    for (const link of element.querySelectorAll('a')) {
      link.parentElement!.hidden = !link.textContent!.normalize().toLowerCase().includes(wanted);
    }
    // Innermost first, so that a folder knows whether its subfolders are hidden.
    for (const folder of folders().reverse()) {
      folder.parentElement!.hidden = !folder.querySelector(':scope > ul > li:not([hidden])');
      folder.open = wanted !== '' || openFolders.has(folderPath(folder));
    }
  }

  function revealCurrentFile() {
    const link = currentFile(element);
    const isCollapsed = panel.getClientRects().length === 0;
    if (!link || isCollapsed) return;
    const { top, bottom } = link.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    if (top < box.top + filter.offsetHeight || bottom > box.bottom) {
      panel.scrollTop += top - box.top - box.height / 2;
    }
  }

  element.addEventListener('click', (event) => {
    const folder = (event.target as Element).closest('summary')?.parentElement as HTMLDetailsElement | undefined;
    if (!folder || filter.value.trim()) return;
    // The click has yet to toggle it.
    if (folder.open) openFolders.delete(folderPath(folder));
    else openFolders.add(folderPath(folder));
  });
  filter.addEventListener('input', arrange);
  filter.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    filter.value = '';
    arrange();
  });
  addEventListener('pagehide', () => {
    const state: Remembered = { open: [...openFolders], scroll: panel.scrollTop };
    sessionStorage.setItem(key, JSON.stringify(state));
  });

  // The server opens those around the open file.
  for (const folder of folders()) if (folder.open) openFolders.add(folderPath(folder));
  arrange();
  panel.scrollTop = remembered().scroll;
  revealCurrentFile();

  return {
    show(next) {
      if (next.innerHTML === sent) return;
      sent = next.innerHTML;
      element.innerHTML = sent;
      arrange();
    },
    restore() {
      openFolders = new Set(remembered().open);
      arrange();
    },
  };
}
