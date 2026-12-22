import type { PersonDescriptor } from '@lazo/match';
import type { TracingState } from '@lazo/protocol';
import { fail, ok, type Result } from './result.ts';
import { phoneFrom } from './sms.ts';

/**
 * A family's request to be put in touch with someone, kept by the shelter.
 *
 *   waiting ──ask──▶ asking ──person answers──▶ connected | safe_only | declined
 *      ▲                │
 *      └──"not them"────┘          any open state ──close──▶ closed
 *
 * The seeker's contact is typed by the family in the shelter's own window and is only ever shown
 * to shelter staff: no agent, model or other site sees it.
 */
export type RequestState = 'waiting' | 'asking' | 'connected' | 'safe_only' | 'declined' | 'closed';

export interface Seeker {
  /** How to reach the family: a phone, an email, "at the church on 5th street". */
  readonly contact: string;
  /** Relationship to the person sought, in the family's words: "son", "neighbour". */
  readonly relationship: string;
  /** A short message for the person, read to them by staff. */
  readonly message: string;
  /** The family asked to be told by text message when there is news (ADR 0020). */
  readonly notifyBySms?: boolean | undefined;
  /** The language they used, for those texts. */
  readonly lang?: 'en' | 'es' | undefined;
}

export interface TracingRequest {
  readonly id: string;
  readonly code: string;
  readonly sought: PersonDescriptor;
  readonly seeker: Seeker;
  readonly state: RequestState;
  /** The resident staff are asking, while `asking`, and who answered, after. */
  readonly residentId?: string | undefined;
  /** A resident the family's search pointed to, as a hint for staff. */
  readonly suggestedResidentId?: string | undefined;
  /** Residents who said they are not the person sought: not suggested again. */
  readonly ruledOut: readonly string[];
  /** What the person chose to share, when connected. */
  readonly reply?: string | undefined;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export type RequestError =
  | 'contact_required'
  | 'contact_too_long'
  | 'relationship_too_long'
  | 'message_too_long'
  | 'sms_needs_phone'
  | 'reply_required'
  | 'reply_too_long'
  | 'not_waiting'
  | 'not_asking';

export const LIMITS = { contact: 120, relationship: 40, message: 280, reply: 280 } as const;

export interface NewRequest {
  readonly id: string;
  readonly code: string;
  readonly sought: PersonDescriptor;
  readonly seeker: Seeker;
  readonly suggestedResidentId?: string | undefined;
  readonly now: Date;
}

export function openRequest(input: NewRequest): Result<TracingRequest, RequestError> {
  const seeker: Seeker = {
    contact: input.seeker.contact.trim(),
    relationship: input.seeker.relationship.trim(),
    message: input.seeker.message.trim(),
    notifyBySms: input.seeker.notifyBySms === true ? true : undefined,
    lang: input.seeker.lang,
  };
  if (seeker.contact.length === 0) return fail('contact_required');
  if (seeker.contact.length > LIMITS.contact) return fail('contact_too_long');
  if (seeker.relationship.length > LIMITS.relationship) return fail('relationship_too_long');
  if (seeker.message.length > LIMITS.message) return fail('message_too_long');
  if (seeker.notifyBySms === true && phoneFrom(seeker.contact) === undefined) return fail('sms_needs_phone');
  return ok({
    id: input.id,
    code: input.code,
    sought: input.sought,
    seeker,
    state: 'waiting',
    suggestedResidentId: input.suggestedResidentId,
    ruledOut: [],
    createdAt: input.now,
    updatedAt: input.now,
  });
}

/** Staff start asking a resident whether they are the person sought. */
export function askResident(
  request: TracingRequest,
  residentId: string,
  now: Date,
): Result<TracingRequest, RequestError> {
  if (request.state !== 'waiting') return fail('not_waiting');
  return ok({ ...request, state: 'asking', residentId, updatedAt: now });
}

/**
 * What the resident said, recorded by staff:
 * - connect: share `reply` with the family (a phone, a message, where to meet);
 * - safe_only: tell the family only that they are safe;
 * - decline: tell the family nothing (they see the request as closed);
 * - not_them: the resident is not the person sought; the request waits for someone else.
 */
export type Answer =
  | { readonly kind: 'connect'; readonly reply: string }
  | { readonly kind: 'safe_only' }
  | { readonly kind: 'decline' }
  | { readonly kind: 'not_them' };

export function recordAnswer(
  request: TracingRequest,
  answer: Answer,
  now: Date,
): Result<TracingRequest, RequestError> {
  if (request.state !== 'asking') return fail('not_asking');
  switch (answer.kind) {
    case 'connect': {
      const reply = answer.reply.trim();
      if (reply.length === 0) return fail('reply_required');
      if (reply.length > LIMITS.reply) return fail('reply_too_long');
      return ok({ ...request, state: 'connected', reply, updatedAt: now });
    }
    case 'safe_only':
      return ok({ ...request, state: 'safe_only', updatedAt: now });
    case 'decline':
      return ok({ ...request, state: 'declined', updatedAt: now });
    case 'not_them': {
      const ruledOut =
        request.residentId === undefined ? request.ruledOut : [...request.ruledOut, request.residentId];
      return ok({ ...request, state: 'waiting', residentId: undefined, ruledOut, updatedAt: now });
    }
  }
}

/** Closes an open request (withdrawn, duplicate, expired). Answered requests stay as they are. */
export function closeRequest(request: TracingRequest, now: Date): TracingRequest {
  return isOpen(request) ? { ...request, state: 'closed', updatedAt: now } : request;
}

export function isOpen(request: TracingRequest): boolean {
  return request.state === 'waiting' || request.state === 'asking';
}

/** What the family may see. See `TracingState` in the protocol for why this is coarse. */
export function publicState(state: RequestState): TracingState {
  switch (state) {
    case 'waiting':
    case 'asking':
      return 'waiting';
    case 'connected':
      return 'reply';
    case 'safe_only':
      return 'safe';
    case 'declined':
    case 'closed':
      return 'closed';
  }
}
