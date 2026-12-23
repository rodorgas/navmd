import { type ChangedImages, createContent } from './content';
import { createExplorer } from './explorer';
import { createOutline } from './outline';
import { controlSidebars, type Sidebar } from './sidebars';

// data-navmd marks navmd's own elements. The sanitizer strips data attributes
// from Documents, so their HTML cannot pose as part of the interface.
const part = <T extends HTMLElement = HTMLElement>(name: string, within: ParentNode = document) =>
  within.querySelector(`[data-navmd="${name}"]`) as T;

const html = document.documentElement;
const bar = part('bar');
const notice = part('notice');
const content = createContent(part('content'), () => bar.offsetHeight);
const outline = createOutline(part('outline'), () => bar.offsetHeight);
const explorer = createExplorer({
  element: part('explorer'),
  panel: part('explorer-panel'),
  filter: part<HTMLInputElement>('filter'),
  root: html.dataset.root!,
});

const sidebar = (name: Sidebar) => ({
  panel: part(`${name}-panel`),
  toggle: document.querySelector<HTMLElement>(`[data-toggle="${name}"]`)!,
  handle: document.querySelector<HTMLElement>(`[data-resize="${name}"]`)!,
});
controlSidebars({ explorer: sidebar('explorer'), outline: sidebar('outline') });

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

  explorer.show(part('explorer', next));
  if (status !== '200' && html.dataset.status === '200') {
    showNotice('This file no longer exists. You are reading its last version.');
    return;
  }
  showNotice('');
  html.dataset.status = status;
  document.title = next.title;
  content.show(part('content', next), changed);
  outline.show(part('outline', next));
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
  explorer.restore();
  followChanges();
});
// Not left to pageshow, which waits for every image to load.
followChanges();
