import Database from 'better-sqlite3';
import type { PersonDescriptor } from '@lazo/match';
import type {
  AuditLog,
  CandidateRefs,
  LifecycleRepository,
  PublicFactsRepository,
  OutgoingSms,
  ResidentRepository,
  SmsOutbox,
  TracingRequestRepository,
} from '../application/ports.ts';
import type { AuditAction, AuditRecord } from '../domain/audit.ts';
import type { PublicFacts } from '../domain/public-facts.ts';
import type { Lifecycle } from '../domain/retention.ts';
import type { Findability, Presence, Resident } from '../domain/resident.ts';
import type { RequestState, TracingRequest } from '../domain/tracing-request.ts';
import { REF_TTL_MS } from './memory.ts';

/**
 * One SQLite file per shelter. Records are small and few (hundreds to a few thousand people), so
 * people are stored as JSON next to the columns queries need, and matching runs in memory.
 */
export function openDatabase(file: string): Database.Database {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS residents (
      id TEXT PRIMARY KEY,
      person TEXT NOT NULL,
      findability TEXT NOT NULL,
      presence TEXT NOT NULL,
      registered_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS resident_client_ids (
      client_id TEXT PRIMARY KEY,
      resident_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tracing_requests (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      sought TEXT NOT NULL,
      seeker TEXT NOT NULL,
      state TEXT NOT NULL,
      resident_id TEXT,
      suggested_resident_id TEXT,
      ruled_out TEXT NOT NULL,
      reply TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tracing_requests_state ON tracing_requests(state);
    CREATE TABLE IF NOT EXISTS candidate_refs (
      ref TEXT PRIMARY KEY,
      resident_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS public_facts (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      facts TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      seq INTEGER PRIMARY KEY,
      at TEXT NOT NULL,
      action TEXT NOT NULL,
      subject TEXT,
      actor TEXT,
      prev TEXT NOT NULL,
      hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS lifecycle (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      closed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sms_outbox (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL,
      to_number TEXT NOT NULL,
      body TEXT NOT NULL,
      attempts INTEGER NOT NULL,
      next_at TEXT NOT NULL
    );
  `);
  return db;
}

interface ResidentRow {
  id: string;
  person: string;
  findability: string;
  presence: string;
  registered_at: string;
  updated_at: string;
}

export class SqliteResidents implements ResidentRepository {
  constructor(private readonly db: Database.Database) {}

  save(r: Resident): void {
    if (r.clientId !== undefined) {
      this.db
        .prepare('INSERT OR IGNORE INTO resident_client_ids (client_id, resident_id) VALUES (?, ?)')
        .run(r.clientId, r.id);
    }
    this.db
      .prepare(
        `INSERT INTO residents (id, person, findability, presence, registered_at, updated_at)
         VALUES (@id, @person, @findability, @presence, @registeredAt, @updatedAt)
         ON CONFLICT(id) DO UPDATE SET person = excluded.person, findability = excluded.findability,
           presence = excluded.presence, updated_at = excluded.updated_at`,
      )
      .run({
        id: r.id,
        person: JSON.stringify(r.person),
        findability: r.findability,
        presence: r.presence,
        registeredAt: r.registeredAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      });
  }

  get(id: string): Resident | undefined {
    const row = this.db.prepare('SELECT * FROM residents WHERE id = ?').get(id) as ResidentRow | undefined;
    return row === undefined ? undefined : toResident(row);
  }

  byClientId(clientId: string): Resident | undefined {
    const row = this.db
      .prepare('SELECT resident_id FROM resident_client_ids WHERE client_id = ?')
      .get(clientId) as { resident_id: string } | undefined;
    return row === undefined ? undefined : this.get(row.resident_id);
  }

  all(): Resident[] {
    return (this.db.prepare('SELECT * FROM residents').all() as ResidentRow[]).map(toResident);
  }

  remove(ids: readonly string[]): void {
    const person = this.db.prepare('DELETE FROM residents WHERE id = ?');
    const device = this.db.prepare('DELETE FROM resident_client_ids WHERE resident_id = ?');
    this.db.transaction(() => {
      for (const id of ids) {
        person.run(id);
        device.run(id);
      }
    })();
  }
}

function toResident(row: ResidentRow): Resident {
  return {
    id: row.id,
    person: JSON.parse(row.person) as PersonDescriptor,
    findability: row.findability as Findability,
    presence: row.presence as Presence,
    registeredAt: new Date(row.registered_at),
    updatedAt: new Date(row.updated_at),
  };
}

interface RequestRow {
  id: string;
  code: string;
  sought: string;
  seeker: string;
  state: string;
  resident_id: string | null;
  suggested_resident_id: string | null;
  ruled_out: string;
  reply: string | null;
  created_at: string;
  updated_at: string;
}

export class SqliteTracingRequests implements TracingRequestRepository {
  constructor(private readonly db: Database.Database) {}

  save(q: TracingRequest): void {
    this.db
      .prepare(
        `INSERT INTO tracing_requests
           (id, code, sought, seeker, state, resident_id, suggested_resident_id, ruled_out, reply, created_at, updated_at)
         VALUES (@id, @code, @sought, @seeker, @state, @residentId, @suggested, @ruledOut, @reply, @createdAt, @updatedAt)
         ON CONFLICT(id) DO UPDATE SET state = excluded.state, resident_id = excluded.resident_id,
           ruled_out = excluded.ruled_out, reply = excluded.reply, updated_at = excluded.updated_at`,
      )
      .run({
        id: q.id,
        code: q.code,
        sought: JSON.stringify(q.sought),
        seeker: JSON.stringify(q.seeker),
        state: q.state,
        residentId: q.residentId ?? null,
        suggested: q.suggestedResidentId ?? null,
        ruledOut: JSON.stringify(q.ruledOut),
        reply: q.reply ?? null,
        createdAt: q.createdAt.toISOString(),
        updatedAt: q.updatedAt.toISOString(),
      });
  }

  get(id: string): TracingRequest | undefined {
    return this.one('SELECT * FROM tracing_requests WHERE id = ?', id);
  }

  byCode(code: string): TracingRequest | undefined {
    return this.one('SELECT * FROM tracing_requests WHERE code = ?', code);
  }

  open(): TracingRequest[] {
    const rows = this.db
      .prepare(`SELECT * FROM tracing_requests WHERE state IN ('waiting', 'asking')`)
      .all() as RequestRow[];
    return rows.map(toRequest);
  }

  all(): TracingRequest[] {
    return (this.db.prepare('SELECT * FROM tracing_requests').all() as RequestRow[]).map(toRequest);
  }

  remove(ids: readonly string[]): void {
    const drop = this.db.prepare('DELETE FROM tracing_requests WHERE id = ?');
    this.db.transaction(() => {
      for (const id of ids) drop.run(id);
    })();
  }

  private one(sql: string, value: string): TracingRequest | undefined {
    const row = this.db.prepare(sql).get(value) as RequestRow | undefined;
    return row === undefined ? undefined : toRequest(row);
  }
}

function toRequest(row: RequestRow): TracingRequest {
  return {
    id: row.id,
    code: row.code,
    sought: JSON.parse(row.sought) as PersonDescriptor,
    seeker: JSON.parse(row.seeker) as TracingRequest['seeker'],
    state: row.state as RequestState,
    residentId: row.resident_id ?? undefined,
    suggestedResidentId: row.suggested_resident_id ?? undefined,
    ruledOut: JSON.parse(row.ruled_out) as string[],
    reply: row.reply ?? undefined,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

export class SqliteCandidateRefs implements CandidateRefs {
  constructor(
    private readonly db: Database.Database,
    private readonly newToken: () => string,
  ) {}

  issue(residentId: string, now: Date): string {
    this.db.prepare('DELETE FROM candidate_refs WHERE expires_at <= ?').run(now.getTime());
    const ref = this.newToken();
    this.db
      .prepare('INSERT INTO candidate_refs (ref, resident_id, expires_at) VALUES (?, ?, ?)')
      .run(ref, residentId, now.getTime() + REF_TTL_MS);
    return ref;
  }

  resolve(ref: string, now: Date): string | undefined {
    const row = this.db
      .prepare('SELECT resident_id FROM candidate_refs WHERE ref = ? AND expires_at > ?')
      .get(ref, now.getTime()) as { resident_id: string } | undefined;
    return row?.resident_id;
  }

  forget(residentIds: readonly string[]): void {
    const drop = this.db.prepare('DELETE FROM candidate_refs WHERE resident_id = ?');
    for (const id of residentIds) drop.run(id);
  }
}
export class SqlitePublicFacts implements PublicFactsRepository {
  constructor(
    private readonly db: Database.Database,
    private readonly initial: PublicFacts,
  ) {}

  get(): PublicFacts {
    const row = this.db.prepare('SELECT facts FROM public_facts WHERE id = 1').get() as
      { facts: string } | undefined;
    if (row === undefined) return this.initial;
    const stored = JSON.parse(row.facts) as Omit<PublicFacts, 'updatedAt'> & { updatedAt: string };
    return { ...stored, updatedAt: new Date(stored.updatedAt) };
  }

  save(facts: PublicFacts): void {
    this.db
      .prepare(
        'INSERT INTO public_facts (id, facts) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET facts = excluded.facts',
      )
      .run(JSON.stringify({ ...facts, updatedAt: facts.updatedAt.toISOString() }));
  }
}

interface AuditRow {
  seq: number;
  at: string;
  action: string;
  subject: string | null;
  actor: string | null;
  prev: string;
  hash: string;
}

const toAudit = (row: AuditRow): AuditRecord => ({
  seq: row.seq,
  at: row.at,
  action: row.action as AuditAction,
  subject: row.subject ?? undefined,
  actor: row.actor ?? undefined,
  prev: row.prev,
  hash: row.hash,
});

/** Append-only by use: this class offers no update or delete (ADR 0014). */
export class SqliteAuditLog implements AuditLog {
  constructor(private readonly db: Database.Database) {}

  last(): AuditRecord | undefined {
    const row = this.db.prepare('SELECT * FROM audit_log ORDER BY seq DESC LIMIT 1').get() as
      AuditRow | undefined;
    return row === undefined ? undefined : toAudit(row);
  }

  extend(build: (last: AuditRecord | undefined) => AuditRecord): AuditRecord {
    const insert = this.db.prepare(
      'INSERT INTO audit_log (seq, at, action, subject, actor, prev, hash) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    // IMMEDIATE: the write lock is taken before reading the last entry, so another process (the
    // key rotation command) cannot append between the read and the insert.
    return this.db
      .transaction(() => {
        const r = build(this.last());
        insert.run(r.seq, r.at, r.action, r.subject ?? null, r.actor ?? null, r.prev, r.hash);
        return r;
      })
      .immediate();
  }

  all(): AuditRecord[] {
    return (this.db.prepare('SELECT * FROM audit_log ORDER BY seq').all() as AuditRow[]).map(toAudit);
  }

  recent(limit: number): AuditRecord[] {
    return (
      this.db.prepare('SELECT * FROM audit_log ORDER BY seq DESC LIMIT ?').all(limit) as AuditRow[]
    ).map(toAudit);
  }
}

export class SqliteLifecycle implements LifecycleRepository {
  constructor(private readonly db: Database.Database) {}

  get(): Lifecycle {
    const row = this.db.prepare('SELECT closed_at FROM lifecycle WHERE id = 1').get() as
      { closed_at: string | null } | undefined;
    const closedAt = row?.closed_at;
    return { closedAt: closedAt === undefined || closedAt === null ? undefined : new Date(closedAt) };
  }

  close(at: Date): void {
    this.db
      .prepare(
        'INSERT INTO lifecycle (id, closed_at) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET closed_at = COALESCE(closed_at, excluded.closed_at)',
      )
      .run(at.toISOString());
  }
}

interface OutboxRow {
  id: string;
  request_id: string;
  to_number: string;
  body: string;
  attempts: number;
  next_at: string;
}

/** Texts waiting to go out (ADR 0020). A row is deleted once sent or given up. */
export class SqliteSmsOutbox implements SmsOutbox {
  constructor(private readonly db: Database.Database) {}

  add(message: OutgoingSms): void {
    this.db
      .prepare(
        'INSERT INTO sms_outbox (id, request_id, to_number, body, attempts, next_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(
        message.id,
        message.requestId,
        message.to,
        message.body,
        message.attempts,
        message.nextAt.toISOString(),
      );
  }

  due(now: Date, limit: number): OutgoingSms[] {
    const rows = this.db
      .prepare('SELECT * FROM sms_outbox WHERE next_at <= ? ORDER BY next_at LIMIT ?')
      .all(now.toISOString(), limit) as OutboxRow[];
    return rows.map((row) => ({
      id: row.id,
      requestId: row.request_id,
      to: row.to_number,
      body: row.body,
      attempts: row.attempts,
      nextAt: new Date(row.next_at),
    }));
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM sms_outbox WHERE id = ?').run(id);
  }

  retry(id: string, attempts: number, nextAt: Date): void {
    this.db
      .prepare('UPDATE sms_outbox SET attempts = ?, next_at = ? WHERE id = ?')
      .run(attempts, nextAt.toISOString(), id);
  }

  forget(requestIds: readonly string[]): void {
    const drop = this.db.prepare('DELETE FROM sms_outbox WHERE request_id = ?');
    this.db.transaction(() => {
      for (const id of requestIds) drop.run(id);
    })();
  }

  size(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM sms_outbox').get() as { n: number }).n;
  }
}
