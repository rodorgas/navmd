import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export default () => {
  const cwd = fileURLToPath(new URL('../..', import.meta.url));
  execFileSync('cargo', ['build', '--quiet'], { cwd, stdio: 'inherit' });
};
