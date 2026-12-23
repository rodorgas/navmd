import { type ChangedImages, createContent } from './content';

// data-navmd marks navmd's own elements. The sanitizer strips data attributes
// from Documents, so their HTML cannot pose as part of the interface.
const part = <T extends HTMLElement = HTMLElement>(name: string, within: ParentNode = document) =>
  within.querySelector(`[data-navmd="${name}"]`) as T;

const html = document.documentElement;
const bar = part('bar');
const explorer = part('explorer');
const explorerPanel = part('explorer-panel');
const outline = part('outline');
const filter = part<HTMLInputElement>('filter');
const notice = part('notice');
const content = createContent(part('content'), () => bar.offsetHeight);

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

/* Live updates */

function showNotice(text: string) {
  notice.textContent = text;
  notice.hidden = text === '';
}

let broken = false;

async function refresh(changed: ChangedImages) {
  if (broken) return;
  let response: Response;
  let text: string;
  try {
    response = await fetch(location.pathname, { headers: { accept: 'text/html' } });
    text = await response.text();
  } catch {
    // navmd stopped. The stream reconnects if it comes back.
    return;
  }
  try {
    apply(response, text, changed);
  } catch (error) {
    // Later updates rely on the page matching the last version sent.
    broken = true;
    console.error(error);
    showNotice('This page could not be updated. Reload to see the latest version.');
  }
}

function apply(response: Response, text: string, changed: ChangedImages) {
  if (response.redirected) {
    // A folder gained a README.
    location.replace(response.url);
    return;
  }
  const next = new DOMParser().parseFromString(text, 'text/html');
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
  content.show(part('content', next), changed);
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
  refreshing = refreshing.then(() => refresh(changed));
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
    refreshSoon(missedImages ? 'all' : []);
    missedImages = false;
  };
  stream.onerror = () => (missedImages = true);
  stream.onmessage = ({ data }) => refreshSoon(JSON.parse(data));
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
