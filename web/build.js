// Writes to dist/ what goes into the navmd binary. See docs/adr/0001-no-compiled-code-in-git.md.

import { build } from 'esbuild';
import { copyFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

await rm(at('dist'), { recursive: true, force: true });
await build({
  entryPoints: [at('src/app.ts'), at('src/boot.ts')],
  outdir: at('dist'),
  absWorkingDir: at('.'),
  bundle: true,
  format: 'iife',
  target: 'es2023',
  charset: 'utf8',
});
await copyFile(at('node_modules/mermaid/dist/mermaid.min.js'), at('dist/mermaid.min.js'));
await copyFile(at('node_modules/mermaid/LICENSE'), at('dist/mermaid.LICENSE'));
