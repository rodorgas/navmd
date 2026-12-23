import { test as base, expect } from '@playwright/test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

/**
 * `load(name, body)` opens a blank page with a module of web/src as `window[name]`, without navmd.
 * `parse(tag, html)` there makes an element as if from a newly fetched page.
 */
export const test = base.extend({
  load: async ({ page }, use) => {
    await page.route('http://navmd.test/**', (route) =>
      new URL(route.request().url()).pathname === '/_navmd/mermaid.js'
        ? route.fulfill({ path: at('../../assets/vendor/mermaid.min.js') })
        : route.fulfill({ status: 404, body: '' }),
    );
    await use(async (name, body = '') => {
      const { outputFiles } = await build({
        entryPoints: [at(`../../web/src/${name}.ts`)],
        bundle: true,
        write: false,
        format: 'iife',
        globalName: name,
      });
      await page.route('http://navmd.test/', (route) =>
        route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8"><body>${body}` }),
      );
      await page.goto('http://navmd.test/');
      await page.addScriptTag({ content: outputFiles[0].text });
      await page.evaluate(() => {
        window.parse = (tag, html) => {
          const element = document.implementation.createHTMLDocument().createElement(tag);
          element.innerHTML = html;
          return element;
        };
      });
    });
  },
});

export { expect };
