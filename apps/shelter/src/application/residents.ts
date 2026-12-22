import type { PersonDescriptor } from '@lazo/match';
import { fail, ok, type Result } from '../domain/result.ts';
import {
  correctResident,
  recordPresence,
  registerResident,
  type Findability,
  type Presence,
  type Resident,
  type ResidentError,
} from '../domain/resident.ts';
import { requestsFor, type Suggestion } from '../domain/suggestions.ts';
import type { Clock, IdGenerator, ResidentRepository, TracingRequestRepository } from './ports.ts';

export interface ResidentInput {
  readonly person: PersonDescriptor;
  readonly findability: Findability;
  /** Set by devices that queue registrations offline: the same id registers only once. */
  readonly clientId?: string | undefined;
}

export interface RegisteredResident {
  readonly resident: Resident;
  /** Families already looking for someone like this person: staff should ask them. */
  readonly lookingForThem: readonly Suggestion[];
}

/** Staff register a person at intake (from a form, a photo of a paper list, or by voice). */
export class RegisterResident {
  constructor(
    private readonly residents: ResidentRepository,
    private readonly requests: TracingRequestRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: ResidentInput): Result<RegisteredResident, ResidentError> {
    const already = input.clientId === undefined ? undefined : this.residents.byClientId(input.clientId);
    if (already !== undefined) {
      return ok({ resident: already, lookingForThem: requestsFor(already, this.requests.open()) });
    }
    const registered = registerResident(this.ids.next(), input.person, input.findability, this.clock.now());
    if (!registered.ok) return registered;
    const resident = { ...registered.value, clientId: input.clientId };
    this.residents.save(resident);
    return ok({ resident, lookingForThem: requestsFor(resident, this.requests.open()) });
  }
}

/** Staff fix a name, an age or the person's choice about being found. */
export class CorrectResident {
  constructor(
    private readonly residents: ResidentRepository,
    private readonly requests: TracingRequestRepository,
    private readonly clock: Clock,
  ) {}

  execute(id: string, input: ResidentInput): Result<RegisteredResident, ResidentError | 'not_found'> {
    const resident = this.residents.get(id);
    if (resident === undefined) return fail('not_found');
    const corrected = correctResident(resident, input.person, input.findability, this.clock.now());
    if (!corrected.ok) return corrected;
    this.residents.save(corrected.value);
    return ok({
      resident: corrected.value,
      lookingForThem: requestsFor(corrected.value, this.requests.open()),
    });
  }
}

/** Staff record that a person left or was transferred. They stay matchable for relayed requests. */
export class RecordPresence {
  constructor(
    private readonly residents: ResidentRepository,
    private readonly clock: Clock,
  ) {}

  execute(id: string, presence: Presence): Result<Resident, 'not_found'> {
    const resident = this.residents.get(id);
    if (resident === undefined) return fail('not_found');
    const updated = recordPresence(resident, presence, this.clock.now());
    this.residents.save(updated);
    return ok(updated);
  }
}

/** Staff see everyone registered, newest first. */
export class ListResidents {
  constructor(private readonly residents: ResidentRepository) {}

  execute(): Resident[] {
    return this.residents.all().sort((a, b) => b.registeredAt.getTime() - a.registeredAt.getTime());
  }
}
