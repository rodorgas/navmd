import { test as base, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const binary = fileURLToPath(new URL('../../target/debug/navmd', import.meta.url));

/** `serve(files)` runs navmd over a throwaway Root holding those files. */
export const test = base.extend({
  serve: async ({}, use) => {
    const cleanups = [];
    await use(async (files, { port } = {}) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'navmd-'));
      const at = (name) => path.join(root, name);
      const write = (name, contents) => {
        fs.mkdirSync(path.dirname(at(name)), { recursive: true });
        fs.writeFileSync(at(name), contents);
      };
      for (const [name, contents] of Object.entries(files)) write(name, contents);
      let child;
      const start = async (port) => {
        child = spawn(binary, ['--no-open', ...(port ? ['--port', port] : []), root], { stdio: ['ignore', 'pipe', 'inherit'] });
        for await (const line of createInterface({ input: child.stdout })) {
          const url = line.match(/http:\/\/[\d.]+:\d+/)?.[0];
          if (url) return url;
        }
      };
      cleanups.push(() => {
        child.kill();
        fs.rmSync(root, { recursive: true, force: true });
      });
      const url = await start(port);
      return {
        url,
        write,
        remove: (name) => fs.rmSync(at(name), { recursive: true }),
        stop: () =>
          new Promise((resolve) => {
            child.once('exit', resolve);
            child.kill('SIGKILL');
          }),
        /** Runs it again at the same address. */
        restart: () => start(new URL(url).port),
      };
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

/** A port navmd would not take by itself, so that one test can free it without another taking it. */
export const sparePort = () =>
  new Promise((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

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
