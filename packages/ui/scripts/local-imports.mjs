// After `pnpm dlx shadcn add …`, points the generated imports at this package's own files: the CLI
// writes `cn` and `@/components/…`, which only resolve inside an app with path aliases.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const folder = join(import.meta.dirname, '..', 'src', 'components');
for (const name of readdirSync(folder).filter((file) => file.endsWith('.tsx'))) {
  const path = join(folder, name);
  const source = readFileSync(path, 'utf8');
  const fixed = source
    .replaceAll(/from ["']cn["']/g, "from '../lib/utils.ts'")
    .replaceAll(/from ["']@\/lib\/utils["']/g, "from '../lib/utils.ts'")
    .replaceAll(/from ["']@\/components\/([a-z-]+)["']/g, "from './$1.tsx'");
  if (fixed !== source) {
    writeFileSync(path, fixed);
  }
}
