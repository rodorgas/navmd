// What the server marks in a page for the scripts to find. See src/page.rs.
//
// data-navmd marks navmd's own elements. The sanitizer strips data attributes
// from Documents, so their HTML cannot pose as part of the interface.

/** What differs from one version of a page to the next. */
export interface Page {
  title: string;
  /** Whether there is a file or folder at this address, that navmd could show. */
  exists: boolean;
  content: HTMLElement;
  explorer: HTMLElement;
  outline: HTMLElement;
}

function find<T extends HTMLElement = HTMLElement>(selector: string, within: Document): T {
  const element = within.querySelector<T>(selector);
  if (!element) throw new Error(`The page has no ${selector}`);
  return element;
}

const part = <T extends HTMLElement>(name: string, within: Document) => find<T>(`[data-navmd="${name}"]`, within);

/** The path of the Root a page was served from, if navmd served it. */
export const rootOf = (page: Document) => page.documentElement.dataset.root;

export function readPage(page: Document): Page {
  return {
    title: page.title,
    exists: page.documentElement.dataset.status === '200',
    content: part('content', page),
    explorer: part('explorer', page),
    outline: part('outline', page),
  };
}

/** What stays the same around the content for as long as a page is open. */
export function readFrame(page: Document) {
  const sidebar = (name: 'explorer' | 'outline') => ({
    panel: part(`${name}-panel`, page),
    toggle: find(`[data-toggle="${name}"]`, page),
    handle: find(`[data-resize="${name}"]`, page),
  });
  return {
    bar: part('bar', page),
    notice: part('notice', page),
    filter: part<HTMLInputElement>('filter', page),
    sidebars: { explorer: sidebar('explorer'), outline: sidebar('outline') },
  };
}

/** The path of a folder in the Explorer. */
export const folderPath = (folder: HTMLDetailsElement) => folder.dataset.folder!;

/** The link to the open file in the Explorer. */
export const currentFile = (explorer: HTMLElement) => explorer.querySelector('[aria-current]');
