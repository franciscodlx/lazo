/**
 * The staff audit log (ADR 0014): every change staff make, in order, each entry carrying the hash of
 * the one before. Rewriting or deleting an old entry breaks every hash after it. Entries never hold
 * names or contacts: an action, an opaque id and which staff session did it.
 */

export const AUDIT_ACTIONS = [
  'staff.signed_in',
  'staff.sign_in_failed',
  'staff.signed_out',
  'resident.registered',
  'resident.corrected',
  'resident.presence_changed',
  'request.asked',
  'request.answered',
  'request.closed',
  'facts.updated',
  'intake.read',
  'emergency.closed',
  'data.purged',
  'key.rotated',
  'sms.answered',
  'sms.sent',
  'sms.failed',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditEvent {
  readonly action: AuditAction;
  /** An opaque id or a count, never a name. */
  readonly subject?: string | undefined;
  /** A short fingerprint of the staff session, never the session token. */
  readonly actor?: string | undefined;
}

export interface AuditRecord extends AuditEvent {
  readonly seq: number;
  readonly at: string;
  readonly prev: string;
  readonly hash: string;
}

/** The "previous hash" of the first entry. */
export const AUDIT_GENESIS = 'lazo-audit/1';

export type Hash = (text: string) => string;

/** The exact text an entry's hash covers: fixed field order, absent fields as empty. */
export function auditText(entry: Omit<AuditRecord, 'hash'>): string {
  return [entry.seq, entry.at, entry.action, entry.subject ?? '', entry.actor ?? '', entry.prev].join('\n');
}

export function nextRecord(
  last: AuditRecord | undefined,
  event: AuditEvent,
  at: Date,
  hash: Hash,
): AuditRecord {
  const body = {
    seq: (last?.seq ?? 0) + 1,
    at: at.toISOString(),
    action: event.action,
    subject: event.subject,
    actor: event.actor,
    prev: last?.hash ?? AUDIT_GENESIS,
  };
  return { ...body, hash: hash(auditText(body)) };
}

export type ChainCheck =
  | { readonly intact: true; readonly length: number; readonly head?: string | undefined }
  | { readonly intact: false; readonly brokenAt: number };

/** Re-computes every hash from the first entry; the first mismatch is where history was changed. */
export function verifyChain(records: readonly AuditRecord[], hash: Hash): ChainCheck {
  let prev = AUDIT_GENESIS;
  let seq = 0;
  for (const record of records) {
    seq++;
    if (record.seq !== seq || record.prev !== prev) return { intact: false, brokenAt: seq };
    const { hash: stored, ...body } = record;
    if (hash(auditText(body)) !== stored) return { intact: false, brokenAt: seq };
    prev = stored;
  }
  return { intact: true, length: records.length, head: records.at(-1)?.hash };
}
