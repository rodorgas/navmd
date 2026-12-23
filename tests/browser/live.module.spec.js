import { expect, test } from './modules.js';

/**
 * Follows changes on a page without navmd. `log` holds what the page asked for
 * and showed; `stream()` is its connection and `answer()` settles its oldest request.
 */
async function open(page, load) {
  await load('live', '<p role="status" hidden></p>');
  await page.evaluate(() => {
    window.log = [];
    window.streams = [];
    window.EventSource = class extends EventTarget {
      constructor() {
        super();
        window.streams.push(this);
      }
      close() {
        this.closed = true;
      }
    };
    window.requests = [];
    window.fetch = () => {
      window.log.push('fetch');
      return new Promise((resolve, reject) => window.requests.push({ resolve, reject }));
    };
    window.tell = (type, data) => {
      const event = data === undefined ? new Event(type) : new MessageEvent(type, { data: JSON.stringify(data) });
      window.streams.at(-1).dispatchEvent(event);
    };
    window.answer = (text, { root = '/root', status = 200 } = {}) =>
      window.requests.shift().resolve(
        new Response(`<html data-root="${root}" data-status="${status}"><title>${text}</title>
          <nav data-navmd="explorer">tree ${text}</nav><main data-navmd="content">${text}</main>
          <nav data-navmd="outline">outline ${text}</nav></html>`),
      );
    const recorder = (name) => ({ show: (next, ...rest) => window.log.push([name, next.textContent, ...rest]) });
    window.live.followChanges({
      root: '/root',
      exists: true,
      notice: document.querySelector('[role=status]'),
      content: recorder('content'),
      explorer: recorder('explorer'),
      outline: recorder('outline'),
    });
  });
  const run = (name) => (...args) => page.evaluate(([name, args]) => window[name](...args), [name, args]);
  return {
    tell: run('tell'),
    answer: run('answer'),
    drop: () => page.evaluate(() => window.requests.shift().reject(new TypeError('gone'))),
    /** What happened since last asked. */
    log: () => page.evaluate(() => new Promise((resolve) => setTimeout(() => resolve(window.log.splice(0)), 20))),
    streams: () => page.evaluate(() => window.streams.map(({ closed = false }) => (closed ? 'closed' : 'open'))),
    look: (state) =>
      page.evaluate((state) => {
        Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }, state),
    notice: page.getByRole('status'),
  };
}

const shown = (text, changed) => [
  ['explorer', `tree ${text}`],
  ['content', text, changed],
  ['outline', `outline ${text}`],
];

test('connecting catches up, and each change then brings a new version', async ({ page, load }) => {
  const live = await open(page, load);
  expect(await live.log()).toEqual([]);
  await live.tell('open');
  await live.answer('one');
  expect(await live.log()).toEqual(['fetch', ...shown('one', [])]);
  await expect(page).toHaveTitle('one');
  await live.tell('message', ['/a%20b.svg']);
  await live.answer('two');
  expect(await live.log()).toEqual(['fetch', ...shown('two', ['/a%20b.svg'])]);
});

test('after reconnecting any image may have changed, but only once', async ({ page, load }) => {
  const live = await open(page, load);
  await live.tell('open');
  await live.answer('one');
  await live.log();
  await live.tell('error');
  await live.tell('open');
  await live.answer('two');
  expect(await live.log()).toEqual(['fetch', ...shown('two', 'all')]);
  await live.tell('message', []);
  await live.answer('three');
  expect(await live.log()).toEqual(['fetch', ...shown('three', [])]);
});

test('after falling behind any image may have changed', async ({ page, load }) => {
  const live = await open(page, load);
  await live.tell('missed-changes', 3);
  await live.answer('one');
  expect(await live.log()).toEqual(['fetch', ...shown('one', 'all')]);
});

test('a tab in the background lets go of the stream, and catches up on return', async ({ page, load }) => {
  const live = await open(page, load);
  await live.tell('open');
  await live.answer('one');
  await live.log();
  await live.look('hidden');
  expect(await live.streams()).toEqual(['closed']);
  await live.look('visible');
  await live.look('visible');
  expect(await live.streams()).toEqual(['closed', 'open']);
  await live.tell('open');
  await live.answer('two');
  expect(await live.log()).toEqual(['fetch', ...shown('two', 'all')]);
});

test('a page kept in the cache lets go of the stream, and takes it up when shown', async ({ page, load }) => {
  const live = await open(page, load);
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  expect(await live.streams()).toEqual(['closed']);
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  expect(await live.streams()).toEqual(['closed', 'open']);
});

test('one version is fetched and shown before the next is asked for', async ({ page, load }) => {
  const live = await open(page, load);
  await live.tell('message', ['/1.svg']);
  await live.tell('message', ['/2.svg']);
  expect(await live.log()).toEqual(['fetch']);
  await live.answer('one');
  expect(await live.log()).toEqual([...shown('one', ['/1.svg']), 'fetch']);
  await live.answer('two');
  expect(await live.log()).toEqual(shown('two', ['/2.svg']));
});

test('images whose change could not be fetched are reloaded with the next version', async ({ page, load }) => {
  const live = await open(page, load);
  await live.tell('message', ['/a.svg']);
  await live.drop();
  expect(await live.log()).toEqual(['fetch']);
  await expect(live.notice).toBeHidden();
  await live.tell('message', ['/b.svg']);
  await live.answer('back');
  expect(await live.log()).toEqual(['fetch', ...shown('back', ['/a.svg', '/b.svg'])]);
});

for (const [why, answer] of [
  ['the file was gone', { status: 404 }],
  ['another root was served', { root: '/other' }],
]) {
  test(`images that changed while ${why} are reloaded once it is back`, async ({ page, load }) => {
    const live = await open(page, load);
    await live.tell('message', ['/a.svg']);
    await live.answer('away', answer);
    await live.tell('message', ['/b.svg']);
    await live.answer('back');
    expect((await live.log()).slice(-3)).toEqual(shown('back', ['/a.svg', '/b.svg']));
    await live.tell('missed-changes', 3);
    await live.answer('away', answer);
    await live.tell('message', ['/c.svg']);
    await live.answer('back');
    expect((await live.log()).slice(-3)).toEqual(shown('back', 'all'));
    await live.tell('message', []);
    await live.answer('later');
    expect((await live.log()).slice(-3)).toEqual(shown('later', []));
  });
}

test('a deleted file and another root are told apart, and neither replaces the content', async ({ page, load }) => {
  const live = await open(page, load);
  await live.tell('message', []);
  await live.answer('gone', { status: 404 });
  expect(await live.log()).toEqual(['fetch', ['explorer', 'tree gone']]);
  await expect(live.notice).toHaveText('This file no longer exists. You are reading its last version.');
  await live.tell('message', []);
  await live.answer('other', { root: '/other' });
  expect(await live.log()).toEqual(['fetch']);
  await expect(live.notice).toHaveText('navmd is now serving another folder at this address. Reload to see it.');
  await live.tell('message', []);
  await live.answer('back');
  expect(await live.log()).toEqual(['fetch', ...shown('back', [])]);
  await expect(live.notice).toBeHidden();
});
