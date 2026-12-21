import { digestQuery, verify, type PersonQuery, type PublicKey, type SignedEnvelope } from '@lazo/protocol';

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
 * - ok: signed with the pinned key, by the place it names, for the question asked;
 * - wrong_key / bad_signature: not signed by the pinned key (an impostor, or tampered);
 * - wrong_place: signed, but naming another place (a replayed answer);
 * - wrong_question: signed, but for a different question.
 */
export type AnswerCheck = 'ok' | 'wrong_key' | 'bad_signature' | 'wrong_place' | 'wrong_question';

export async function checkAnswer<T extends { readonly shelterId: string; readonly queryDigest?: string }>(
  place: PinnedPlace,
  envelope: SignedEnvelope<T>,
  question?: PersonQuery,
): Promise<AnswerCheck> {
  const verified = await verify(place.publicKey, envelope);
  if (!verified.ok) return verified.reason;
  if (envelope.payload.shelterId !== place.id) return 'wrong_place';
  if (question !== undefined && envelope.payload.queryDigest !== (await digestQuery(question))) {
    return 'wrong_question';
  }
  return 'ok';
}
