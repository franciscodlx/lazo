import { rankCandidates, type MatchBand, type MatchReason } from '@lazo/match';
import { disclosureFor } from './disclosure.ts';
import type { Resident } from './resident.ts';
import { isOpen, type TracingRequest } from './tracing-request.ts';

/** A resident who may be the person a request looks for: shown to staff only, never to families. */
export interface Suggestion {
  readonly requestId: string;
  readonly residentId: string;
  readonly band: Exclude<MatchBand, 'none'>;
  readonly score: number;
  readonly reasons: readonly MatchReason[];
}

/** Residents staff could ask about one request, best first. Hidden and ruled-out residents never appear. */
export function suggestResidents(
  request: TracingRequest,
  residents: readonly Resident[],
  limit = 3,
): Suggestion[] {
  if (request.state !== 'waiting') return [];
  const askable = residents.filter(
    (resident) => disclosureFor(resident) !== 'never' && !request.ruledOut.includes(resident.id),
  );
  return rankCandidates(
    request.sought,
    askable.map((resident) => ({ id: resident.id, person: resident.person })),
    limit,
  ).map((ranked) => ({
    requestId: request.id,
    residentId: ranked.id,
    band: ranked.band,
    score: ranked.score,
    reasons: ranked.reasons,
  }));
}

/** Waiting requests a newly registered or corrected resident may answer: "someone is looking for you". */
export function requestsFor(resident: Resident, requests: readonly TracingRequest[]): Suggestion[] {
  if (disclosureFor(resident) === 'never') return [];
  return requests
    .filter(
      (request) => isOpen(request) && request.state === 'waiting' && !request.ruledOut.includes(resident.id),
    )
    .flatMap((request) => suggestResidents(request, [resident], 1))
    .sort((a, b) => b.score - a.score);
}

/** Residents a family's search may be told about (see `disclosureFor`). */
export function disclosable(residents: readonly Resident[]): Resident[] {
  return residents.filter((resident) => disclosureFor(resident) === 'disclose');
}
