import type {
  CheckAnswer,
  CheckResult,
  PersonQuery,
  SignedEnvelope,
  TracingState,
  TracingStatus,
} from '@lazo/protocol';
import {
  checkAnswer,
  explainReasons,
  type AnswerCheck,
  type KeyTrust,
  type PinnedPlace,
} from '@lazo/web-kit';

/**
 * Asks every chosen place at once, by code, not by the model (ADR 0005: the runtime allows four
 * partner calls per message; a city can have fifty shelters). Each answer is trusted only if it
 * carries the place's pinned signature, names that place, and answers this exact question.
 */
export type PlaceOutcome =
  | { readonly kind: 'answered'; readonly result: CheckResult; readonly candidates: readonly CandidateView[] }
  | { readonly kind: 'untrusted'; readonly check: Exclude<AnswerCheck, 'ok'> }
  | { readonly kind: 'limited' }
  | { readonly kind: 'unreachable' };

export interface CandidateView {
  readonly ref: string;
  readonly band: 'strong' | 'possible';
  readonly why: string;
}

export interface PlaceResult {
  readonly place: PinnedPlace;
  readonly outcome: PlaceOutcome;
}

export interface SweepOptions {
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  /** Revoked keys and published rotations (ADR 0014). */
  readonly trust?: KeyTrust;
}

export async function sweep(
  query: PersonQuery,
  places: readonly PinnedPlace[],
  options: SweepOptions = {},
): Promise<PlaceResult[]> {
  return Promise.all(
    places.map(async (place) => ({ place, outcome: await askPlace(query, place, options) })),
  );
}

async function askPlace(
  query: PersonQuery,
  place: PinnedPlace,
  options: SweepOptions,
): Promise<PlaceOutcome> {
  const fetcher = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await fetcher(`${place.origin}/api/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(query),
      credentials: 'omit',
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });
  } catch {
    return { kind: 'unreachable' };
  }
  if (response.status === 429) return { kind: 'limited' };
  if (!response.ok) return { kind: 'unreachable' };
  let envelope: SignedEnvelope<CheckAnswer>;
  try {
    envelope = (await response.json()) as SignedEnvelope<CheckAnswer>;
  } catch {
    return { kind: 'untrusted', check: 'bad_signature' };
  }
  const check = await checkAnswer(place, envelope, query, options.trust);
  if (check !== 'ok') return { kind: 'untrusted', check };
  const result = envelope.payload.result;
  return {
    kind: 'answered',
    result,
    candidates:
      result.status === 'possible_match'
        ? result.candidates.map((c) => ({ ref: c.ref, band: c.band, why: explainReasons(c.reasons) }))
        : [],
  };
}

export interface SweepSummary {
  readonly asked: number;
  readonly possible: number;
  readonly strong: number;
  readonly noMatch: number;
  readonly unreachable: number;
  readonly untrusted: number;
  readonly refused: boolean;
}

export function summarize(results: readonly PlaceResult[]): SweepSummary {
  const answered = results.flatMap((r) => (r.outcome.kind === 'answered' ? [r.outcome] : []));
  return {
    asked: results.length,
    possible: answered.filter((o) => o.result.status === 'possible_match').length,
    strong: answered.filter((o) => o.candidates.some((c) => c.band === 'strong')).length,
    noMatch: answered.filter((o) => o.result.status === 'no_confirmed_match').length,
    unreachable: results.filter((r) => r.outcome.kind === 'unreachable' || r.outcome.kind === 'limited')
      .length,
    untrusted: results.filter((r) => r.outcome.kind === 'untrusted').length,
    refused: answered.some((o) => o.result.status === 'refused'),
  };
}

export type StatusOutcome =
  | {
      readonly kind: 'status';
      readonly state: TracingState;
      readonly reply?: string | undefined;
      readonly updatedAt: string;
    }
  | { readonly kind: 'unknown_code' }
  | { readonly kind: 'untrusted' }
  | { readonly kind: 'unreachable' };

/** Reads a request's state from the place that holds it, trusting only its pinned signature. */
export async function checkStatus(
  place: PinnedPlace,
  code: string,
  options: SweepOptions = {},
): Promise<StatusOutcome> {
  const fetcher = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await fetcher(`${place.origin}/api/status/${encodeURIComponent(code)}`, {
      credentials: 'omit',
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });
  } catch {
    return { kind: 'unreachable' };
  }
  if (response.status === 404) return { kind: 'unknown_code' };
  if (!response.ok) return { kind: 'unreachable' };
  try {
    const envelope = (await response.json()) as SignedEnvelope<TracingStatus>;
    if (
      (await checkAnswer(place, envelope, undefined, options.trust)) !== 'ok' ||
      envelope.payload.code !== code
    )
      return { kind: 'untrusted' };
    return {
      kind: 'status',
      state: envelope.payload.state,
      reply: envelope.payload.reply,
      updatedAt: envelope.payload.updatedAt,
    };
  } catch {
    return { kind: 'untrusted' };
  }
}
