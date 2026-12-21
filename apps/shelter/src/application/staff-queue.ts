import { disclosureFor } from '../domain/disclosure.ts';
import { fail, ok, type Result } from '../domain/result.ts';
import type { Resident } from '../domain/resident.ts';
import { suggestResidents, type Suggestion } from '../domain/suggestions.ts';
import {
  askResident,
  closeRequest,
  recordAnswer,
  type Answer,
  type RequestError,
  type TracingRequest,
} from '../domain/tracing-request.ts';
import type { Clock, ResidentRepository, TracingRequestRepository } from './ports.ts';

export interface QueueItem {
  readonly request: TracingRequest;
  /** Residents who may be the person sought, best first. The family's own pick comes first. */
  readonly suggestions: readonly Suggestion[];
}

/** What staff see: every open request, with whom to ask. Oldest first: nobody waits forever. */
export class ListOpenRequests {
  constructor(
    private readonly requests: TracingRequestRepository,
    private readonly residents: ResidentRepository,
  ) {}

  execute(): QueueItem[] {
    const residents = this.residents.all();
    return this.requests
      .open()
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((request) => ({
        request,
        suggestions: withFamilyPickFirst(request, suggestResidents(request, residents)),
      }));
  }
}

function withFamilyPickFirst(request: TracingRequest, suggestions: Suggestion[]): Suggestion[] {
  const pick = request.suggestedResidentId;
  if (pick === undefined) return suggestions;
  const picked = suggestions.find((s) => s.residentId === pick);
  return picked === undefined ? suggestions : [picked, ...suggestions.filter((s) => s !== picked)];
}

export type AskError = RequestError | 'request_not_found' | 'resident_not_found' | 'resident_hidden';

/** Staff go to a resident: "someone is looking for you". */
export class AskResidentAboutRequest {
  constructor(
    private readonly requests: TracingRequestRepository,
    private readonly residents: ResidentRepository,
    private readonly clock: Clock,
  ) {}

  execute(requestId: string, residentId: string): Result<TracingRequest, AskError> {
    const request = this.requests.get(requestId);
    if (request === undefined) return fail('request_not_found');
    const resident: Resident | undefined = this.residents.get(residentId);
    if (resident === undefined) return fail('resident_not_found');
    if (disclosureFor(resident) === 'never') return fail('resident_hidden');
    const asked = askResident(request, residentId, this.clock.now());
    if (asked.ok) this.requests.save(asked.value);
    return asked;
  }
}

/** Staff record the resident's own answer. */
export class RecordResidentAnswer {
  constructor(
    private readonly requests: TracingRequestRepository,
    private readonly clock: Clock,
  ) {}

  execute(requestId: string, answer: Answer): Result<TracingRequest, RequestError | 'request_not_found'> {
    const request = this.requests.get(requestId);
    if (request === undefined) return fail('request_not_found');
    const answered = recordAnswer(request, answer, this.clock.now());
    if (answered.ok) this.requests.save(answered.value);
    return answered;
  }
}

/** Staff close a request that is withdrawn, a duplicate or too old. */
export class CloseTracingRequest {
  constructor(
    private readonly requests: TracingRequestRepository,
    private readonly clock: Clock,
  ) {}

  execute(requestId: string): Result<TracingRequest, 'request_not_found'> {
    const request = this.requests.get(requestId);
    if (request === undefined) return fail('request_not_found');
    const closed = closeRequest(request, this.clock.now());
    this.requests.save(closed);
    return ok(closed);
  }
}
