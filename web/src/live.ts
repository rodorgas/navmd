// Hearing about changes, and passing on what they bring.

import type { ChangedImages, Content } from './content';
import type { Explorer } from './explorer';
import type { Outline } from './outline';
import { readPage, rootOf } from './page';

/**
 * Keeps an open page up to date for as long as it is looked at. `exists` tells
 * whether the page was sent for a file or folder that exists.
 */
export function followChanges({ root, exists, notice, content, explorer, outline }: {
  root: string;
  exists: boolean;
  notice: HTMLElement;
  content: Content;
  explorer: Pick<Explorer, 'show'>;
  outline: Outline;
}) {
  function showNotice(text: string) {
    notice.textContent = text;
    notice.hidden = text === '';
  }

  // Images that changed since the content was last shown. A file that is gone for
  // a moment, or a failed request, must not make the page forget them.
  let unshown: ChangedImages = [];

  function apply(text: string) {
    const sent = new DOMParser().parseFromString(text, 'text/html');
    if (rootOf(sent) !== root) {
      showNotice('navmd is now serving another folder at this address. Reload to see it.');
      return;
    }
    const next = readPage(sent);
    explorer.show(next.explorer);
    if (exists && !next.exists) {
      showNotice('This file no longer exists. You are reading its last version.');
      return;
    }
    showNotice('');
    exists = next.exists;
    document.title = next.title;
    content.show(next.content, unshown);
    unshown = [];
    outline.show(next.outline);
  }

  let stream: EventSource | undefined;
  // Whether changes may have gone unheard, so that any Image may be out of date.
  let missed = false;
  let broken = false;

  async function refresh(changed: ChangedImages) {
    if (broken) return;
    unshown = unshown === 'all' || changed === 'all' ? 'all' : [...unshown, ...changed];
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
      // If redirected, a folder gained a README.
      if (response.redirected) location.replace(response.url);
      else apply(text);
    } catch (error) {
      // Later updates rely on the page matching the last version sent.
      broken = true;
      console.error(error);
      showNotice('This page could not be updated. Reload to see the latest version.');
    }
  }

  // One refresh at a time, so an older answer never overwrites a newer one.
  let refreshing = Promise.resolve();
  function refreshSoon(changed: ChangedImages) {
    refreshing = refreshing.then(() => refresh(changed));
  }

  function letGo() {
    stream?.close();
    stream = undefined;
    missed = true;
  }

  // Browsers allow only six connections per address, so tabs in the background let go of theirs.
  function listenIfVisible() {
    if (document.visibilityState !== 'visible') {
      letGo();
      return;
    }
    if (stream) return;
    stream = new EventSource('/_navmd/changes');
    stream.addEventListener('open', () => {
      // Files may have changed since the page was sent, or while nobody was listening.
      refreshSoon(missed ? 'all' : []);
      missed = false;
    });
    stream.addEventListener('error', () => (missed = true));
    stream.addEventListener('message', ({ data }) => refreshSoon(JSON.parse(data)));
    stream.addEventListener('missed-changes', () => refreshSoon('all'));
  }

  document.addEventListener('visibilitychange', listenIfVisible);
  addEventListener('pagehide', letGo);
  addEventListener('pageshow', ({ persisted }) => {
    if (persisted) listenIfVisible();
  });
  // Not left to pageshow, which waits for every image to load.
  listenIfVisible();
}
