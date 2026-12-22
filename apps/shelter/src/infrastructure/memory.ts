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
import type { AuditRecord } from '../domain/audit.ts';
import type { PublicFacts } from '../domain/public-facts.ts';
import type { Lifecycle } from '../domain/retention.ts';
import type { Resident } from '../domain/resident.ts';
import { isOpen, type TracingRequest } from '../domain/tracing-request.ts';

export class MemoryResidents implements ResidentRepository {
  private readonly byId = new Map<string, Resident>();

  save(resident: Resident): void {
    this.byId.set(resident.id, resident);
  }

  get(id: string): Resident | undefined {
    return this.byId.get(id);
  }

  byClientId(clientId: string): Resident | undefined {
    return [...this.byId.values()].find((resident) => resident.clientId === clientId);
  }

  all(): Resident[] {
    return [...this.byId.values()];
  }

  remove(ids: readonly string[]): void {
    for (const id of ids) this.byId.delete(id);
  }
}

export class MemoryTracingRequests implements TracingRequestRepository {
  private readonly byId = new Map<string, TracingRequest>();

  save(request: TracingRequest): void {
    this.byId.set(request.id, request);
  }

  get(id: string): TracingRequest | undefined {
    return this.byId.get(id);
  }

  byCode(code: string): TracingRequest | undefined {
    return [...this.byId.values()].find((request) => request.code === code);
  }

  open(): TracingRequest[] {
    return [...this.byId.values()].filter(isOpen);
  }

  all(): TracingRequest[] {
    return [...this.byId.values()];
  }

  remove(ids: readonly string[]): void {
    for (const id of ids) this.byId.delete(id);
  }
}

/** References live for a day: long enough to leave a request, too short to track anyone. */
export const REF_TTL_MS = 24 * 60 * 60 * 1000;

export class MemoryCandidateRefs implements CandidateRefs {
  private readonly refs = new Map<string, { residentId: string; expiresAt: number }>();

  constructor(private readonly newToken: () => string) {}

  issue(residentId: string, now: Date): string {
    this.forgetExpired(now);
    const ref = this.newToken();
    this.refs.set(ref, { residentId, expiresAt: now.getTime() + REF_TTL_MS });
    return ref;
  }

  resolve(ref: string, now: Date): string | undefined {
    const entry = this.refs.get(ref);
    if (entry === undefined || entry.expiresAt <= now.getTime()) return undefined;
    return entry.residentId;
  }

  forget(residentIds: readonly string[]): void {
    const gone = new Set(residentIds);
    for (const [ref, entry] of this.refs) if (gone.has(entry.residentId)) this.refs.delete(ref);
  }

  private forgetExpired(now: Date): void {
    for (const [ref, entry] of this.refs) if (entry.expiresAt <= now.getTime()) this.refs.delete(ref);
  }
}

export class MemoryPublicFacts implements PublicFactsRepository {
  constructor(private facts: PublicFacts) {}

  get(): PublicFacts {
    return this.facts;
  }

  save(facts: PublicFacts): void {
    this.facts = facts;
  }
}

export class MemoryAuditLog implements AuditLog {
  private readonly records: AuditRecord[] = [];

  last(): AuditRecord | undefined {
    return this.records.at(-1);
  }

  extend(build: (last: AuditRecord | undefined) => AuditRecord): AuditRecord {
    const record = build(this.records.at(-1));
    this.records.push(record);
    return record;
  }

  all(): AuditRecord[] {
    return [...this.records];
  }

  recent(limit: number): AuditRecord[] {
    return this.records.slice(-limit).reverse();
  }
}

export class MemoryLifecycle implements LifecycleRepository {
  private closedAt: Date | undefined;

  get(): Lifecycle {
    return { closedAt: this.closedAt };
  }

  close(at: Date): void {
    this.closedAt ??= at;
  }
}

export class MemorySmsOutbox implements SmsOutbox {
  private readonly messages = new Map<string, OutgoingSms>();

  add(message: OutgoingSms): void {
    this.messages.set(message.id, message);
  }

  due(now: Date, limit: number): OutgoingSms[] {
    return [...this.messages.values()]
      .filter((m) => m.nextAt.getTime() <= now.getTime())
      .sort((a, b) => a.nextAt.getTime() - b.nextAt.getTime())
      .slice(0, limit);
  }

  remove(id: string): void {
    this.messages.delete(id);
  }

  retry(id: string, attempts: number, nextAt: Date): void {
    const message = this.messages.get(id);
    if (message !== undefined) this.messages.set(id, { ...message, attempts, nextAt });
  }

  forget(requestIds: readonly string[]): void {
    for (const [id, message] of this.messages)
      if (requestIds.includes(message.requestId)) this.messages.delete(id);
  }

  size(): number {
    return this.messages.size;
  }
}
