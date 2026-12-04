import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// A component <script> that does `import '../../lib/thing'` runs that module only for what it does
// on load (adds listeners). If package.json's `sideEffects` does not list the file, the production
// bundler treats the import as dead code and drops it: the page works in `astro dev` and its
// buttons are dead once built. This is what broke Grid / List / Columns / Reorder on the deployed
// dashboard, so every such import must be declared.

const root = join(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  sideEffects: boolean | string[];
};

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );

/** The tiny subset of globs `sideEffects` uses here: `**` / `*` / literal text. */
const matches = (pattern: string, path: string) =>
  new RegExp(
    '^' +
      pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*\*\//g, '(?:.*/)?')
        .replace(/\*\*/g, '.*')
        .replace(/\*/g, '[^/]*') +
      '$',
  ).test(path);

describe('sideEffects covers every module a component imports only for its effects', () => {
  const bare = /^\s*import\s+['"](\.[^'"]+)['"];?\s*$/gm;
  const found: { from: string; file: string }[] = [];

  for (const file of walk(join(root, 'src/components'))) {
    if (!file.endsWith('.astro')) continue;
    const source = readFileSync(file, 'utf8');
    for (const [, spec] of source.matchAll(bare)) {
      if (spec.endsWith('.css')) continue;
      const target = join(file, '..', spec);
      const path = readdirSync(join(target, '..')).find((n) =>
        n.startsWith(spec.split('/').pop()! + '.'),
      );
      found.push({ from: file, file: join(target, '..', path ?? spec) });
    }
  }

  it('finds the side-effect imports to check (so this test cannot pass by finding none)', () => {
    assert.ok(found.length > 0);
  });

  it('declares them all', () => {
    assert.ok(Array.isArray(pkg.sideEffects), 'sideEffects must list files, not be true/false');
    for (const { from, file } of found) {
      const rel = file.slice(root.length + 1).replaceAll('\\', '/');
      const declared = (pkg.sideEffects as string[]).some((p) => matches(p, rel));
      assert.ok(
        declared,
        `${rel} is imported for its effects by ${from.slice(root.length + 1)} but is not in package.json "sideEffects": the production build would drop it`,
      );
    }
  });
});
