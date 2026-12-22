import type {
  CandidateRefs,
  PublicFactsRepository,
  ResidentRepository,
  TracingRequestRepository,
} from '../application/ports.ts';
import type { PublicFacts } from '../domain/public-facts.ts';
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
