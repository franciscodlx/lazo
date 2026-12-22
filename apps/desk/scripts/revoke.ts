/**
 * pnpm --filter @lazo/desk revoke --key <keyId> --reason "<why>" [--directory local] [--file <pinned file>]
 * Adds a key to the pinned directory's revoked list (ADR 0014): from the next page load, the desk
 * refuses every answer signed by it, and every key reached only through it. Use when a place reports
 * its key stolen or lost; then pin the place's new key on purpose (`pnpm pin`), since a rotation
 * signed by a revoked key is not trusted.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ShelterIdentitySchema } from '@lazo/protocol';
import { revokeKey } from '../src/directory.ts';

const appRoot = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const option = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const name = option('--directory') ?? 'local';
const file = resolve(option('--file') ?? join(appRoot, 'directory', `${name}.pinned.json`));
const keyId = option('--key');
const reason = option('--reason');
if (keyId === undefined || reason === undefined) {
  console.error('Usage: revoke --key <keyId> --reason "<why>" [--directory <name> | --file <pinned file>]');
  process.exit(2);
}
const input = JSON.parse(readFileSync(file, 'utf8')) as { places?: { id: string; origin: string }[] };
// A place may have rotated since it was pinned: its published succession names its later keys.
const later = new Map<string, string[]>();
for (const place of input.places ?? []) {
  try {
    const res = await fetch(`${place.origin}/.well-known/lazo-shelter.json`, {
      signal: AbortSignal.timeout(8000),
    });
    const identity = ShelterIdentitySchema.safeParse(await res.json());
    if (identity.success)
      later.set(place.id, [
        identity.data.keyId,
        ...(identity.data.succession ?? []).map((l) => l.payload.toKeyId),
      ]);
  } catch {
    // unreachable: only its pinned key can be revoked by id
  }
}
const result = revokeKey(input, keyId, reason, new Date(), (id) => later.get(id) ?? []);
if (!result.ok) {
  console.error(`Not revoked: ${result.problem}`);
  process.exit(1);
}
writeFileSync(file, JSON.stringify(result.directory, null, 2) + '\n');
console.log(`Revoked ${keyId} (${result.placeName}) in ${file}. The desk serves it on the next request.`);
