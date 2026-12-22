import { assessQuery } from '@lazo/match';
import {
  PROTOCOL,
  PersonQuerySchema,
  normalizeTracingCode,
  toDescriptor,
  tracingCodeFrom,
  type SignedEnvelope,
  type TracingStatus,
} from '@lazo/protocol';
import { fail, ok, type Result } from '../domain/result.ts';
import {
  openRequest,
  publicState,
  type RequestError,
  type Seeker,
  type TracingRequest,
} from '../domain/tracing-request.ts';
import type {
  AnswerSigner,
  CandidateRefs,
  Clock,
  IdGenerator,
  LifecycleRepository,
  RandomSource,
  ShelterProfile,
  TracingRequestRepository,
} from './ports.ts';

export interface LeaveRequestInput {
  /** The person sought, as the family's search described them. */
  readonly query: unknown;
  /** The reference a check returned, if the family is answering a possible match. */
  readonly ref?: string | undefined;
  readonly seeker: Seeker;
}

export type LeaveRequestError = 'invalid_query' | 'query_too_vague' | 'place_closed' | RequestError;

export interface LeftRequest {
  readonly code: string;
  readonly status: SignedEnvelope<TracingStatus>;
}

/**
 * A family leaves a request with this shelter, from the shelter's own window: their contact never
 * passes through an agent. Works with or without a match: if the person is here but chose to be
 * asked first, or arrives next week, staff will find the request waiting for them.
 */
export class LeaveTracingRequest {
  constructor(
    private readonly shelter: ShelterProfile,
    private readonly requests: TracingRequestRepository,
    private readonly refs: CandidateRefs,
    private readonly ids: IdGenerator,
    private readonly random: RandomSource,
    private readonly signer: AnswerSigner,
    private readonly clock: Clock,
    /** Once staff close the emergency, the place takes no new requests (ADR 0014). */
    private readonly lifecycle?: LifecycleRepository,
  ) {}

  async execute(input: LeaveRequestInput): Promise<Result<LeftRequest, LeaveRequestError>> {
    if (this.lifecycle?.get().closedAt !== undefined) return fail('place_closed');
    const parsed = PersonQuerySchema.safeParse(input.query);
    if (!parsed.success) return fail('invalid_query');
    const sought = toDescriptor(parsed.data);
    if (!assessQuery(sought).ok) return fail('query_too_vague');

    const now = this.clock.now();
    const opened = openRequest({
      id: this.ids.next(),
      code: this.uniqueCode(),
      sought,
      seeker: input.seeker,
      suggestedResidentId: input.ref === undefined ? undefined : this.refs.resolve(input.ref, now),
      now,
    });
    if (!opened.ok) return opened;

    this.requests.save(opened.value);
    return ok({ code: opened.value.code, status: await signStatus(this.shelter, this.signer, opened.value) });
  }

  private uniqueCode(): string {
    for (;;) {
      const code = tracingCodeFrom(this.random.bytes(8));
      if (this.requests.byCode(code) === undefined) return code;
    }
  }
}

/** A family checks on a request by its code. */
export class GetTracingStatus {
  constructor(
    private readonly shelter: ShelterProfile,
    private readonly requests: TracingRequestRepository,
    private readonly signer: AnswerSigner,
  ) {}

  async execute(
    codeInput: string,
  ): Promise<Result<SignedEnvelope<TracingStatus>, 'invalid_code' | 'not_found'>> {
    const code = normalizeTracingCode(codeInput);
    if (code === undefined) return fail('invalid_code');
    const request = this.requests.byCode(code);
    if (request === undefined) return fail('not_found');
    return ok(await signStatus(this.shelter, this.signer, request));
  }
}

function signStatus(
  shelter: ShelterProfile,
  signer: AnswerSigner,
  request: TracingRequest,
): Promise<SignedEnvelope<TracingStatus>> {
  const state = publicState(request.state);
  return signer.sign<TracingStatus>({
    protocol: PROTOCOL,
    shelterId: shelter.id,
    code: request.code,
    state,
    updatedAt: request.updatedAt.toISOString(),
    reply: state === 'reply' ? request.reply : undefined,
  });
}
