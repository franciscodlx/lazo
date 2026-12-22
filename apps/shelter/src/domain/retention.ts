/**
 * How long a place keeps what it learns (ADR 0014). Lists of people after a disaster must not
 * outlive their purpose. Two rules:
 * - routine: people who left or were transferred, and finished requests, are deleted `keepDays`
 *   after their last change; people still here and open requests stay;
 * - closing: when staff close the emergency, the place stops taking requests and deletes
 *   everything `graceDays` later, enough for families to read their last answers.
 */
import type { Resident } from './resident.ts';
import type { TracingRequest } from './tracing-request.ts';

export interface RetentionPolicy {
  readonly keepDays: number;
  readonly graceDays: number;
}

export const DEFAULT_RETENTION: RetentionPolicy = { keepDays: 90, graceDays: 14 };

export interface Lifecycle {
  readonly closedAt?: Date | undefined;
}

const DAY = 86_400_000;

/** When everything is deleted, once the emergency is closed. */
export function deleteAfter(lifecycle: Lifecycle, policy: RetentionPolicy): Date | undefined {
  return lifecycle.closedAt === undefined
    ? undefined
    : new Date(lifecycle.closedAt.getTime() + policy.graceDays * DAY);
}

export interface PurgePlan {
  readonly residentIds: readonly string[];
  readonly requestIds: readonly string[];
  readonly everything: boolean;
}

const FINISHED = new Set<TracingRequest['state']>(['connected', 'safe_only', 'declined', 'closed']);

export function purgePlan(
  residents: readonly Resident[],
  requests: readonly TracingRequest[],
  policy: RetentionPolicy,
  lifecycle: Lifecycle,
  now: Date,
): PurgePlan {
  const end = deleteAfter(lifecycle, policy);
  if (end !== undefined && now.getTime() >= end.getTime()) {
    return {
      residentIds: residents.map((r) => r.id),
      requestIds: requests.map((r) => r.id),
      everything: true,
    };
  }
  const cutoff = now.getTime() - policy.keepDays * DAY;
  return {
    residentIds: residents
      .filter((r) => r.presence !== 'present' && r.updatedAt.getTime() < cutoff)
      .map((r) => r.id),
    requestIds: requests
      .filter((r) => FINISHED.has(r.state) && r.updatedAt.getTime() < cutoff)
      .map((r) => r.id),
    everything: false,
  };
}
