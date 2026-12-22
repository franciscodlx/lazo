import type {
  CheckAnswer,
  PersonQuery,
  ShelterIdentity,
  SignedEnvelope,
  TracingStatus,
} from '@lazo/protocol';
import type { ShelterInfo } from '../../../src/application/shelter-info.ts';

export type { ShelterInfo };

export interface Seeker {
  readonly contact: string;
  readonly relationship: string;
  readonly message: string;
  /** Tell me by text message when there is news (ADR 0020). */
  readonly notifyBySms?: boolean;
  readonly lang?: 'en' | 'es';
}

/** How a family without data can check (ADR 0020): the light page, and texts when the place has them. */
export interface Channels {
  readonly lite: string;
  readonly sms: string | null;
}

export interface LeftRequest {
  readonly code: string;
  readonly status: SignedEnvelope<TracingStatus>;
}

/** A refusal or failure from the shelter's own server, with its error code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/**
 * The shelter's own API. Paths are absolute: the page, the actions and the bridge frame all run
 * on the shelter's origin.
 */
export const api = {
  info: () => call<ShelterInfo>('GET', '/api/info'),
  identity: () => call<ShelterIdentity>('GET', '/.well-known/lazo-shelter.json'),
  check: (query: PersonQuery) => call<SignedEnvelope<CheckAnswer>>('POST', '/api/check', query),
  leaveRequest: (query: PersonQuery, ref: string | undefined, seeker: Seeker) =>
    call<LeftRequest>('POST', '/api/requests', { query, ref, seeker }),
  channels: () => call<Channels>('GET', '/api/channels'),
  status: (code: string) =>
    call<SignedEnvelope<TracingStatus>>('GET', `/api/status/${encodeURIComponent(code)}`),
};

export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
    credentials: 'same-origin',
  });
  if (!response.ok) {
    const text = await response.text();
    let code = text;
    try {
      code = (JSON.parse(text) as { error?: string }).error ?? text;
    } catch {
      // plain-text refusal, such as a rate limit
    }
    throw new ApiError(response.status, code);
  }
  return (await response.json()) as T;
}
