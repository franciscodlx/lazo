import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  KeySuccessionSchema,
  generateKeyPair,
  importKeyPair,
  succeed,
  type KeyPair,
  type KeySuccession,
} from '@lazo/protocol';
import { z } from 'zod';

/**
 * The shelter's Ed25519 key lives in one file, readable only by the server's user. It is made on
 * the first start. Rotating it (ADR 0014) replaces the file and appends, to succession.json, a
 * statement signed by the old key that names the new one, so desks that pinned the old key keep
 * trusting this place without re-pinning. The old private key is not kept.
 */
export async function loadOrCreateKeys(file: string): Promise<KeyPair> {
  if (existsSync(file)) {
    return importKeyPair(JSON.parse(readFileSync(file, 'utf8')) as JsonWebKey);
  }
  const created = await generateKeyPair();
  writeSecret(file, JSON.stringify(created.privateJwk));
  return created;
}

const SuccessionFileSchema = z.array(KeySuccessionSchema);

/** The place's rotations so far, oldest first (empty until the first rotation). */
export function loadSuccession(dataDir: string): KeySuccession[] {
  const file = join(dataDir, 'succession.json');
  if (!existsSync(file)) return [];
  return SuccessionFileSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

export interface Rotation {
  readonly fromKeyId: string;
  readonly toKeyId: string;
  readonly statement: KeySuccession;
}

/**
 * Rotates the place's key. The statement is written before the new key, so a crash in between
 * leaves the old key in use and a harmless statement nobody's answers need yet.
 */
export async function rotateKeys(dataDir: string, shelterId: string, now: Date): Promise<Rotation> {
  const keyFile = join(dataDir, 'key.json');
  if (!existsSync(keyFile)) throw new Error(`No key to rotate at ${keyFile}: start the place once first.`);
  const current = await importKeyPair(JSON.parse(readFileSync(keyFile, 'utf8')) as JsonWebKey);
  const next = await generateKeyPair();
  const statement = await succeed(current, shelterId, next, now);
  const succession = [...loadSuccession(dataDir), statement];
  writeFileSync(join(dataDir, 'succession.json'), JSON.stringify(succession, null, 2) + '\n');
  writeSecret(keyFile, JSON.stringify(next.privateJwk));
  return { fromKeyId: current.keyId, toKeyId: next.keyId, statement };
}

/** Writes a secret file atomically, mode 600. */
function writeSecret(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, content, { mode: 0o600 });
  chmodSync(temporary, 0o600);
  renameSync(temporary, file);
}
