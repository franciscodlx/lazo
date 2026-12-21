import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { generateKeyPair, importKeyPair, type KeyPair } from '@lazo/protocol';

/**
 * The shelter's Ed25519 key lives in one file, readable only by the server's user. It is made on
 * the first start; losing it means families' pinned fingerprints stop matching (ADR 0004).
 */
export async function loadOrCreateKeys(file: string): Promise<KeyPair> {
  if (existsSync(file)) {
    return importKeyPair(JSON.parse(readFileSync(file, 'utf8')) as JsonWebKey);
  }
  const created = await generateKeyPair();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(created.privateJwk), { mode: 0o600 });
  chmodSync(file, 0o600);
  return created;
}
