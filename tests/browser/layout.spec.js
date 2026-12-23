import { expect, sections, test } from './fixtures.js';

test('the explorer is on the left, the document in the middle, the outline on the right', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': `# Hi\n\n${sections(3)}` });
  await page.goto(site.url);
  const [left, middle, right] = await Promise.all(
    [ui.explorer, ui.content, ui.outline].map((part) => part.boundingBox()),
  );
  expect(left.x + left.width).toBeLessThanOrEqual(middle.x);
  expect(middle.x + middle.width).toBeLessThanOrEqual(right.x);
  expect(middle.width).toBeLessThan(1000);
});

test('the sidebars stay in view while the document scrolls', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': sections(30) });
  await page.goto(site.url);
  await page.evaluate(() => window.scrollTo(0, 3000));
  await expect(ui.explorer.getByRole('link', { name: 'README.md' })).toBeInViewport();
  await expect(ui.outline).toBeInViewport();
});

test('each sidebar can be collapsed, and stays so on the next page', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Hi\n\n[next](b.md)', 'b.md': '# B' });
  await page.goto(site.url);
  await ui.toggleOutline.click();
  await expect(ui.outline).toBeHidden();
  await expect(ui.explorer).toBeVisible();
  await ui.toggleExplorer.click();
  await expect(ui.explorer).toBeHidden();

  await ui.content.getByRole('link', { name: 'next' }).click();
  await expect(ui.content).toContainText('B');
  await expect(ui.explorer).toBeHidden();
  await expect(ui.outline).toBeHidden();
  await ui.toggleExplorer.click();
  await expect(ui.explorer).toBeVisible();
});

test('a narrow window hides the outline first, then the explorer', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Hi' });
  await page.setViewportSize({ width: 950, height: 700 });
  await page.goto(site.url);
  await expect(ui.outline).toBeHidden();
  await expect(ui.explorer).toBeVisible();
  await page.setViewportSize({ width: 500, height: 700 });
  await expect(ui.explorer).toBeHidden();
  await ui.toggleExplorer.click();
  await expect(ui.explorer).toBeVisible();
});

test('the document takes the space the sidebars leave', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': sections(3) });
  await page.goto(site.url);
  const width = async () => (await ui.content.boundingBox()).width;
  await ui.toggleExplorer.click();
  await ui.toggleOutline.click();
  expect(await width()).toBeGreaterThan(700);
  await page.setViewportSize({ width: 480, height: 700 });
  expect(await width()).toBe(480);
  await expect(ui.content.getByText('Paragraph 1.')).toBeInViewport();
});

test('in a narrow window, choosing a file uncovers it', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Hi', 'b.md': '# B' });
  await page.setViewportSize({ width: 480, height: 700 });
  await page.goto(site.url);
  await ui.toggleExplorer.click();
  await ui.explorer.getByRole('link', { name: 'b.md' }).click();
  await expect(ui.content.getByRole('heading', { name: 'B' })).toBeVisible();
  await expect(ui.explorer).toBeHidden();
});

test('reopening a sidebar in a wide window does not pin it open in a narrow one', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Hi' });
  await page.goto(site.url);
  await ui.toggleOutline.click();
  await ui.toggleOutline.click();
  await expect(ui.outline).toBeVisible();
  await page.setViewportSize({ width: 950, height: 700 });
  await expect(ui.outline).toBeHidden();
});

test('wide content scrolls by itself instead of stretching the page', async ({ page, serve }) => {
  const cells = (text) => `|${Array(40).fill(text).join('|')}|`;
  const site = await serve({
    'README.md': `${cells('heading')}\n${cells('---')}\n${cells('value')}\n\n\`\`\`\n${'x'.repeat(900)}\n\`\`\`\n\n${'y'.repeat(900)}\n`,
  });
  await page.goto(site.url);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('the page follows the system theme', async ({ page, serve }) => {
  const site = await serve({ 'README.md': '# Hi' });
  const lightness = () =>
    page.evaluate(() => {
      const canvas = document.createElement('canvas').getContext('2d');
      canvas.fillStyle = getComputedStyle(document.body).backgroundColor;
      canvas.fillRect(0, 0, 1, 1);
      return canvas.getImageData(0, 0, 1, 1).data[0];
    });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(site.url);
  expect(await lightness()).toBeGreaterThan(200);
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await lightness()).toBeLessThan(60);
});

for (const { name, direction, usual } of [
  { name: 'explorer', direction: 1, usual: 280 },
  { name: 'outline', direction: -1, usual: 240 },
]) {
  test(`the ${name} can be resized, and stays so on the next page`, async ({ page, serve }) => {
    const site = await serve({ 'README.md': sections(3), 'b.md': sections(3) });
    await page.goto(site.url);
    const panel = page.locator(`[data-navmd="${name}-panel"]`);
    const handle = page.getByRole('separator', { name: `Resize ${name}` });
    const width = async () => Math.round((await panel.boundingBox()).width);
    const drag = async (distance) => {
      const box = await handle.boundingBox();
      const x = box.x + box.width / 2;
      await page.mouse.move(x, 300);
      await page.mouse.down();
      await page.mouse.move(x + distance * direction, 300, { steps: 4 });
      await page.mouse.up();
    };
    expect(await width()).toBe(usual);
    await drag(100);
    expect(await width()).toBe(usual + 100);
    await page.goto(`${site.url}/b.md`);
    expect(await width()).toBe(usual + 100);

    await handle.press(direction === 1 ? 'ArrowRight' : 'ArrowLeft');
    expect(await width()).toBe(usual + 116);
    await expect(handle).toHaveAttribute('aria-valuenow', String(usual + 116));

    await drag(-1000);
    expect(await width()).toBe(160);
    await drag(1000);
    expect(await width()).toBe(560);
    await handle.dblclick();
    expect(await width()).toBe(usual);
    await page.reload();
    expect(await width()).toBe(usual);
  });
}

test('a collapsed sidebar has no handle, nor does one lying over the text', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Hi' });
  await page.goto(site.url);
  const handle = page.getByRole('separator', { name: 'Resize explorer' });
  await expect(handle).toBeVisible();
  await ui.toggleExplorer.click();
  await expect(handle).toBeHidden();
  await ui.toggleExplorer.click();
  await page.setViewportSize({ width: 500, height: 700 });
  await expect(handle).toBeHidden();
});

test('a sidebar can be dragged again right after being let go', async ({ page, serve }) => {
  const site = await serve({
    'README.md': sections(3),
    ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`a-file-with-quite-a-long-name-${i}.md`, ''])),
  });
  await page.goto(site.url);
  const panel = page.locator('[data-navmd="explorer-panel"]');
  const handle = page.getByRole('separator', { name: 'Resize explorer' });
  const drag = async (distance) => {
    const box = await handle.boundingBox();
    const x = box.x + box.width / 2;
    await page.mouse.move(x, 200);
    await page.mouse.down();
    await page.mouse.move(x + distance, 200, { steps: 8 });
    await page.mouse.up();
  };
  // Text selected by the first would be picked up by the second, ending it early.
  await drag(-120);
  await drag(300);
  expect(Math.round((await panel.boundingBox()).width)).toBe(460);
  expect(await page.evaluate(() => String(getSelection()))).toBe('');
});

/** Opens a page with these choices and widths already stored, as 0.2.0 wrote them. */
async function openWith(page, url, { panels, widths }) {
  await page.addInitScript(
    ([panels, widths]) => {
      localStorage.setItem('navmd:panels', panels);
      localStorage.setItem('navmd:widths', widths);
    },
    [panels, widths],
  );
  await page.goto(url);
}

test('choices and widths stored by 0.2.0 apply before the main script runs', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': sections(3) });
  await page.route('**/_navmd/app.js', (route) => route.abort());
  await openWith(page, site.url, { panels: '{"outline":"closed"}', widths: '{"explorer":333}' });
  await expect(ui.content).toContainText('Paragraph 1');
  await expect(ui.outline).toBeHidden();
  const panel = page.locator('[data-navmd="explorer-panel"]');
  expect(Math.round((await panel.boundingBox()).width)).toBe(333);
});

test('a sidebar stored as open by 0.2.0 opens where it fits, but does not cover a narrow window', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Hi' });
  await page.route('**/_navmd/app.js', (route) => route.abort());
  await page.setViewportSize({ width: 950, height: 700 });
  await openWith(page, site.url, { panels: '{"explorer":"open","outline":"open"}', widths: '{}' });
  await expect(ui.outline).toBeVisible();
  await page.setViewportSize({ width: 500, height: 700 });
  await page.reload();
  await expect(ui.content).toContainText('Hi');
  await expect(ui.explorer).toBeHidden();
  await expect(ui.outline).toBeHidden();
});

for (const junk of ['', 'null', '[]', '"open"', '{"explorer":{},"outline":"x"}']) {
  test(`stored sidebars that make no sense (${junk}) are passed over`, async ({ page, serve, ui }) => {
    const site = await serve({ 'README.md': '# Hi' });
    await openWith(page, site.url, { panels: junk, widths: junk });
    await expect(ui.toggleExplorer).toHaveAttribute('aria-expanded', 'true');
    await ui.toggleExplorer.click();
    await expect(ui.explorer).toBeHidden();
    await page.getByRole('separator', { name: 'Resize outline' }).press('ArrowLeft');
    await expect(page.getByRole('separator', { name: 'Resize outline' })).toHaveAttribute('aria-valuenow', /^2\d\d$/);
  });
}

test('dragging a sidebar back to where it was gives it back its width', async ({ page, serve }) => {
  const site = await serve({ 'README.md': sections(3) });
  await page.goto(site.url);
  const panel = page.locator('[data-navmd="explorer-panel"]');
  const width = async () => Math.round((await panel.boundingBox()).width);
  const box = await page.getByRole('separator', { name: 'Resize explorer' }).boundingBox();
  const x = box.x + box.width / 2;
  await page.mouse.move(x, 200);
  await page.mouse.down();
  await page.mouse.move(x + 150, 200);
  await expect.poll(width).toBe(430);
  await page.mouse.move(x, 200);
  await page.mouse.up();
  await expect.poll(width).toBe(280);
});
