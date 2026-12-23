import { expect, test } from './modules.js';

const outlineOf = (...ids) => `<ul>${ids.map((id) => `<li><a href="#${id}">${id}</a></li>`).join('')}</ul>`;
const section = (id, height = 1000) => `<h2 id="${id}" style="margin:0">${id}</h2><div style="height:${height}px"></div>`;

async function open(page, load, ...ids) {
  const outline = outlineOf(...ids);
  await load('outline', `<nav style="position:fixed">${outline}</nav><main>${ids.map((id) => section(id)).join('')}</main>`);
  await page.evaluate(() => {
    const shown = window.outline.createOutline(document.querySelector('nav'), () => 0);
    window.show = (html) => {
      const next = document.implementation.createHTMLDocument().createElement('nav');
      next.innerHTML = html;
      shown.show(next);
    };
  });
  return {
    marked: page.locator('nav [aria-current]'),
    links: page.locator('nav a'),
    /** Changes the content, then sends an Outline, as an update does. */
    update: (main, outline) =>
      page.evaluate(
        ([main, outline]) => {
          document.querySelector('main').innerHTML = main;
          window.show(outline);
        },
        [main, outline],
      ),
  };
}

test('the mark follows scrolling', async ({ page, load }) => {
  const ui = await open(page, load, 'one', 'café', 'three');
  await expect(ui.marked).toHaveText('one');
  await page.evaluate(() => scrollTo(0, 1100));
  await expect(ui.marked).toHaveText('café');
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(ui.marked).toHaveText('three');
});

test('a new outline replaces the last one and is marked', async ({ page, load }) => {
  const ui = await open(page, load, 'one', 'two', 'three');
  await page.evaluate(() => scrollTo(0, 1100));
  await expect(ui.marked).toHaveText('two');
  await ui.update(['one', 'new', 'three'].map((id) => section(id)).join(''), outlineOf('one', 'new', 'three'));
  await expect(ui.links).toHaveText(['one', 'new', 'three']);
  await expect(ui.marked).toHaveText('new');
});

test('the mark moves when only the content changed', async ({ page, load }) => {
  const ui = await open(page, load, 'one', 'two', 'three');
  await page.evaluate(() => scrollTo(0, 1100));
  await expect(ui.marked).toHaveText('two');
  await page.evaluate(() => (window.first = document.querySelector('nav').firstChild));
  await ui.update(section('one', 3000) + section('two') + section('three'), outlineOf('one', 'two', 'three'));
  await expect(ui.marked).toHaveText('one');
  expect(await page.evaluate(() => window.first === document.querySelector('nav').firstChild)).toBe(true);
});
