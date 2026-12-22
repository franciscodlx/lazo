import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { sign, toBase64Url, type KeyPair, type SignedEnvelope } from '@lazo/protocol';
import type { AnswerSigner, Clock, IdGenerator, RandomSource } from '../application/ports.ts';

export const systemClock: Clock = { now: () => new Date() };

export const uuidIds: IdGenerator = { next: () => randomUUID() };

export const cryptoRandom: RandomSource = { bytes: (count) => new Uint8Array(randomBytes(count)) };

/** 128-bit random reference, URL-safe. */
export const randomToken = (): string => toBase64Url(new Uint8Array(randomBytes(16)));

export class Ed25519Signer implements AnswerSigner {
  constructor(private readonly keys: KeyPair) {}

  sign<T>(payload: T): Promise<SignedEnvelope<T>> {
    return sign(this.keys, payload);
  }
}

/** SHA-256, base64url: the audit chain's hash (ADR 0014). */
export const sha256 = (text: string): string => createHash('sha256').update(text).digest('base64url');
