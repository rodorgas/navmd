import { expect, sections, square, test } from './fixtures.js';

test('clicking the outline goes to the heading, clear of the top bar', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': sections(20) });
  await page.goto(site.url);
  await ui.outline.getByRole('link', { name: 'Section 9', exact: true }).click();
  const heading = ui.content.getByRole('heading', { name: 'Section 9', exact: true });
  await expect(heading).toBeInViewport();
  const bar = await page.getByRole('banner').boundingBox();
  const { y } = await heading.boundingBox();
  expect(y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(y).toBeLessThan(200);
});

test('the outline marks the section being read', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': sections(20) });
  await page.goto(site.url);
  const marked = ui.outline.locator('[aria-current]');
  await expect(marked).toHaveText('Section 1');
  await ui.content.getByRole('heading', { name: 'Section 7', exact: true }).evaluate((h) => {
    window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 60);
  });
  await expect(marked).toHaveText('Section 7');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(marked).toHaveText('Section 20');
});

test('links between documents work, including to a section', async ({ page, serve, ui }) => {
  const site = await serve({
    'README.md': '[there](docs/long.md#section-12)',
    'docs/long.md': `[back](../README.md)\n\n${sections(20)}`,
  });
  await page.goto(site.url);
  await ui.content.getByRole('link', { name: 'there' }).click();
  await expect(ui.content.getByRole('heading', { name: 'Section 12' })).toBeInViewport();
  await ui.content.getByRole('link', { name: 'back' }).click();
  await expect(page).toHaveURL(/README\.md$/);
  await page.goBack();
  await expect(page).toHaveURL(/#section-12$/);
});

test('links to other sites open in a new tab', async ({ context, page, serve, ui }) => {
  await context.route('https://example.com/**', (route) => route.fulfill({ body: 'elsewhere' }));
  const site = await serve({ 'README.md': '[out](https://example.com/)' });
  await page.goto(site.url);
  const opened = context.waitForEvent('page');
  await ui.content.getByRole('link', { name: 'out' }).click();
  await expect(await opened).toHaveURL('https://example.com/');
  await expect(page).toHaveURL(/README\.md$/);
});

test('images show, embedded or opened from the explorer', async ({ page, serve, ui }) => {
  const site = await serve({ 'docs/a.md': '![pic](<../img/a b.svg>)', 'img/a b.svg': square('red') });
  const loaded = () => ui.content.getByRole('img').evaluate((img) => img.complete && img.naturalWidth);
  await page.goto(`${site.url}/docs/a.md`);
  await expect.poll(loaded).toBe(40);
  await ui.explorer.getByText('img', { exact: true }).click();
  await ui.explorer.getByRole('link', { name: 'a b.svg' }).click();
  await expect(page).toHaveURL(/a%20b\.svg$/);
  await expect.poll(loaded).toBe(40);
});

test('mermaid blocks become diagrams, without the internet', async ({ page, serve, ui }) => {
  const elsewhere = [];
  page.on('request', (request) => {
    if (!/^(http:\/\/127\.0\.0\.1:|data:|blob:)/.test(request.url())) elsewhere.push(request.url());
  });
  const site = await serve({ 'README.md': '# D\n\n```mermaid\ngraph TD; Start-->Finish;\n```\n\n- in a list\n\n  ```mermaid\n  sequenceDiagram\n    Ana->>Bia: Oi\n  ```\n' });
  await page.goto(site.url);
  await expect(ui.content.locator('svg')).toHaveCount(2);
  await expect(ui.content.locator('svg').first()).toContainText('Finish');
  const box = await ui.content.locator('svg').first().boundingBox();
  expect(box.width).toBeGreaterThan(20);
  expect(box.height).toBeGreaterThan(50);
  expect(elsewhere).toEqual([]);
});

test('a broken diagram shows its source and the reason', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '```mermaid\ngraph TD; A--\n```\n\n```mermaid\ngraph TD; Good-->Fine;\n```\n' });
  await page.goto(site.url);
  await expect(ui.content.getByRole('alert')).toBeVisible();
  await expect(ui.content).toContainText('graph TD; A--');
  await expect(ui.content.locator('svg')).toHaveCount(1);
});

test('diagrams are redrawn when the theme changes', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '```mermaid\ngraph TD; A-->B;\n```\n' });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(site.url);
  const colour = () => ui.content.locator('svg .node rect').first().evaluate((node) => getComputedStyle(node).fill);
  const light = await colour();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(colour).not.toBe(light);
});

test('code is coloured', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '```rust\n// note\nfn main() { let a = "text"; }\n```\n' });
  await page.goto(site.url);
  const colours = await ui.content.locator('pre code span').evaluateAll((spans) => [
    ...new Set(spans.map((span) => getComputedStyle(span).color)),
  ]);
  expect(colours.length).toBeGreaterThanOrEqual(4);
});

test('nothing in a document can run code', async ({ page, serve, ui }) => {
  const site = await serve({
    'README.md':
      'safe\n\n<script>window.pwned = 1</script>\n<img src="x.png" onerror="window.pwned = 1">\n\n```mermaid\ngraph TD; A["<img src=x onerror=window.pwned=1>"]-->B; click B "javascript:window.pwned=1"\n```\n',
  });
  await page.goto(site.url);
  await expect(ui.content).toContainText('safe');
  await expect(ui.content.locator('svg, [role=alert]')).toHaveCount(1);
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
});
