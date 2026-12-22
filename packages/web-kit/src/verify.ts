import {
  ShelterIdentitySchema,
  digestQuery,
  followSuccession,
  verify,
  type KeySuccession,
  type PersonQuery,
  type PublicKey,
  type SignedEnvelope,
} from '@lazo/protocol';

/** A place a directory vouches for, with the key its answers must carry (ADR 0004). */
export interface PinnedPlace {
  readonly id: string;
  readonly name: string;
  readonly kind: 'shelter' | 'hospital' | 'field_post';
  readonly locality: string;
  readonly origin: string;
  readonly network: string;
  readonly keyId: string;
  readonly publicKey: PublicKey;
}

/**
 * Why an answer can or cannot be trusted:
 * - ok: signed with the pinned key, or a key the pinned key handed over to (ADR 0014), by the
 *   place it names, for the question asked;
 * - wrong_key / bad_signature: not signed by a trusted key (an impostor, or tampered);
 * - revoked: signed by a key the directory revoked, or reached only through one;
 * - wrong_place: signed, but naming another place (a replayed answer);
 * - wrong_question: signed, but for a different question.
 */
export type AnswerCheck = 'ok' | 'wrong_key' | 'bad_signature' | 'revoked' | 'wrong_place' | 'wrong_question';

/** What, besides the pinned key, decides trust (ADR 0014). */
export interface KeyTrust {
  /** Keys the directory revoked: nothing they sign is trusted. */
  readonly revoked?: ReadonlySet<string>;
  /** The place's published key rotations; asked only when an answer carries an unpinned key. */
  readonly succession?: (place: PinnedPlace) => Promise<readonly KeySuccession[]>;
}

export async function checkAnswer<T extends { readonly shelterId: string; readonly queryDigest?: string }>(
  place: PinnedPlace,
  envelope: SignedEnvelope<T>,
  question?: PersonQuery,
  trust: KeyTrust = {},
): Promise<AnswerCheck> {
  const revoked = trust.revoked ?? new Set<string>();
  if (revoked.has(envelope.keyId)) return 'revoked';
  let key: PublicKey = place.publicKey;
  if (envelope.keyId !== place.keyId) {
    if (trust.succession === undefined) return 'wrong_key';
    const chain = await trust.succession(place).catch(() => []);
    const followed = await followSuccession(place, place.id, chain, envelope.keyId, revoked);
    if (!followed.ok) return followed.reason === 'revoked' ? 'revoked' : 'wrong_key';
    key = followed.key.publicKey;
  }
  const verified = await verify(key, envelope);
  if (!verified.ok) return verified.reason;
  if (envelope.payload.shelterId !== place.id) return 'wrong_place';
  if (question !== undefined && envelope.payload.queryDigest !== (await digestQuery(question))) {
    return 'wrong_question';
  }
  return 'ok';
}

/**
 * Reads a place's published rotations from its own origin, once per page (ADR 0014). An identity
 * that does not parse, or names another place, counts as no rotations.
 */
export function publishedSuccession(
  fetcher: typeof fetch = (input, init) => fetch(input, init),
  timeoutMs = 8000,
): (place: PinnedPlace) => Promise<readonly KeySuccession[]> {
  const cache = new Map<string, Promise<readonly KeySuccession[]>>();
  return (place) => {
    let found = cache.get(place.origin);
    if (found === undefined) {
      found = (async () => {
        const response = await fetcher(`${place.origin}/.well-known/lazo-shelter.json`, {
          credentials: 'omit',
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) return [];
        const identity = ShelterIdentitySchema.safeParse(await response.json());
        if (!identity.success || identity.data.id !== place.id) return [];
        return identity.data.succession ?? [];
      })().catch(() => {
        cache.delete(place.origin);
        return [];
      });
      cache.set(place.origin, found);
    }
    return found;
  };
}
