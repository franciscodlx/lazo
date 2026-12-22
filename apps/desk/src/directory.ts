import { z } from 'zod';
import { RevokedKeySchema, ShelterIdentitySchema, type ShelterIdentity } from '@lazo/protocol';

/**
 * A directory is the desk's trust anchor (ADR 0004): which places it asks, and the key each one's
 * answers must carry. `directory/<name>.json` lists addresses and names (enough to build the site);
 * `pnpm pin`, run once the places are up, reads each place's
 * published identity once, prints the fingerprints for a person to check, and writes
 * the pinned file, which the desk's server publishes as /directory.json.
 */
export const DirectorySourceSchema = z
  .object({
    name: z.string().min(1),
    places: z
      .array(
        z
          .object({
            origin: z.url(),
            network: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/),
            name: z.string().min(1).max(80),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
export type DirectorySource = z.infer<typeof DirectorySourceSchema>;

export const PinnedPlaceSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(['shelter', 'hospital', 'field_post']),
    locality: z.string(),
    origin: z.url(),
    network: z.string(),
    keyId: z.string(),
    publicKey: ShelterIdentitySchema.shape.publicKey,
  })
  .strict();

export const PinnedDirectorySchema = z
  .object({
    protocol: z.literal('lazo/1'),
    name: z.string(),
    pinnedAt: z.string(),
    places: z.array(PinnedPlaceSchema),
    /** Keys this directory no longer trusts (ADR 0014): `pnpm revoke`. */
    revoked: z.array(RevokedKeySchema).default([]),
  })
  .strict();
export type PinnedDirectory = z.infer<typeof PinnedDirectorySchema>;

export interface PinProblem {
  origin: string;
  problem: string;
}

/** Turns published identities into a pinned directory. Pure: fetching is the caller's job. */
export function pinDirectory(
  source: DirectorySource,
  identities: ReadonlyMap<string, unknown>,
  now: Date,
): { directory: PinnedDirectory; problems: PinProblem[] } {
  const problems: PinProblem[] = [];
  const places: PinnedDirectory['places'] = [];
  for (const entry of source.places) {
    const origin = new URL(entry.origin).origin;
    const parsed = ShelterIdentitySchema.safeParse(identities.get(origin));
    if (!parsed.success) {
      problems.push({ origin, problem: 'no valid /.well-known/lazo-shelter.json' });
      continue;
    }
    const identity: ShelterIdentity = parsed.data;
    places.push({
      id: identity.id,
      name: identity.name,
      kind: identity.kind,
      locality: identity.locality,
      origin,
      network: entry.network,
      keyId: identity.keyId,
      publicKey: identity.publicKey,
    });
  }
  const ids = places.map((p) => p.id);
  for (const id of ids.filter((id, i) => ids.indexOf(id) !== i))
    problems.push({ origin: id, problem: 'duplicate place id' });
  return {
    directory: { protocol: 'lazo/1', name: source.name, pinnedAt: now.toISOString(), places, revoked: [] },
    problems,
  };
}

/**
 * Revokes a key in a pinned directory (ADR 0014). Pure. The key must be one a place uses now or
 * used before: an unknown key id is a typo, not a revocation.
 */
export function revokeKey(
  input: unknown,
  keyId: string,
  reason: string,
  now: Date,
  known: (placeId: string) => readonly string[] = () => [],
): { ok: true; directory: PinnedDirectory; placeName: string } | { ok: false; problem: string } {
  const parsed = PinnedDirectorySchema.safeParse(input);
  if (!parsed.success) return { ok: false, problem: 'not a pinned directory' };
  const directory = parsed.data;
  const place = directory.places.find((p) => p.keyId === keyId || known(p.id).includes(keyId));
  if (place === undefined) return { ok: false, problem: `no place uses or used key ${keyId}` };
  if (directory.revoked.some((r) => r.keyId === keyId)) return { ok: false, problem: 'already revoked' };
  const text = reason.trim();
  if (text.length === 0 || text.length > 200)
    return { ok: false, problem: 'give a reason (1–200 characters)' };
  return {
    ok: true,
    placeName: place.name,
    directory: {
      ...directory,
      revoked: [...directory.revoked, { keyId, placeId: place.id, reason: text, at: now.toISOString() }],
    },
  };
}
