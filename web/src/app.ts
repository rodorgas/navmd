// data-navmd marks navmd's own elements. The sanitizer strips data attributes
// from Documents, so their HTML cannot pose as part of the interface.
const part = <T extends HTMLElement = HTMLElement>(name: string, within: ParentNode = document) =>
  within.querySelector(`[data-navmd="${name}"]`) as T;

const html = document.documentElement;
const bar = part('bar');
const content = part('content');
const explorer = part('explorer');
const explorerPanel = part('explorer-panel');
const outline = part('outline');
const filter = part<HTMLInputElement>('filter');
const notice = part('notice');

function stored<T>(storage: Storage, key: string, fallback: T): T {
  try {
    return JSON.parse(storage.getItem(key)!) ?? fallback;
  } catch {
    return fallback;
  }
}

/* Sidebars */

type Panel = 'explorer' | 'outline';

const toggles = [...document.querySelectorAll<HTMLElement>('[data-toggle]')];
const isShown = (panel: Panel) => getComputedStyle(part(`${panel}-panel`)).display !== 'none';

function togglePanel(panel: Panel) {
  const show = !isShown(panel);
  // Without a choice the window width decides, so only remember choices that differ from it.
  delete html.dataset[panel];
  if (isShown(panel) !== show) html.dataset[panel] = show ? 'open' : 'closed';
  const { explorer, outline } = html.dataset;
  localStorage.setItem('navmd:panels', JSON.stringify({ explorer, outline }));
  describeToggles();
  describeHandles();
}

function describeToggles() {
  for (const button of toggles) button.setAttribute('aria-expanded', String(isShown(button.dataset.toggle as Panel)));
}

for (const button of toggles) button.addEventListener('click', () => togglePanel(button.dataset.toggle as Panel));
addEventListener('resize', describeToggles);
describeToggles();

const handles = [...document.querySelectorAll<HTMLElement>('[data-resize]')];
const widthOf = (panel: Panel) => part(`${panel}-panel`).getBoundingClientRect().width;

/** Sets a sidebar's width, or without one gives it back its default. */
function resizePanel(panel: Panel, width?: number) {
  const property = `--${panel}-width`;
  const widths = stored<Partial<Record<Panel, number>>>(localStorage, 'navmd:widths', {});
  if (width === undefined) {
    html.style.removeProperty(property);
    delete widths[panel];
  } else {
    html.style.setProperty(property, `${width}px`);
    // As limited by the stylesheet, so dragging back responds at once.
    widths[panel] = Math.round(widthOf(panel));
    html.style.setProperty(property, `${widths[panel]}px`);
  }
  localStorage.setItem('navmd:widths', JSON.stringify(widths));
  describeHandles();
}

function describeHandles() {
  for (const handle of handles) {
    handle.setAttribute('aria-valuenow', String(Math.round(widthOf(handle.dataset.resize as Panel))));
    handle.setAttribute('aria-valuemin', '160');
    handle.setAttribute('aria-valuemax', String(Math.round(innerWidth * 0.4)));
  }
}

for (const handle of handles) {
  const panel = handle.dataset.resize as Panel;
  // The outline is on the right, so it grows leftwards.
  const direction = panel === 'explorer' ? 1 : -1;
  let grabbed: { x: number; width: number } | undefined;
  // Or the browser would select text along the way, then drag that instead.
  handle.addEventListener('mousedown', (event) => event.preventDefault());
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    handle.setPointerCapture(event.pointerId);
    grabbed = { x: event.clientX, width: widthOf(panel) };
  });
  handle.addEventListener('pointermove', (event) => {
    // A click that does not move must not fix the width.
    if (!grabbed || event.clientX === grabbed.x) return;
    resizePanel(panel, grabbed.width + direction * (event.clientX - grabbed.x));
  });
  handle.addEventListener('lostpointercapture', () => (grabbed = undefined));
  handle.addEventListener('dblclick', () => resizePanel(panel));
  handle.addEventListener('keydown', (event) => {
    const step = ({ ArrowLeft: -16, ArrowRight: 16 } as Record<string, number | undefined>)[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    resizePanel(panel, widthOf(panel) + direction * step);
  });
}
addEventListener('resize', describeHandles);
describeHandles();

/* Explorer */

// Another Root may have used this port before, in this same tab.
const explorerKey = `navmd:explorer:${html.dataset.root}`;
const rememberedExplorer = () => stored<{ open: string[]; scroll: number }>(sessionStorage, explorerKey, { open: [], scroll: 0 });
let openFolders = new Set(rememberedExplorer().open);
const folders = () => [...explorer.querySelectorAll('details')];

function noteOpenFolders() {
  for (const folder of folders()) if (folder.open) openFolders.add(folder.dataset.folder!);
}

/** Shows what matches the filter, or the folders as the reader left them. */
function arrangeExplorer() {
  const wanted = filter.value.trim().normalize().toLowerCase();
  for (const link of explorer.querySelectorAll('a')) {
    link.parentElement!.hidden = !link.textContent.normalize().toLowerCase().includes(wanted);
  }
  // Innermost first, so that a folder knows whether its subfolders are hidden.
  for (const folder of folders().reverse()) {
    folder.parentElement!.hidden = !folder.querySelector(':scope > ul > li:not([hidden])');
    folder.open = wanted !== '' || openFolders.has(folder.dataset.folder!);
  }
}

explorer.addEventListener('click', (event) => {
  const folder = (event.target as Element).closest('summary')?.parentElement as HTMLDetailsElement | undefined;
  if (!folder || filter.value.trim()) return;
  // The click has yet to toggle it.
  if (folder.open) openFolders.delete(folder.dataset.folder!);
  else openFolders.add(folder.dataset.folder!);
});
filter.addEventListener('input', arrangeExplorer);
filter.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  filter.value = '';
  arrangeExplorer();
});

function revealCurrentFile() {
  const link = explorer.querySelector('[aria-current]');
  if (!link || !isShown('explorer')) return;
  const { top, bottom } = link.getBoundingClientRect();
  const panel = explorerPanel.getBoundingClientRect();
  if (top < panel.top + filter.offsetHeight || bottom > panel.bottom) {
    explorerPanel.scrollTop += top - panel.top - panel.height / 2;
  }
}

// As the server sent it, to tell whether a later one differs.
let shownExplorer = explorer.innerHTML;
noteOpenFolders();
arrangeExplorer();
explorerPanel.scrollTop = rememberedExplorer().scroll;
revealCurrentFile();
addEventListener('pagehide', () => {
  const state = { open: [...openFolders], scroll: explorerPanel.scrollTop };
  sessionStorage.setItem(explorerKey, JSON.stringify(state));
});

/* Outline */

let shownOutline = outline.innerHTML;

function markCurrentHeading() {
  const links = [...outline.querySelectorAll('a')];
  const headings = links.map((link) => document.getElementById(decodeURIComponent(link.hash.slice(1))));
  const line = bar.offsetHeight + 80;
  let current = headings.findLastIndex((heading) => heading && heading.getBoundingClientRect().top <= line);
  const atEnd = scrollY > 0 && scrollY + innerHeight >= html.scrollHeight - 2;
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
    markCurrentHeading();
  });
}
addEventListener('scroll', markSoon, { passive: true });
addEventListener('resize', markSoon);
markCurrentHeading();

/* Content */

/**
 * Runs a change to the content without moving what is being read. The change
 * adds to `touched` the elements it alters inside, as those cannot hold the place.
 */
function keepPlace(change: (touched: Set<Node>) => void) {
  const visible = [...content.querySelectorAll('*')]
    .filter((node) => node instanceof HTMLElement)
    .map((node) => ({ node, box: node.getBoundingClientRect() }))
    .filter(({ box }) => box.bottom > bar.offsetHeight && box.top < innerHeight);
  // The browser's own scroll anchoring would correct the position a second time.
  html.style.overflowAnchor = 'none';
  const scroll = scrollY;
  const touched = new Set<Node>();
  change(touched);
  if (scroll > 0) {
    const anchor = visible.find(({ node }) => node.isConnected && !touched.has(node));
    const top = anchor ? scrollY + anchor.node.getBoundingClientRect().top - anchor.box.top : scroll;
    scrollTo({ top, behavior: 'instant' });
  }
  requestAnimationFrame(() => html.style.removeProperty('overflow-anchor'));
}

// The content as the server sent it. The live one drifts from this as diagrams
// are drawn and <details> opened, but its nodes stay in the same places.
let sent = content.cloneNode(true) as HTMLElement;

/** Swaps in new content, leaving the nodes that did not change alone. */
function replaceContent(next: HTMLElement, touched: Set<Node>) {
  const added: Element[] = [];
  update(content, sent, next, touched, added);
  sent = next;
  prepare(added);
}

/** Turns `live`, which was sent as `before`, into `after`. */
function update(live: Node, before: Node, after: Node, touched: Set<Node>, added: Element[]) {
  touched.add(live);
  const liveNodes = [...live.childNodes];
  const oldNodes = [...before.childNodes];
  const newNodes = [...after.childNodes];
  const kept = matchUp(oldNodes.map(source), newNodes.map(source));
  const keptOld = new Set(kept.values());

  let old = 0;
  const removeUntil = (end: number) => {
    while (old < end) liveNodes[old++].remove();
  };
  newNodes.forEach((node, i) => {
    if (kept.has(i)) {
      removeUntil(kept.get(i)!);
      old++;
      return;
    }
    let gapEnd = old;
    while (gapEnd < oldNodes.length && !keptOld.has(gapEnd)) gapEnd++;
    const sameBlock = oldNodes.findIndex((other, j) => j >= old && j < gapEnd && isSameBlock(other, node));
    if (sameBlock !== -1) {
      removeUntil(sameBlock);
      update(liveNodes[old], oldNodes[old], node, touched, added);
      old++;
    } else {
      const copy = document.importNode(node, true);
      live.insertBefore(copy, liveNodes[old] ?? null);
      if (copy instanceof Element) added.push(copy);
    }
  });
  removeUntil(oldNodes.length);
}

const source = (node: Node) => (node as Element).outerHTML ?? (node as CharacterData).data;

const BLOCKS = 'ul, ol, li, table, thead, tbody, blockquote, details, div, section';

/** Whether two nodes are the same list, table or so, differing only inside. */
function isSameBlock(a: Node, b: Node) {
  return a instanceof Element && a.matches(BLOCKS) && a.cloneNode(false).isEqualNode(b.cloneNode(false));
}

/** Pairs up equal items, in order and as many as possible: new index to old index. */
function matchUp(before: string[], after: string[]) {
  const pairs = new Map<number, number>();
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) {
    pairs.set(start, start++);
  }
  let oldEnd = before.length;
  let newEnd = after.length;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    pairs.set(--newEnd, --oldEnd);
  }

  // The longest common subsequence of what is left between the two ends.
  const rows = oldEnd - start;
  const columns = newEnd - start;
  // Beyond this it would take too much memory, and little is left to preserve.
  if (rows * columns > 10_000_000) return pairs;
  const width = columns + 1;
  const longest = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      longest[i * width + j] =
        before[start + i] === after[start + j]
          ? longest[(i + 1) * width + j + 1] + 1
          : Math.max(longest[(i + 1) * width + j], longest[i * width + j + 1]);
    }
  }
  for (let i = 0, j = 0; i < rows && j < columns; ) {
    if (before[start + i] === after[start + j]) pairs.set(start + j++, start + i++);
    else if (longest[(i + 1) * width + j] >= longest[i * width + j + 1]) i++;
    else j++;
  }
  return pairs;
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

/* Diagrams */

interface Mermaid {
  initialize(options: object): void;
  render(id: string, text: string): Promise<{ svg: string }>;
}

const diagrams = new Map<Element, string>();
const darkTheme = matchMedia('(prefers-color-scheme: dark)');
let mermaidLoading: Promise<Mermaid> | undefined;
let drawn = 0;

function loadMermaid() {
  mermaidLoading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/_navmd/mermaid.js';
    script.onload = () => resolve((window as unknown as { mermaid: Mermaid }).mermaid);
    script.onerror = () => reject(new Error('Could not load Mermaid'));
    document.head.append(script);
  });
  return mermaidLoading;
}

async function draw(diagram: Element) {
  const text = diagrams.get(diagram)!;
  const result = document.createElement('div');
  try {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      theme: darkTheme.matches ? 'dark' : 'default',
    });
    const { svg } = await mermaid.render(`navmd-diagram-${++drawn}`, text);
    result.innerHTML = svg;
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
    for (let around = diagram.parentElement!; around !== content; around = around.parentElement!) touched.add(around);
    diagram.replaceChildren(...result.childNodes);
  });
}

darkTheme.addEventListener('change', () => {
  for (const diagram of diagrams.keys()) {
    if (diagram.isConnected) draw(diagram);
    else diagrams.delete(diagram);
  }
});

prepare([...content.children]);

/* Live updates */

const ANY = Symbol('any image');

type ChangedImages = string[] | typeof ANY;

function reloadImages(changed: ChangedImages) {
  for (const img of content.querySelectorAll<HTMLImageElement>('img[src]')) {
    const url = new URL(img.src);
    if (url.origin !== location.origin) continue;
    if (changed !== ANY && !changed.includes(decodeURIComponent(url.pathname))) continue;
    url.searchParams.set('v', String(Date.now()));
    img.src = url.href;
  }
}

function showNotice(text: string) {
  notice.textContent = text;
  notice.hidden = text === '';
}

async function refresh(changed: ChangedImages) {
  const response = await fetch(location.pathname, { headers: { accept: 'text/html' } });
  if (response.redirected) {
    // A folder gained a README.
    location.replace(response.url);
    return;
  }
  const next = new DOMParser().parseFromString(await response.text(), 'text/html');
  const { root, status } = next.documentElement.dataset;
  if (root !== html.dataset.root) {
    showNotice('navmd is now serving another folder at this address. Reload to see it.');
    return;
  }

  const newExplorer = part('explorer', next).innerHTML;
  if (newExplorer !== shownExplorer) {
    shownExplorer = newExplorer;
    explorer.innerHTML = newExplorer;
    arrangeExplorer();
  }

  if (status !== '200' && html.dataset.status === '200') {
    showNotice('This file no longer exists. You are reading its last version.');
    return;
  }
  showNotice('');
  html.dataset.status = status;
  document.title = next.title;
  keepPlace((touched) => {
    replaceContent(part('content', next), touched);
    reloadImages(changed);
  });
  const newOutline = part('outline', next).innerHTML;
  if (newOutline !== shownOutline) {
    shownOutline = newOutline;
    outline.innerHTML = newOutline;
  }
  markCurrentHeading();
}

// One refresh at a time, so an older answer never overwrites a newer one.
let refreshing = Promise.resolve();
function refreshSoon(changed: ChangedImages) {
  // A failure means navmd stopped. The stream reconnects if it comes back.
  refreshing = refreshing.then(() => refresh(changed)).catch(() => {});
}

let stream: EventSource | undefined;
let missedImages = false;

// Browsers allow only six connections per address, so tabs in the background let go of theirs.
function followChanges() {
  if (document.visibilityState !== 'visible') {
    stopFollowing();
    return;
  }
  if (stream) return;
  stream = new EventSource('/_navmd/changes');
  stream.onopen = () => {
    // Files may have changed since the page was sent, or while nobody was listening.
    refreshSoon(missedImages ? ANY : []);
    missedImages = false;
  };
  stream.onerror = () => (missedImages = true);
  stream.onmessage = ({ data }) => refreshSoon((JSON.parse(data) as string[]).map(decodeURIComponent));
}

function stopFollowing() {
  stream?.close();
  stream = undefined;
  missedImages = true;
}

document.addEventListener('visibilitychange', followChanges);
addEventListener('pagehide', stopFollowing);
addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  // Back from the browser's cache, with folders opened on other pages meanwhile.
  openFolders = new Set(rememberedExplorer().open);
  arrangeExplorer();
  followChanges();
});
// Not left to pageshow, which waits for every image to load.
followChanges();
