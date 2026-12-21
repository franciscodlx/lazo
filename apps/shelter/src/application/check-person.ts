import { assessQuery, rankCandidates } from '@lazo/match';
import {
  PROTOCOL,
  PersonQuerySchema,
  digestQuery,
  toDescriptor,
  type CheckAnswer,
  type CheckResult,
  type PersonQuery,
  type SignedEnvelope,
} from '@lazo/protocol';
import { fail, ok, type Result } from '../domain/result.ts';
import { disclosable } from '../domain/suggestions.ts';
import type { AnswerSigner, CandidateRefs, Clock, ResidentRepository, ShelterProfile } from './ports.ts';

/** At most this many people come back for one search: enough to cover duplicates, never a list. */
export const MAX_CANDIDATES = 2;

/**
 * A family (or their agent, on any site) asks whether the person they look for may be here.
 * The answer is signed and says nothing about anyone who did not agree to be findable: for them,
 * and for children, it is identical to "nobody here".
 */
export class CheckPerson {
  constructor(
    private readonly shelter: ShelterProfile,
    private readonly residents: ResidentRepository,
    private readonly refs: CandidateRefs,
    private readonly signer: AnswerSigner,
    private readonly clock: Clock,
  ) {}

  async execute(rawQuery: unknown): Promise<Result<SignedEnvelope<CheckAnswer>, 'invalid_query'>> {
    const parsed = PersonQuerySchema.safeParse(rawQuery);
    if (!parsed.success) return fail('invalid_query');
    const query = parsed.data;
    const now = this.clock.now();

    const answer: CheckAnswer = {
      protocol: PROTOCOL,
      shelterId: this.shelter.id,
      checkedAt: now.toISOString(),
      queryDigest: await digestQuery(query),
      result: this.resultFor(query, now),
    };
    return ok(await this.signer.sign(answer));
  }

  private resultFor(query: PersonQuery, now: Date): CheckResult {
    const descriptor = toDescriptor(query);
    const specific = assessQuery(descriptor);
    if (!specific.ok) return { status: 'refused', missing: specific.missing };

    const findable = disclosable(this.residents.all()).map((r) => ({ id: r.id, person: r.person }));
    const ranked = rankCandidates(descriptor, findable, MAX_CANDIDATES);
    if (ranked.length === 0) return { status: 'no_confirmed_match' };
    return {
      status: 'possible_match',
      candidates: ranked.map((candidate) => ({
        ref: this.refs.issue(candidate.id, now),
        band: candidate.band,
        reasons: candidate.reasons,
      })),
    };
  }
}
