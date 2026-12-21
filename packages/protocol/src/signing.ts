import type { PublicKey } from './messages.ts';

/**
 * Signed answers. A shelter signs each answer with its Ed25519 key; the family's page checks the
 * signature against the key it pinned for that shelter. A scammer who copies a shelter's page
 * cannot sign as that shelter, so "we have your mother, send money" cannot pass as an answer.
 *
 * Uses only WebCrypto, so the same code runs in the browser, in the shelter's server and in tests.
 */

export interface SignedEnvelope<T> {
  readonly payload: T;
  readonly keyId: string;
  /** base64url Ed25519 signature over `canonicalJson(payload)`. */
  readonly signature: string;
}

export type VerifyOutcome<T> =
  | { readonly ok: true; readonly payload: T }
  | { readonly ok: false; readonly reason: 'wrong_key' | 'bad_signature' };

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;
const ED25519 = { name: 'Ed25519' } as const;

/**
 * JSON with object keys sorted at every level and `undefined` fields left out, so that signer and
 * verifier hash exactly the same bytes whatever order the fields were built in.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const text = JSON.stringify(value) as string | undefined;
    if (text === undefined) throw new TypeError('canonicalJson: value is not serialisable');
    return text;
  }
  if (Array.isArray(value)) return `[${value.map((item: unknown) => canonicalJson(item ?? null)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
  return `{${entries.join(',')}}`;
}

export async function sha256Base64Url(text: string): Promise<string> {
  const digest = await subtle().digest('SHA-256', new TextEncoder().encode(text));
  return toBase64Url(new Uint8Array(digest));
}

export interface KeyPair {
  readonly privateKey: CryptoKey;
  readonly publicKey: PublicKey;
  readonly keyId: string;
}

export async function generateKeyPair(): Promise<KeyPair & { readonly privateJwk: JsonWebKey }> {
  const pair = await subtle().generateKey(ED25519, true, ['sign', 'verify']);
  const privateJwk = await subtle().exportKey('jwk', pair.privateKey);
  const publicKey = await exportPublicKey(pair.publicKey);
  return { privateKey: pair.privateKey, publicKey, keyId: await keyFingerprint(publicKey), privateJwk };
}

/** Loads a stored private JWK (the shelter's secret) and derives its public half and key id. */
export async function importKeyPair(privateJwk: JsonWebKey): Promise<KeyPair> {
  if (privateJwk.kty !== 'OKP' || privateJwk.crv !== 'Ed25519' || privateJwk.x === undefined) {
    throw new Error('importKeyPair: expected an Ed25519 private JWK');
  }
  const privateKey = await subtle().importKey('jwk', privateJwk, ED25519, false, ['sign']);
  const publicKey: PublicKey = { kty: 'OKP', crv: 'Ed25519', x: privateJwk.x };
  return { privateKey, publicKey, keyId: await keyFingerprint(publicKey) };
}

/** A short, stable name for a public key: what a directory pins. */
export async function keyFingerprint(publicKey: PublicKey): Promise<string> {
  return (await sha256Base64Url(canonicalJson(publicKey))).slice(0, 22);
}

export async function sign<T>(keys: KeyPair, payload: T): Promise<SignedEnvelope<T>> {
  const bytes = new TextEncoder().encode(canonicalJson(payload));
  const signature = await subtle().sign(ED25519, keys.privateKey, bytes);
  return { payload, keyId: keys.keyId, signature: toBase64Url(new Uint8Array(signature)) };
}

/**
 * Checks an envelope against the public key the caller already trusts for that sender. The key in
 * the envelope is never trusted by itself: it only has to name the pinned key.
 */
export async function verify<T>(pinned: PublicKey, envelope: SignedEnvelope<T>): Promise<VerifyOutcome<T>> {
  if (envelope.keyId !== (await keyFingerprint(pinned))) return { ok: false, reason: 'wrong_key' };
  try {
    const key = await subtle().importKey('jwk', { ...pinned, ext: true }, ED25519, false, ['verify']);
    const valid = await subtle().verify(
      ED25519,
      key,
      fromBase64Url(envelope.signature),
      new TextEncoder().encode(canonicalJson(envelope.payload)),
    );
    return valid ? { ok: true, payload: envelope.payload } : { ok: false, reason: 'bad_signature' };
  } catch {
    return { ok: false, reason: 'bad_signature' };
  }
}

async function exportPublicKey(key: CryptoKey): Promise<PublicKey> {
  const jwk = await subtle().exportKey('jwk', key);
  if (jwk.x === undefined) throw new Error('exportPublicKey: no x coordinate');
  return { kty: 'OKP', crv: 'Ed25519', x: jwk.x };
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
