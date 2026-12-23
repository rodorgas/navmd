import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

await build({
  entryPoints: [at('src/app.ts'), at('src/boot.ts')],
  outdir: at('../assets'),
  absWorkingDir: at('.'),
  bundle: true,
  format: 'iife',
  target: 'es2023',
  charset: 'utf8',
  banner: { js: '// Compiled from web/src. Edit it there, then run `npm run build` in web/.' },
});
