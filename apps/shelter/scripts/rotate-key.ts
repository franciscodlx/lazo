/**
 * SHELTER=<id> [DATA_DIR=…] pnpm --filter @lazo/shelter rotate-key
 * Replaces the place's signing key (ADR 0014). The old key signs a statement naming the new one;
 * desks that pinned the old key follow it, so families notice nothing. Restart the place after.
 * If the key was STOLEN, do not rotate: ask the desk operator to revoke it (`pnpm --filter
 * @lazo/desk revoke`) and to pin the new key on purpose, since a thief could rotate too.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AuditTrail } from '../src/application/audit.ts';
import { loadOrCreateKeys, rotateKeys } from '../src/infrastructure/keys.ts';
import { openDatabase, SqliteAuditLog } from '../src/infrastructure/sqlite.ts';
import { Ed25519Signer, sha256, systemClock } from '../src/infrastructure/system.ts';

const appRoot = resolve(import.meta.dirname, '..');
const shelterId = process.env['SHELTER'] ?? 'albergue-norte';
const dataDir = resolve(process.env['DATA_DIR'] ?? join(appRoot, '.data'), shelterId);
const rotation = await rotateKeys(dataDir, shelterId, new Date());
console.log(`${shelterId}: key ${rotation.fromKeyId} → ${rotation.toKeyId}`);
const dbFile = join(dataDir, 'shelter.db');
if (existsSync(dbFile)) {
  const db = openDatabase(dbFile);
  const keys = await loadOrCreateKeys(join(dataDir, 'key.json'));
  new AuditTrail(new SqliteAuditLog(db), systemClock, sha256, new Ed25519Signer(keys), shelterId).record({
    action: 'key.rotated',
    subject: `${rotation.fromKeyId} → ${rotation.toKeyId}`,
    actor: 'operator',
  });
  db.close();
}
console.log('Restart the place to sign with the new key. Desks that pinned the old key keep trusting it.');
