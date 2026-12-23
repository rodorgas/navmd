import { expect, openLive, sections, sparePort, square, test } from './fixtures.js';

test('an edited document updates by itself, outline and title included', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Before' });
  await openLive(page, site.url);
  site.write('README.md', '# After\n\n## Added');
  await expect(ui.content.getByRole('heading', { name: 'After' })).toBeVisible();
  await expect(ui.outline).toContainText('Added');
  await expect(page).toHaveTitle(/^After/);
});

test('text added above does not move what is being read', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': sections(30) });
  await openLive(page, site.url);
  const reading = ui.content.getByRole('heading', { name: 'Section 15', exact: true });
  await reading.evaluate((h) => window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 200));
  const before = (await reading.boundingBox()).y;
  site.write('README.md', `# New start\n\n${'More words. '.repeat(500)}\n\n${sections(30)}`);
  await expect(ui.content).toContainText('New start');
  await page.waitForTimeout(300);
  expect(Math.abs((await reading.boundingBox()).y - before)).toBeLessThan(3);
});

test('an edit to the paragraph being read keeps the place', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': sections(30) });
  await openLive(page, site.url);
  await page.evaluate(() => window.scrollTo(0, 2500));
  site.write('README.md', sections(30, ' edited'));
  await expect(ui.content).toContainText('Paragraph 30 edited');
  await page.waitForTimeout(300);
  const at = await page.evaluate(() => window.scrollY);
  expect(Math.abs(at - 2500)).toBeLessThan(80);
});

test('untouched parts keep their state', async ({ page, serve, ui }) => {
  const text = (end) =>
    `<details><summary>More</summary>hidden words</details>\n\n\`\`\`mermaid\ngraph TD; A-->B;\n\`\`\`\n\n${end}\n`;
  const site = await serve({ 'README.md': text('one') });
  await openLive(page, site.url);
  await ui.content.getByText('More').click();
  await expect(ui.content.locator('svg')).toHaveCount(1);
  await ui.content.locator('svg').evaluate((svg) => (svg.dataset.same = 'yes'));
  site.write('README.md', text('two'));
  await expect(ui.content).toContainText('two');
  await expect(ui.content.getByText('hidden words')).toBeVisible();
  await expect(ui.content.locator('svg')).toHaveAttribute('data-same', 'yes');
});

const scrollTo = (locator) =>
  locator.evaluate((node) => window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - 200));

test('two edits at once leave everything between them alone', async ({ page, serve, ui }) => {
  const text = (start, end) => `${start}# Doc\n\n<details><summary>More</summary>hidden words</details>\n\n${sections(20)}\n${end}\n`;
  const site = await serve({ 'README.md': text('', 'old end') });
  await openLive(page, site.url);
  await ui.content.getByText('More').click();
  const reading = ui.content.getByRole('heading', { name: 'Section 10', exact: true });
  await scrollTo(reading);
  await reading.evaluate((node) => (node.dataset.same = 'yes'));
  const before = (await reading.boundingBox()).y;
  site.write('README.md', text(`${'New words. '.repeat(300)}\n\n`, 'new end'));
  await expect(ui.content).toContainText('new end');
  await page.waitForTimeout(300);
  expect(Math.abs((await reading.boundingBox()).y - before)).toBeLessThan(3);
  await expect(reading).toHaveAttribute('data-same', 'yes');
  await expect(ui.content.getByText('hidden words')).toBeVisible();
});

for (const [kind, head, row] of [
  ['list', '', (i) => `- item ${i}`],
  ['table', '| a |\n|---|\n', (i) => `| item ${i} |`],
  ['nested list', '- outer\n', (i) => `  - item ${i}`],
]) {
  test(`a line added at the top of a long ${kind} does not move what is being read`, async ({ page, serve, ui }) => {
    const rows = Array.from({ length: 200 }, (_, i) => row(i)).join('\n');
    const site = await serve({ 'README.md': `${head}${rows}\n` });
    await openLive(page, site.url);
    const reading = ui.content.getByText('item 100', { exact: true });
    await scrollTo(reading);
    const before = (await reading.boundingBox()).y;
    site.write('README.md', `${head}${row('new')}\n${rows}\n`);
    await expect(ui.content).toContainText('item new');
    await page.waitForTimeout(300);
    expect(Math.abs((await reading.boundingBox()).y - before)).toBeLessThan(3);
  });
}

test('updates arrive even while an image is still loading', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': 'before\n\n![](https://slow.example/x.png)' });
  await page.route('https://slow.example/**', () => {});
  await page.goto(site.url, { waitUntil: 'commit' });
  await expect(ui.content).toContainText('before');
  await page.waitForTimeout(500);
  site.write('README.md', 'after\n\n![](https://slow.example/x.png)');
  await expect(ui.content).toContainText('after');
});

test('an edit made before the page starts listening is not missed', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': 'before' });
  await page.route('**/_navmd/changes', async (route) => {
    site.write('README.md', 'after');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.goto(site.url);
  await expect(ui.content).toContainText('after');
});

test('an edited diagram is redrawn', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '```mermaid\ngraph TD; A-->Old;\n```\n' });
  await openLive(page, site.url);
  await expect(ui.content.locator('svg')).toContainText('Old');
  site.write('README.md', '```mermaid\ngraph TD; A-->Fresh;\n```\n');
  await expect(ui.content.locator('svg')).toContainText('Fresh');
});

test('a changed image is reloaded, embedded or on its own', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '![pic](<a pic.svg>)', 'a pic.svg': square('red', 40) });
  const width = () => ui.content.getByRole('img').evaluate((img) => img.naturalWidth);
  await openLive(page, site.url);
  await expect.poll(width).toBe(40);
  site.write('a pic.svg', square('blue', 70));
  await expect.poll(width).toBe(70);
  await openLive(page, `${site.url}/a%20pic.svg`);
  site.write('a pic.svg', square('green', 90));
  await expect.poll(width).toBe(90);
});

test('a deleted document stays readable under a notice, and recovers', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Home', 'a.md': '# Precious' });
  await openLive(page, `${site.url}/a.md`);
  await expect(ui.notice).toBeHidden();
  site.remove('a.md');
  await expect(ui.notice).toContainText('no longer exists');
  await expect(ui.content).toContainText('Precious');
  await expect(ui.explorer.getByRole('link', { name: 'a.md' })).toHaveCount(0);
  site.write('a.md', '# Reborn');
  await expect(ui.content).toContainText('Reborn');
  await expect(ui.notice).toBeHidden();
});

test('a page for a missing file fills in once the file exists', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Home' });
  await openLive(page, `${site.url}/soon.md`);
  await expect(ui.content).toContainText('Not found');
  site.write('soon.md', '# Here now');
  await expect(ui.content).toContainText('Here now');
  await expect(ui.notice).toBeHidden();
});

test('the start page becomes the readme once there is one', async ({ page, serve, ui }) => {
  const site = await serve({ 'a.md': '' });
  await openLive(page, site.url);
  await expect(ui.content).toContainText('Pick a document');
  site.write('README.md', '# Home');
  await expect(ui.content.getByRole('heading', { name: 'Home' })).toBeVisible();
});

test('a tab in the background catches up when it is looked at again', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Before' });
  await openLive(page, site.url);
  const setVisibility = (state) =>
    page.evaluate((state) => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await setVisibility('hidden');
  site.write('README.md', '# After');
  await page.waitForTimeout(500);
  await expect(ui.content).toContainText('Before');
  await setVisibility('visible');
  await expect(ui.content).toContainText('After');
});

test('after any edits the page is what a fresh one would be', async ({ page, context, serve, ui }) => {
  // A fixed seed, so that a failure can be repeated.
  let seed = 7;
  const random = (below) => (seed = (seed * 48271) % 2147483647) % below;
  const blocks = [
    'Plain words.',
    '- a\n- b\n  - c\n- d',
    '- a\n- c\n  - c\n  - e',
    '| x | y |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |',
    '| x | y |\n|---|---|\n| 3 | 4 |',
    '> quoted\n>\n> - in a list',
    '> quoted\n>\n> - in a list\n> - twice',
    '<details><summary>More</summary>\n\nhidden\n\n</details>',
    '```js\nlet a = 1;\n```',
    '## Heading',
    'Words with a note[^1].\n\n[^1]: The note.',
  ];
  const site = await serve({ 'README.md': 'start' });
  await openLive(page, site.url);
  const fresh = await context.newPage();
  for (let round = 1; round <= 12; round++) {
    const text = Array.from({ length: 3 + random(8) }, () => blocks[random(blocks.length)]).join('\n\n');
    site.write('README.md', `${text}\n\nRound ${round}.\n`);
    await fresh.goto(site.url);
    const expected = await fresh.getByRole('main').innerHTML();
    await page.bringToFront();
    await expect(ui.content).toContainText(`Round ${round}.`);
    expect(await ui.content.innerHTML()).toBe(expected);
  }
});

test('an image with a stray % in its URL does not hold up an update', async ({ page, serve, ui }) => {
  const text = (heading) => `# ${heading}\n\n<img src="100%.svg">\n`;
  const site = await serve({ 'README.md': text('Before'), '100%.svg': square('red', 40) });
  const width = () => ui.content.getByRole('img').evaluate((img) => img.naturalWidth);
  await openLive(page, site.url);
  await expect.poll(width).toBe(40);
  site.write('README.md', text('After'));
  await expect(ui.content).toContainText('After');
  await expect(ui.outline).toContainText('After');
  await expect(page).toHaveTitle(/^After/);
  await expect.poll(() => page.evaluate(() => document.documentElement.style.overflowAnchor)).toBe('');
  site.write('100%.svg', square('blue', 70));
  await expect.poll(width).toBe(70);
});

test('an update that cannot be applied is owned up to, and is the last', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Before' });
  await openLive(page, site.url);
  const errors = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.route(`${site.url}/README.md`, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('data-navmd="content"', '');
    await route.fulfill({ response, body });
  });
  site.write('README.md', '# Broken');
  await expect(ui.notice).toHaveText('This page could not be updated. Reload to see the latest version.');
  expect(errors).toHaveLength(1);

  await page.unroute(`${site.url}/README.md`);
  site.write('README.md', '# Later');
  site.write('later.md', '');
  await page.waitForTimeout(1000);
  await expect(ui.content).toContainText('Before');
  await expect(ui.explorer).not.toContainText('later.md');
  await expect(ui.notice).toBeVisible();
  await page.reload();
  await expect(ui.content).toContainText('Later');
  await expect(ui.notice).toBeHidden();
});

test('navmd stopping goes without a notice, and pages catch up once it is back', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '# Before' }, { port: await sparePort() });
  await openLive(page, site.url);
  // As when it stops halfway through an answer.
  await page.evaluate(() => {
    const { fetch } = window;
    window.fetch = async (...args) => {
      window.fetch = fetch;
      await fetch(...args);
      return new Response(new ReadableStream({ start: (body) => body.error(new TypeError('cut off')) }));
    };
  });
  site.write('README.md', '# Halfway');
  await page.waitForFunction(() => window.fetch.toString().includes('native code'));
  await site.stop();
  await page.waitForTimeout(500);
  await expect(ui.notice).toBeHidden();
  await expect(ui.content).toContainText('Before');

  site.write('README.md', '# After');
  await site.restart();
  await expect(ui.content).toContainText('After', { timeout: 10_000 });
  await expect(ui.notice).toBeHidden();
});

test('hearing that changes were missed reloads the images', async ({ page, serve, ui }) => {
  const site = await serve({ 'README.md': '![pic](pic.svg)', 'pic.svg': square('red') });
  await page.addInitScript(() => {
    window.EventSource = class extends EventSource {
      constructor(...args) {
        super(...args);
        window.stream = this;
      }
    };
  });
  await openLive(page, site.url);
  const src = () => ui.content.getByRole('img').evaluate((img) => img.src);
  expect(await src()).toBe(`${site.url}/pic.svg`);
  await page.evaluate(() => window.stream.dispatchEvent(new MessageEvent('missed-changes', { data: '3' })));
  await expect.poll(src).toMatch(/pic\.svg\?v=\d+$/);
  await expect.poll(() => ui.content.getByRole('img').evaluate((img) => img.naturalWidth)).toBe(40);
});
