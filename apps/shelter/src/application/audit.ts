import type { SignedEnvelope } from '@lazo/protocol';
import { nextRecord, verifyChain, type AuditEvent, type AuditRecord, type Hash } from '../domain/audit.ts';
import type { AnswerSigner, AuditLog, Clock } from './ports.ts';

export interface AuditReport {
  readonly length: number;
  readonly intact: boolean;
  /** The first entry whose hash does not follow, when the chain was changed. */
  readonly brokenAt?: number | undefined;
  readonly head?: string | undefined;
  readonly recent: readonly AuditRecord[];
}

/** The latest entry's hash, signed by the place: a copy kept elsewhere shows if history is rewritten. */
export interface AuditHead {
  readonly shelterId: string;
  readonly seq: number;
  readonly head: string;
  readonly at: string;
}

/** Records staff actions and checks the chain (ADR 0014). */
export class AuditTrail {
  constructor(
    private readonly log: AuditLog,
    private readonly clock: Clock,
    private readonly hash: Hash,
    private readonly signer: AnswerSigner,
    private readonly shelterId: string,
  ) {}

  record(event: AuditEvent): AuditRecord {
    return this.log.extend((last) => nextRecord(last, event, this.clock.now(), this.hash));
  }

  report(limit = 50): AuditReport {
    const check = verifyChain(this.log.all(), this.hash);
    const recent = this.log.recent(limit);
    return check.intact
      ? { length: check.length, intact: true, head: check.head, recent }
      : { length: this.log.all().length, intact: false, brokenAt: check.brokenAt, recent };
  }

  async signedHead(): Promise<SignedEnvelope<AuditHead>> {
    const last = this.log.last();
    return this.signer.sign({
      shelterId: this.shelterId,
      seq: last?.seq ?? 0,
      head: last?.hash ?? 'empty',
      at: this.clock.now().toISOString(),
    });
  }
}
