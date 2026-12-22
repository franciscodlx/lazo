import type { KeySuccession, PublicKey } from './messages.ts';
import { keyFingerprint, sign, verify, type KeyPair } from './signing.ts';

/**
 * Key rotation without re-pinning (ADR 0014). A place that changes its key publishes a statement,
 * signed by the old key, that names the new one. Someone who pinned the old key follows the chain,
 * one signature at a time, to the key an answer carries. A revoked key ends the chain: nothing it
 * signed, and nothing after it, is trusted.
 */
export async function succeed(
  current: KeyPair,
  shelterId: string,
  next: { readonly keyId: string; readonly publicKey: PublicKey },
  at: Date,
): Promise<KeySuccession> {
  return sign(current, {
    type: 'lazo/key-succession' as const,
    shelterId,
    fromKeyId: current.keyId,
    toKeyId: next.keyId,
    toPublicKey: next.publicKey,
    at: at.toISOString(),
  });
}

export interface TrustedKey {
  readonly keyId: string;
  readonly publicKey: PublicKey;
}

export type ChainOutcome =
  | { readonly ok: true; readonly key: TrustedKey; readonly hops: number }
  | { readonly ok: false; readonly reason: 'revoked' | 'no_chain' | 'broken_chain' };

/** At most this many rotations are followed: a longer chain is treated as broken. */
export const MAX_HOPS = 20;

/** Follows the chain from the pinned key to `targetKeyId`, checking every link. */
export async function followSuccession(
  pinned: TrustedKey,
  shelterId: string,
  chain: readonly KeySuccession[],
  targetKeyId: string,
  revoked: ReadonlySet<string> = new Set(),
): Promise<ChainOutcome> {
  let current = pinned;
  if (revoked.has(current.keyId)) return { ok: false, reason: 'revoked' };
  for (let hops = 0; hops <= MAX_HOPS; hops++) {
    if (current.keyId === targetKeyId) return { ok: true, key: current, hops };
    const link = chain.find((l) => l.payload.fromKeyId === current.keyId);
    if (link === undefined) return { ok: false, reason: 'no_chain' };
    const checked = await verify(current.publicKey, link);
    if (!checked.ok || link.payload.shelterId !== shelterId) return { ok: false, reason: 'broken_chain' };
    if ((await keyFingerprint(link.payload.toPublicKey)) !== link.payload.toKeyId)
      return { ok: false, reason: 'broken_chain' };
    current = { keyId: link.payload.toKeyId, publicKey: link.payload.toPublicKey };
    if (revoked.has(current.keyId)) return { ok: false, reason: 'revoked' };
  }
  return { ok: false, reason: 'broken_chain' };
}
