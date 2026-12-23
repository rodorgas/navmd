import { expect, test } from './modules.js';

/** Loads Content over a <main> holding this HTML, and adds `show(html, changed)` to the page. */
async function open(page, load, html) {
  await load('content', `<main>${html}</main>`);
  await page.evaluate(() => {
    window.main = document.querySelector('main');
    window.parse = (html) => {
      const next = document.implementation.createHTMLDocument().createElement('main');
      next.innerHTML = html;
      return next;
    };
    const shown = window.content.createContent(window.main, () => 0);
    window.show = (html, changed = []) => shown.show(window.parse(html), changed);
  });
}

const show = (page, html, changed) => page.evaluate(([html, changed]) => window.show(html, changed), [html, changed]);

test('many random versions each look as if shown fresh', async ({ page, load }) => {
  await open(page, load, '<p>start</p>');
  const mismatch = await page.evaluate(() => {
    // A fixed seed, so that a failure can be repeated.
    let seed = 11;
    const random = (below) => (seed = (seed * 48271) % 2147483647) % below;
    const pick = (list) => list[random(list.length)];
    const some = (make, most) => Array.from({ length: random(most + 1) }, make).join(pick(['', '\n']));
    const words = () => pick(['one', 'two', 'three <b>bold</b>', '<a href="https://example.com/">out</a>', '<a href="/in.md">in</a>', '']);
    const block = (depth = 0) => {
      const inner = () => (depth < 3 ? block(depth + 1) : words());
      return pick([
        () => `<p>${words()}</p>`,
        () => `<h2 id="${random(3)}">${words()}</h2>`,
        () => `<ul>${some(() => `<li>${words()}${inner()}</li>`, 4)}</ul>`,
        () => `<ol start="${random(2)}">${some(() => `<li>${words()}</li>`, 4)}</ol>`,
        () => `<table><tbody>${some(() => `<tr><td>${words()}</td></tr>`, 4)}</tbody></table>`,
        () => `<blockquote>${some(inner, 3)}</blockquote>`,
        () => `<details${pick(['', ' open'])}><summary>${words()}</summary>${some(inner, 2)}</details>`,
        () => `<div class="${pick(['a', 'b'])}">${some(inner, 3)}</div>`,
        () => `<pre><code>${words()}</code></pre>`,
        () => `<!-- ${random(3)} -->`,
        () => `loose ${words()}`,
      ])();
    };
    for (let round = 1; round <= 1000; round++) {
      const html = some(() => block(), 8);
      window.show(html);
      const fresh = document.createElement('main');
      fresh.innerHTML = html;
      window.content.createContent(fresh, () => 0);
      if (window.main.innerHTML !== fresh.innerHTML) return { round, got: window.main.innerHTML, wanted: fresh.innerHTML };
    }
  });
  expect(mismatch).toBeUndefined();
});

test('a document too large to match up in full still updates correctly', async ({ page, load }) => {
  const count = 3300;
  const text = (mark) =>
    `<h1>Same</h1>${Array.from({ length: count }, (_, i) => `<p>${i % 10 ? mark : 'kept'} ${i}</p>`).join('')}<p>Same end</p>`;
  await open(page, load, text('old'));
  // Enough differs for the matcher to give up on the middle.
  expect(count ** 2).toBeGreaterThan(10_000_000);
  await page.evaluate(() => (window.last = window.main.lastElementChild));
  await show(page, text('new'));
  expect(await page.evaluate(() => window.main.innerHTML)).toBe(text('new'));
  expect(await page.evaluate(() => window.last === window.main.lastElementChild)).toBe(true);
  await show(page, '<p>short</p>');
  expect(await page.evaluate(() => window.main.innerHTML)).toBe('<p>short</p>');
});

for (const { src, changed, reloads } of [
  { src: '100%.svg', changed: '/100%25.svg', reloads: true },
  { src: 'a%20b%.svg', changed: '/a%20b%25.svg', reloads: true },
  { src: '%C3%A9%zz%2.svg', changed: '/%C3%A9%25zz%252.svg', reloads: true },
  { src: 'é.svg', changed: '/%C3%A9.svg', reloads: true },
  { src: '%FF.svg', changed: '/%EF%BF%BD.svg', reloads: true },
  { src: '100%.svg', changed: '/100.svg', reloads: false },
  { src: 'https://example.com/a.svg', changed: '/a.svg', reloads: false },
]) {
  test(`${changed} changing ${reloads ? 'reloads' : 'leaves alone'} the image ${src}`, async ({ page, load }) => {
    await page.route('https://example.com/**', (route) => route.abort());
    const html = `<p><img src="${src}"></p>`;
    await open(page, load, html);
    const url = () => page.evaluate(() => document.querySelector('img').src);
    const before = await url();
    await show(page, html, [changed]);
    if (reloads) expect(await url()).toMatch(/\?v=\d+$/);
    else expect(await url()).toBe(before);
  });
}

test('when any image may have changed, all of this address are reloaded', async ({ page, load }) => {
  await page.route('https://example.com/**', (route) => route.abort());
  const html = '<img src="a.svg"><img src="b%.svg"><img src="https://example.com/c.svg">';
  await open(page, load, html);
  await show(page, html, 'all');
  const urls = await page.evaluate(() => [...document.images].map((img) => img.src.replace(/\d+$/, '')));
  expect(urls).toEqual(['http://navmd.test/a.svg?v=', 'http://navmd.test/b%.svg?v=', 'https://example.com/c.svg']);
});

test('images without a usable URL do no harm', async ({ page, load }) => {
  await open(page, load, '<img src=""><img src="http://["><p>before</p>');
  await show(page, '<img src=""><img src="http://["><p>after</p>', 'all');
  await expect(page.locator('main')).toHaveText('after');
});

const anchoring = (page) => page.evaluate(() => document.documentElement.style.overflowAnchor);

test('scroll anchoring comes back even if showing a version throws', async ({ page, load }) => {
  await open(page, load, '<p>before</p>');
  const during = await page.evaluate(() => {
    let during;
    window.main.insertBefore = () => {
      during = document.documentElement.style.overflowAnchor;
      throw new Error('cannot insert');
    };
    try {
      window.show('<p>after</p>');
    } catch (error) {
      return [error.message, during];
    }
  });
  expect(during).toEqual(['cannot insert', 'none']);
  await expect.poll(() => anchoring(page)).toBe('');
});

test('a diagram drawn above does not move what is being read', async ({ page, load }) => {
  const rest = `${'<p>words</p>'.repeat(200)}<h2>Here</h2>${'<p>more</p>'.repeat(50)}`;
  const diagram = '<pre><code class="language-mermaid">graph TD; A--&gt;B; B--&gt;C; C--&gt;D;</code></pre>';
  await open(page, load, `<p>start</p>${rest}`);
  const top = () => page.evaluate(() => document.querySelector('h2').getBoundingClientRect().top);
  await page.evaluate(() => document.querySelector('h2').scrollIntoView({ block: 'center' }));
  const before = await top();
  await show(page, `${diagram}${rest}`);
  await expect(page.locator('main svg')).toHaveCount(1);
  expect(Math.abs((await top()) - before)).toBeLessThan(3);
});
