import { test as base, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const binary = fileURLToPath(new URL('../../target/debug/navmd', import.meta.url));

/** `serve(files)` runs navmd over a throwaway Root holding those files. */
export const test = base.extend({
  serve: async ({}, use) => {
    const cleanups = [];
    await use(async (files) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'navmd-'));
      const at = (name) => path.join(root, name);
      const write = (name, contents) => {
        fs.mkdirSync(path.dirname(at(name)), { recursive: true });
        fs.writeFileSync(at(name), contents);
      };
      for (const [name, contents] of Object.entries(files)) write(name, contents);
      const child = spawn(binary, ['--no-open', root], { stdio: ['ignore', 'pipe', 'inherit'] });
      cleanups.push(() => {
        child.kill();
        fs.rmSync(root, { recursive: true, force: true });
      });
      let url;
      for await (const line of createInterface({ input: child.stdout })) {
        url = line.match(/http:\/\/[\d.]+:\d+/)?.[0];
        if (url) break;
      }
      return { url, write, remove: (name) => fs.rmSync(at(name), { recursive: true }) };
    });
    cleanups.forEach((cleanup) => cleanup());
  },

  ui: async ({ page }, use) => {
    await use({
      content: page.getByRole('main'),
      explorer: page.getByRole('navigation', { name: 'Explorer' }),
      outline: page.getByRole('navigation', { name: 'Outline' }),
      filter: page.getByRole('searchbox', { name: 'Filter files' }),
      toggleExplorer: page.getByRole('button', { name: 'Toggle explorer' }),
      toggleOutline: page.getByRole('button', { name: 'Toggle outline' }),
      notice: page.getByRole('status'),
    });
  },
});

export { expect };

/** Opens a page and waits until it is listening for changes. */
export async function openLive(page, url) {
  const listening = page.waitForResponse((r) => r.url().endsWith('/_navmd/changes'));
  await page.goto(url);
  await listening;
  // Notifications for creating the fixture files may still be on their way.
  await page.waitForTimeout(400);
}

/** Markdown with `count` sections, each taller than a few lines. */
export function sections(count, mark = '') {
  return Array.from(
    { length: count },
    (_, i) => `## Section ${i + 1}\n\n${`Paragraph ${i + 1}${mark}. ${'Lorem ipsum dolor. '.repeat(60)}`}\n`,
  ).join('\n');
}

export const square = (colour, size = 40) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="${colour}"/></svg>`;
