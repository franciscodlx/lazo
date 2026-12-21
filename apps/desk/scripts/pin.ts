/**
 * pnpm --filter @lazo/desk pin [--directory local]
 * Reads each place's /.well-known/lazo-shelter.json and writes directory/<name>.pinned.json.
 * Check the printed fingerprints against each place's own page (footer) before publishing.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DirectorySourceSchema, pinDirectory } from '../src/directory.ts';

const appRoot = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const name = args.includes('--directory') ? (args[args.indexOf('--directory') + 1] ?? 'local') : 'local';
const source = DirectorySourceSchema.parse(
  JSON.parse(readFileSync(join(appRoot, 'directory', `${name}.json`), 'utf8')),
);

const identities = new Map<string, unknown>();
for (const place of source.places) {
  const origin = new URL(place.origin).origin;
  try {
    const res = await fetch(`${origin}/.well-known/lazo-shelter.json`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) identities.set(origin, await res.json());
  } catch {
    // reported below as a problem
  }
}
const { directory, problems } = pinDirectory(source, identities, new Date());
for (const place of directory.places)
  console.log(`pinned ${place.name.padEnd(32)} ${place.origin.padEnd(28)} key ${place.keyId}`);
for (const { origin, problem } of problems) console.error(`PROBLEM ${origin}: ${problem}`);
if (problems.length > 0) process.exit(1);
writeFileSync(join(appRoot, 'directory', `${name}.pinned.json`), JSON.stringify(directory, null, 2) + '\n');
console.log(`Wrote directory/${name}.pinned.json`);
