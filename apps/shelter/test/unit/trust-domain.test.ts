import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AUDIT_GENESIS, nextRecord, verifyChain, type AuditRecord } from '../../src/domain/audit.ts';
import { DEFAULT_RETENTION, deleteAfter, purgePlan } from '../../src/domain/retention.ts';
import type { Resident } from '../../src/domain/resident.ts';
import type { TracingRequest } from '../../src/domain/tracing-request.ts';

const sha = (text: string) => createHash('sha256').update(text).digest('base64url');

function chain(n: number): AuditRecord[] {
  const out: AuditRecord[] = [];
  for (let i = 0; i < n; i++)
    out.push(
      nextRecord(
        out.at(-1),
        { action: 'resident.registered', subject: `r${i}`, actor: 's-1' },
        new Date(Date.UTC(2026, 11, 22, 10, i)),
        sha,
      ),
    );
  return out;
}

describe('audit chain', () => {
  it('links each entry to the one before, from the genesis', () => {
    const records = chain(3);
    expect(records[0]?.prev).toBe(AUDIT_GENESIS);
    expect(records[1]?.prev).toBe(records[0]?.hash);
    expect(records.map((r) => r.seq)).toEqual([1, 2, 3]);
    expect(verifyChain(records, sha)).toEqual({ intact: true, length: 3, head: records[2]?.hash });
    expect(verifyChain([], sha)).toEqual({ intact: true, length: 0, head: undefined });
  });

  it('finds an edited entry, a deleted one and a reordered one', () => {
    const records = chain(4);
    const edited = records.map((r) => (r.seq === 2 ? { ...r, subject: 'someone-else' } : r));
    expect(verifyChain(edited, sha)).toEqual({ intact: false, brokenAt: 2 });
    expect(
      verifyChain(
        records.filter((r) => r.seq !== 3),
        sha,
      ),
    ).toEqual({ intact: false, brokenAt: 3 });
    const [a, b, ...rest] = records;
    if (a === undefined || b === undefined) throw new Error('records');
    expect(verifyChain([b, a, ...rest], sha)).toEqual({ intact: false, brokenAt: 1 });
  });

  it('finds a rewritten entry even when its own hash was recomputed', () => {
    const records = chain(3);
    const second = records[1];
    if (second === undefined) throw new Error('records');
    const { hash: _old, ...body } = { ...second, action: 'facts.updated' as const };
    const forged = nextRecord(records[0], body, new Date(second.at), sha);
    expect(verifyChain([records[0]!, forged, records[2]!], sha)).toEqual({
      intact: false,
      brokenAt: 3,
    });
  });
});

const DAY = 86_400_000;
const now = new Date('2027-04-01T00:00:00Z');
const ago = (days: number) => new Date(now.getTime() - days * DAY);

const resident = (id: string, presence: Resident['presence'], days: number): Resident => ({
  id,
  person: { givenNames: 'A', firstSurname: 'B' },
  findability: 'open',
  presence,
  registeredAt: ago(days + 1),
  updatedAt: ago(days),
});
const request = (id: string, state: TracingRequest['state'], days: number): TracingRequest => ({
  id,
  code: id,
  sought: { givenNames: 'A', firstSurname: 'B' },
  seeker: { contact: 'x', relationship: '', message: '' },
  state,
  ruledOut: [],
  createdAt: ago(days + 1),
  updatedAt: ago(days),
});

describe('retention', () => {
  const residents = [
    resident('here-old', 'present', 200),
    resident('left-old', 'left', 91),
    resident('moved-new', 'transferred', 10),
  ];
  const requests = [
    request('open-old', 'waiting', 200),
    request('done-old', 'connected', 95),
    request('done-new', 'closed', 5),
  ];

  it('deletes only people who left and finished requests, after the keep period', () => {
    expect(purgePlan(residents, requests, DEFAULT_RETENTION, {}, now)).toEqual({
      residentIds: ['left-old'],
      requestIds: ['done-old'],
      everything: false,
    });
  });

  it('keeps everything during the grace period after closing, then deletes everything', () => {
    const closedAt = ago(13);
    expect(deleteAfter({ closedAt }, DEFAULT_RETENTION)).toEqual(new Date(closedAt.getTime() + 14 * DAY));
    expect(purgePlan(residents, requests, DEFAULT_RETENTION, { closedAt }, now).everything).toBe(false);
    expect(purgePlan(residents, requests, DEFAULT_RETENTION, { closedAt: ago(14) }, now)).toEqual({
      residentIds: ['here-old', 'left-old', 'moved-new'],
      requestIds: ['open-old', 'done-old', 'done-new'],
      everything: true,
    });
    expect(deleteAfter({}, DEFAULT_RETENTION)).toBeUndefined();
  });
});
