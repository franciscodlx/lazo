import express, { type Request } from 'express';
import type { AnswerTextMessage } from '../../application/sms.ts';
import { problemText, langOf } from '../../domain/sms.ts';
import type { RateLimiter } from './rate-limit.ts';

/**
 * Incoming texts (ADR 0020): the provider posts each message here and sends back what we answer
 * (TwiML), so a family's question and its answer cost one round trip and no outbound API call.
 */
export interface SmsRoutesOptions {
  readonly placeName: string;
  readonly answer: AnswerTextMessage;
  /** Per sending number: ten texts an hour stop anyone walking through codes by text. */
  readonly perNumber: RateLimiter;
  /** True when the request really came from the provider (Twilio's signature), or in the simulator. */
  readonly authentic: (req: Request, params: Record<string, string>) => boolean;
  /** Development only: the texts the simulator "sent", and a way to text the place. */
  readonly simulator?: { sent(): readonly { to: string; body: string; at: string }[] } | undefined;
}

export function twiml(text: string): string {
  const safe = text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${safe}</Message></Response>`;
}

export function smsRouter(options: SmsRoutesOptions): express.Router {
  const router = express.Router();
  const form = express.urlencoded({ extended: false, limit: '8kb' });

  router.post('/inbound', form, (req, res) => {
    const params = Object.fromEntries(
      Object.entries((req.body ?? {}) as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
    if (!options.authentic(req, params)) {
      res.status(403).type('text/plain').send('Forbidden');
      return;
    }
    const from = params['From'] ?? '';
    const body = (params['Body'] ?? '').slice(0, 480);
    const text = options.perNumber.take(from)
      ? options.answer.execute(body)
      : problemText(options.placeName, 'too_many', langOf(body));
    res.type('text/xml').send(twiml(text));
  });

  const simulator = options.simulator;
  if (simulator !== undefined) {
    // Development: what was "sent", newest first. Never mounted in production (smsProblems).
    router.get('/simulator', (_req, res) => {
      res.json({ sent: simulator.sent() });
    });
  }
  return router;
}
