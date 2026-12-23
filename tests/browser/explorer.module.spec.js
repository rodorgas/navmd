import { expect, test } from './modules.js';

const file = (name) => `<li><a href="/${name}">${name}</a></li>`;
const folder = (path, ...inside) =>
  `<li><details data-folder="${path}"><summary>${path.split('/').pop()}</summary><ul>${inside.join('')}</ul></details></li>`;
const tree = (...entries) => `<ul>${entries.join('')}</ul>`;

const sent = tree(
  folder('docs', folder('docs/deep', file('Plan.md')), file('guide.md')),
  folder('other', file('x.md')),
  file('README.md'),
);

async function open(page, load) {
  await load('explorer', `<aside><input type="search"><nav>${sent}</nav></aside>`);
  await page.evaluate(() => {
    const panel = document.querySelector('aside');
    const element = document.querySelector('nav');
    const filter = document.querySelector('input');
    window.shown = window.explorer.createExplorer({ element, panel, filter, root: '/a root' });
    window.show = (html) => {
      const next = document.implementation.createHTMLDocument().createElement('nav');
      next.innerHTML = html;
      window.shown.show(next);
    };
  });
  const names = page.getByRole('link').filter({ visible: true });
  return {
    names,
    filter: page.getByRole('searchbox'),
    folder: (name) => page.getByText(name, { exact: true }),
    show: (html) => page.evaluate((html) => window.show(html), html),
  };
}

test('filtering shows matches in any folder, whatever their case', async ({ page, load }) => {
  const ui = await open(page, load);
  await expect(ui.names).toHaveText(['README.md']);
  await ui.filter.fill(' PLAN ');
  await expect(ui.names).toHaveText(['Plan.md']);
  await expect(ui.folder('deep')).toBeVisible();
  await expect(ui.folder('other')).toBeHidden();
});

test('clearing the filter leaves folders as they were', async ({ page, load }) => {
  const ui = await open(page, load);
  await ui.folder('other').click();
  await ui.filter.fill('md');
  await expect(ui.names).toHaveCount(4);
  // Clicking a folder while filtering is not a choice to remember.
  await ui.folder('docs').click();
  await ui.filter.press('Escape');
  await expect(ui.filter).toHaveValue('');
  await expect(ui.names).toHaveText(['x.md', 'README.md']);
});

test('a new tree keeps the open folders and the filter', async ({ page, load }) => {
  const ui = await open(page, load);
  await ui.folder('docs').click();
  await ui.filter.fill('new');
  await ui.show(tree(folder('docs', file('guide.md'), file('new.md')), folder('other', file('new too.md'), file('x.md'))));
  await expect(ui.names).toHaveText(['new.md', 'new too.md']);
  await ui.filter.fill('');
  await expect(ui.names).toHaveText(['guide.md', 'new.md']);
});

test('the same tree sent again leaves everything alone', async ({ page, load }) => {
  const ui = await open(page, load);
  await ui.folder('docs').click();
  await page.evaluate(() => (window.first = document.querySelector('nav').firstChild));
  await ui.show(sent);
  expect(await page.evaluate(() => window.first === document.querySelector('nav').firstChild)).toBe(true);
  await expect(ui.names).toHaveText(['guide.md', 'README.md']);
});

test('a page back from the cache takes on folders opened elsewhere', async ({ page, load }) => {
  const ui = await open(page, load);
  await ui.folder('other').click();
  // Another page of the same Root, in this tab.
  await page.evaluate(() => {
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    const element = document.createElement('nav');
    element.innerHTML = document.querySelector('nav').innerHTML;
    const [panel, filter] = [document.createElement('aside'), document.createElement('input')];
    panel.append(filter, element);
    document.body.append(panel);
    window.explorer.createExplorer({ element, panel, filter, root: '/a root' });
    element.querySelector('summary').click();
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    panel.remove();
  });
  await expect(ui.names).toHaveText(['x.md', 'README.md']);
  await page.evaluate(() => window.shown.restore());
  await expect(ui.names).toHaveText(['guide.md', 'x.md', 'README.md']);
});
