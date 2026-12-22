/**
 * pnpm --filter @lazo/desk pin [--directory local] [--out <file>]
 * Reads each place's /.well-known/lazo-shelter.json and writes the pinned directory
 * (default directory/<name>.pinned.json; in production, the desk's data volume).
 * Check the printed fingerprints against each place's own page (footer) before publishing.
 *   --resolve <public origin>=<url>  read that place at another address (inside Docker, before the
 *                                    tunnel is live) while pinning its public origin; repeatable.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DirectorySourceSchema, pinDirectory } from '../src/directory.ts';

const appRoot = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const option = (flag: string, fallback: string) =>
  args.includes(flag) ? (args[args.indexOf(flag) + 1] ?? fallback) : fallback;
const name = option('--directory', 'local');
const sourceFile = name.endsWith('.json') ? resolve(name) : join(appRoot, 'directory', `${name}.json`);
const out = resolve(option('--out', sourceFile.replace(/\.json$/, '.pinned.json')));
const source = DirectorySourceSchema.parse(JSON.parse(readFileSync(sourceFile, 'utf8')));

const via = new Map<string, string>();
args.forEach((arg, i) => {
  const mapping = args[i + 1];
  if (arg !== '--resolve' || mapping === undefined) return;
  const [publicOrigin = '', address = ''] = mapping.split('=');
  via.set(new URL(publicOrigin).origin, address.replace(/\/$/, ''));
});
const identities = new Map<string, unknown>();
for (const place of source.places) {
  const origin = new URL(place.origin).origin;
  try {
    const res = await fetch(`${via.get(origin) ?? origin}/.well-known/lazo-shelter.json`, {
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
writeFileSync(out, JSON.stringify(directory, null, 2) + '\n');
console.log(`Wrote ${out}`);
