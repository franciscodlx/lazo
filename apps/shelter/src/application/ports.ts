import type { ShelterKind, SignedEnvelope } from '@lazo/protocol';
import type { AuditRecord } from '../domain/audit.ts';
import type { PublicFacts } from '../domain/public-facts.ts';
import type { Lifecycle } from '../domain/retention.ts';
import type { Resident } from '../domain/resident.ts';
import type { TracingRequest } from '../domain/tracing-request.ts';

/** Who this site is. Public: it is also published at /.well-known/lazo-shelter.json. */
export interface ShelterProfile {
  readonly id: string;
  readonly name: string;
  readonly kind: ShelterKind;
  readonly locality: string;
  readonly operator: string;
}

export interface ResidentRepository {
  save(resident: Resident): void;
  get(id: string): Resident | undefined;
  byClientId(clientId: string): Resident | undefined;
  all(): Resident[];
  /** Deletes these people, and the device ids that registered them (ADR 0014). */
  remove(ids: readonly string[]): void;
}

export interface TracingRequestRepository {
  save(request: TracingRequest): void;
  get(id: string): TracingRequest | undefined;
  byCode(code: string): TracingRequest | undefined;
  /** Requests still waiting or being asked. */
  open(): TracingRequest[];
  all(): TracingRequest[];
  remove(ids: readonly string[]): void;
}

/**
 * Opaque, short-lived references to a resident, handed to a family instead of any identifier.
 * A reference only lets a family point staff to "the person your search found".
 */
export interface CandidateRefs {
  issue(residentId: string, now: Date): string;
  resolve(ref: string, now: Date): string | undefined;
  /** Drops every reference to these people (they were deleted). */
  forget(residentIds: readonly string[]): void;
}

export interface PublicFactsRepository {
  get(): PublicFacts;
  save(facts: PublicFacts): void;
}

/** The staff audit log, append-only (ADR 0014). Hashing is the caller's job. */
export interface AuditLog {
  last(): AuditRecord | undefined;
  /** Builds the next record from the last one and stores it, atomically (no two get one seq). */
  extend(build: (last: AuditRecord | undefined) => AuditRecord): AuditRecord;
  all(): AuditRecord[];
  recent(limit: number): AuditRecord[];
}

/** Whether staff closed this emergency, and when (ADR 0014). */
export interface LifecycleRepository {
  get(): Lifecycle;
  close(at: Date): void;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

export interface RandomSource {
  bytes(count: number): Uint8Array;
}

/** Signs every answer this shelter gives with its Ed25519 key. */
export interface AnswerSigner {
  sign<T>(payload: T): Promise<SignedEnvelope<T>>;
}

/** Sends one text message (ADR 0020): Twilio in production, a simulator in development. */
export interface SmsSender {
  readonly name: string;
  send(to: string, body: string): Promise<void>;
}

/** A text waiting to go out. Deleted once sent or given up: phone numbers are not kept. */
export interface OutgoingSms {
  readonly id: string;
  /** The request it is about: an opaque id, for the audit log. */
  readonly requestId: string;
  readonly to: string;
  readonly body: string;
  readonly attempts: number;
  readonly nextAt: Date;
}

export interface SmsOutbox {
  add(message: OutgoingSms): void;
  due(now: Date, limit: number): OutgoingSms[];
  /** Sent or given up: the row, with its number, is deleted. */
  remove(id: string): void;
  retry(id: string, attempts: number, nextAt: Date): void;
  /** Drops what is queued for these requests (retention deletes them). */
  forget(requestIds: readonly string[]): void;
  size(): number;
}
