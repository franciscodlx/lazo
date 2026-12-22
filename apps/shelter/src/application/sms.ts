import { normalizeTracingCode, PROTOCOL } from '@lazo/protocol';
import {
  asksForHelp,
  codeFromText,
  DEFAULT_COUNTRY,
  langOf,
  newsText,
  phoneFrom,
  problemText,
  statusText,
  type Lang,
} from '../domain/sms.ts';
import { publicState, type TracingRequest } from '../domain/tracing-request.ts';
import type { AuditEvent } from '../domain/audit.ts';
import type { AuditTrail } from './audit.ts';
import type {
  Clock,
  IdGenerator,
  ShelterProfile,
  SmsOutbox,
  SmsSender,
  TracingRequestRepository,
} from './ports.ts';

/**
 * A family texted this place (ADR 0020). The answer is the text to send back: the request's coarse
 * state, as the web shows it, or how to send a code. Rate limits are the caller's (per number).
 */
export class AnswerTextMessage {
  constructor(
    private readonly shelter: ShelterProfile,
    private readonly requests: TracingRequestRepository,
    private readonly audit?: AuditTrail,
  ) {}

  execute(body: string, langHint?: Lang): string {
    const lang = langHint ?? langOf(body);
    if (asksForHelp(body)) return problemText(this.shelter.name, 'help', lang);
    const found = codeFromText(body);
    if (found === undefined) {
      // "LZ-7K2M" alone, or a code with a letter missing: say it is incomplete, not absent.
      const partial = /L\s*Z/i.test(body) || normalizeTracingCode(body) !== undefined;
      return problemText(this.shelter.name, partial ? 'invalid_code' : 'no_code', lang);
    }
    const request = this.requests.byCode(found);
    if (request === undefined) return problemText(this.shelter.name, 'not_found', lang);
    note(this.audit, { action: 'sms.answered', subject: request.id });
    return statusText(
      this.shelter.name,
      {
        protocol: PROTOCOL,
        shelterId: this.shelter.id,
        code: request.code,
        state: publicState(request.state),
        updatedAt: request.updatedAt.toISOString(),
        reply: request.reply,
      },
      request.seeker.lang ?? lang,
    );
  }
}

/** Something that wants to know when a request changed (the SMS notifier, ADR 0020). */
export interface RequestObserver {
  changed(before: TracingRequest, after: TracingRequest): void;
}

/**
 * When what the family can see changes (an answer, a close), and the family asked to be told by
 * text, queue a text that says only that there is news. Nothing is sent here: the outbox is
 * drained by `DeliverTextMessages`, with retries, so a provider outage never fails staff's action.
 */
export class NotifyFamilyBySms implements RequestObserver {
  constructor(
    private readonly shelter: ShelterProfile,
    private readonly outbox: SmsOutbox,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly defaultCountry: string = DEFAULT_COUNTRY,
  ) {}

  changed(before: TracingRequest, after: TracingRequest): void {
    if (after.seeker.notifyBySms !== true) return;
    if (publicState(before.state) === publicState(after.state)) return;
    const to = phoneFrom(after.seeker.contact, this.defaultCountry);
    if (to === undefined) return;
    this.outbox.add({
      id: this.ids.next(),
      requestId: after.id,
      to,
      body: newsText(this.shelter.name, after.code, after.seeker.lang ?? 'es'),
      attempts: 0,
      nextAt: this.clock.now(),
    });
  }
}

/** Minutes to wait before each retry; after the last, the text is given up (and deleted). */
export const SMS_BACKOFF_MINUTES = [1, 5, 30, 120] as const;

export interface Delivery {
  readonly sent: number;
  readonly retried: number;
  readonly failed: number;
}

/** Sends what is due in the outbox. Never throws: a provider outage only delays the texts. */
export class DeliverTextMessages {
  private running = false;

  constructor(
    private readonly outbox: SmsOutbox,
    private readonly sender: SmsSender,
    private readonly clock: Clock,
    private readonly audit?: AuditTrail,
  ) {}

  async run(limit = 20): Promise<Delivery> {
    if (this.running) return { sent: 0, retried: 0, failed: 0 };
    this.running = true;
    let sent = 0;
    let retried = 0;
    let failed = 0;
    try {
      for (const message of this.outbox.due(this.clock.now(), limit)) {
        try {
          await this.sender.send(message.to, message.body);
          this.outbox.remove(message.id);
          note(this.audit, { action: 'sms.sent', subject: message.requestId });
          sent++;
        } catch {
          const attempts = message.attempts + 1;
          const wait = SMS_BACKOFF_MINUTES[attempts - 1];
          if (wait === undefined) {
            this.outbox.remove(message.id);
            note(this.audit, { action: 'sms.failed', subject: message.requestId });
            failed++;
          } else {
            this.outbox.retry(message.id, attempts, new Date(this.clock.now().getTime() + wait * 60_000));
            retried++;
          }
        }
      }
    } finally {
      this.running = false;
    }
    return { sent, retried, failed };
  }
}

/** An audit write that fails must never resend a text or fail an answer (ADR 0014). */
function note(audit: AuditTrail | undefined, event: AuditEvent): void {
  try {
    audit?.record(event);
  } catch {
    // The change log is best effort here; the text itself already went (or was answered).
  }
}
