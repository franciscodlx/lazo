import { deleteAfter, purgePlan, type RetentionPolicy } from '../domain/retention.ts';
import { fail, ok, type Result } from '../domain/result.ts';
import type { AuditTrail } from './audit.ts';
import type {
  CandidateRefs,
  Clock,
  LifecycleRepository,
  ResidentRepository,
  SmsOutbox,
  TracingRequestRepository,
} from './ports.ts';

export interface Closing {
  readonly closedAt: string;
  readonly deleteAfter: string;
}

/** What the public sees once staff close the emergency, or undefined while it is open. */
export function closingOf(lifecycle: LifecycleRepository, policy: RetentionPolicy): Closing | undefined {
  const state = lifecycle.get();
  const end = deleteAfter(state, policy);
  return state.closedAt === undefined || end === undefined
    ? undefined
    : { closedAt: state.closedAt.toISOString(), deleteAfter: end.toISOString() };
}

/** Staff close the emergency: no new requests, everything deleted after the grace period. */
export class CloseEmergency {
  constructor(
    private readonly lifecycle: LifecycleRepository,
    private readonly policy: RetentionPolicy,
    private readonly clock: Clock,
  ) {}

  execute(): Result<Closing, 'already_closed'> {
    if (this.lifecycle.get().closedAt !== undefined) return fail('already_closed');
    this.lifecycle.close(this.clock.now());
    const closing = closingOf(this.lifecycle, this.policy);
    if (closing === undefined) throw new Error('closing: lifecycle did not keep the date');
    return ok(closing);
  }
}

export interface Purged {
  readonly residents: number;
  readonly requests: number;
  readonly everything: boolean;
}

/** Deletes what the retention rules say is no longer needed (run hourly, and at start). */
export class PurgeExpired {
  constructor(
    private readonly residents: ResidentRepository,
    private readonly requests: TracingRequestRepository,
    private readonly refs: CandidateRefs,
    private readonly lifecycle: LifecycleRepository,
    private readonly policy: RetentionPolicy,
    private readonly clock: Clock,
    private readonly audit: AuditTrail,
    /** Texts still queued for deleted requests go with them (ADR 0020). */
    private readonly outbox?: SmsOutbox,
  ) {}

  execute(): Purged {
    const plan = purgePlan(
      this.residents.all(),
      this.requests.all(),
      this.policy,
      this.lifecycle.get(),
      this.clock.now(),
    );
    if (plan.residentIds.length > 0) {
      this.refs.forget(plan.residentIds);
      this.residents.remove(plan.residentIds);
    }
    if (plan.requestIds.length > 0) {
      this.requests.remove(plan.requestIds);
      this.outbox?.forget(plan.requestIds);
    }
    const purged = {
      residents: plan.residentIds.length,
      requests: plan.requestIds.length,
      everything: plan.everything,
    };
    if (purged.residents + purged.requests > 0)
      this.audit.record({
        action: 'data.purged',
        subject: `${purged.residents} people, ${purged.requests} requests${plan.everything ? ' (emergency closed)' : ''}`,
        actor: 'retention',
      });
    return purged;
  }
}
