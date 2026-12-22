import type { ShelterKind, SignedEnvelope } from '@lazo/protocol';
import type { PublicFacts } from '../domain/public-facts.ts';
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
}

export interface TracingRequestRepository {
  save(request: TracingRequest): void;
  get(id: string): TracingRequest | undefined;
  byCode(code: string): TracingRequest | undefined;
  /** Requests still waiting or being asked. */
  open(): TracingRequest[];
}

/**
 * Opaque, short-lived references to a resident, handed to a family instead of any identifier.
 * A reference only lets a family point staff to "the person your search found".
 */
export interface CandidateRefs {
  issue(residentId: string, now: Date): string;
  resolve(ref: string, now: Date): string | undefined;
}

export interface PublicFactsRepository {
  get(): PublicFacts;
  save(facts: PublicFacts): void;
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
