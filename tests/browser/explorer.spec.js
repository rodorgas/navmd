import { expect, openLive, test } from './fixtures.js';

const files = {
  'README.md': '# Home',
  'docs/guide.md': '# Guide',
  'docs/deep/Plan.md': '# Plan',
  'other/x.md': '# X',
};

test('folders open to reveal documents, which open when clicked', async ({ page, serve, ui }) => {
  const site = await serve(files);
  await page.goto(site.url);
  const guide = ui.explorer.getByRole('link', { name: 'guide.md' });
  await expect(guide).toBeHidden();
  await ui.explorer.getByText('docs', { exact: true }).click();
  await guide.click();
  await expect(ui.content.getByRole('heading', { name: 'Guide' })).toBeVisible();
  await expect(guide).toHaveAttribute('aria-current', 'page');
});

test('folders left open stay open on the next page, and closed ones stay closed', async ({ page, serve, ui }) => {
  const site = await serve(files);
  await page.goto(site.url);
  await ui.explorer.getByText('docs', { exact: true }).click();
  await ui.explorer.getByText('other', { exact: true }).click();
  await ui.explorer.getByText('other', { exact: true }).click();
  await ui.explorer.getByRole('link', { name: 'README.md' }).click();
  await expect(ui.explorer.getByRole('link', { name: 'guide.md' })).toBeVisible();
  await expect(ui.explorer.getByRole('link', { name: 'x.md' })).toBeHidden();
});

test('a long explorer keeps its scroll position on the next page', async ({ page, serve, ui }) => {
  const many = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`f${String(i).padStart(3, '0')}.md`, `# F${i}`]));
  const site = await serve(many);
  await page.goto(site.url);
  const link = ui.explorer.getByRole('link', { name: 'f120.md' });
  await link.scrollIntoViewIfNeeded();
  const before = (await link.boundingBox()).y;
  await link.click();
  await expect(ui.content).toContainText('F120');
  await expect.poll(async () => Math.abs((await link.boundingBox()).y - before)).toBeLessThan(3);
});

test('the open file is brought into view in a long explorer', async ({ page, serve, ui }) => {
  const many = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`f${String(i).padStart(3, '0')}.md`, `# F${i}`]));
  const site = await serve(many);
  await page.goto(`${site.url}/f140.md`);
  await expect(ui.explorer.getByRole('link', { name: 'f140.md' })).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('the filter finds files by name in closed folders', async ({ page, serve, ui }) => {
  const site = await serve(files);
  await page.goto(site.url);
  await ui.filter.fill('PLAN');
  await expect(ui.explorer.getByRole('link').filter({ visible: true })).toHaveText(['Plan.md']);
  await expect(ui.explorer.getByRole('link', { name: 'Plan.md' })).toBeVisible();
  await expect(ui.explorer.getByText('other', { exact: true })).toBeHidden();
});

test('clearing the filter puts the explorer back as it was', async ({ page, serve, ui }) => {
  const site = await serve(files);
  await page.goto(site.url);
  await ui.explorer.getByText('other', { exact: true }).click();
  await ui.filter.fill('plan');
  await expect(ui.explorer.getByRole('link', { name: 'x.md' })).toBeHidden();
  await ui.filter.press('Escape');
  await expect(ui.filter).toHaveValue('');
  await expect(ui.explorer.getByRole('link', { name: 'x.md' })).toBeVisible();
  await expect(ui.explorer.getByRole('link', { name: 'README.md' })).toBeVisible();
  await expect(ui.explorer.getByRole('link', { name: 'Plan.md' })).toBeHidden();
});

test('the explorer follows files as they come and go, keeping folders and filter', async ({ page, serve, ui }) => {
  const site = await serve(files);
  await openLive(page, site.url);
  await ui.explorer.getByText('docs', { exact: true }).click();
  site.write('docs/new.md', '# New');
  await expect(ui.explorer.getByRole('link', { name: 'new.md' })).toBeVisible();
  site.remove('docs/guide.md');
  await expect(ui.explorer.getByRole('link', { name: 'guide.md' })).toHaveCount(0);
  await expect(ui.explorer.getByRole('link', { name: 'new.md' })).toBeVisible();

  await ui.filter.fill('plan');
  site.write('docs/planet.md', '');
  site.write('docs/zzz.md', '');
  await expect(ui.explorer.getByRole('link', { name: 'planet.md' })).toBeVisible();
  await expect(ui.explorer.getByRole('link', { name: 'new.md' })).toBeHidden();
});
