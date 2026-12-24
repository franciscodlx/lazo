import { createHmac, timingSafeEqual } from 'node:crypto';
import type { SmsSender } from '../application/ports.ts';
import { maskPhone } from '../domain/sms.ts';

/**
 * Text messages (ADR 0020). Off unless a place turns them on: `SMS_PROVIDER=twilio` with its own
 * account and number, or `simulator` in development (texts are kept in memory, never sent).
 */
export type SmsSettings =
  | { readonly provider: 'off' }
  | { readonly provider: 'simulator'; readonly from: string; readonly defaultCountry: string }
  | {
      readonly provider: 'twilio';
      readonly accountSid: string;
      readonly authToken: string;
      readonly from: string;
      readonly defaultCountry: string;
      /** The exact public URL Twilio calls, when the proxy does not pass the host on. */
      readonly webhookUrl?: string | undefined;
    };

export function smsSettings(env: NodeJS.ProcessEnv): SmsSettings {
  // An empty line in an env file (`SMS_WEBHOOK_URL=`) means "not set", never the empty string.
  const read = (key: string): string | undefined => {
    const value = env[key]?.trim();
    return value === undefined || value === '' ? undefined : value;
  };
  const provider = read('SMS_PROVIDER') ?? 'off';
  const from = read('SMS_FROM') ?? '';
  const defaultCountry = read('SMS_DEFAULT_COUNTRY') ?? '52';
  if (provider === 'simulator') return { provider, from: from || '+525500000000', defaultCountry };
  if (provider === 'twilio') {
    return {
      provider,
      accountSid: read('TWILIO_ACCOUNT_SID') ?? '',
      authToken: read('TWILIO_AUTH_TOKEN') ?? '',
      from,
      defaultCountry,
      webhookUrl: read('SMS_WEBHOOK_URL'),
    };
  }
  return { provider: 'off' };
}

/** What a place refuses to start with (production checks call it; tested). */
export function smsProblems(settings: SmsSettings, production: boolean): string[] {
  const problems: string[] = [];
  if (settings.provider === 'simulator' && production)
    problems.push('SMS_PROVIDER=simulator is for development: use twilio or off in production');
  if (settings.provider === 'twilio') {
    if (!/^AC[0-9a-f]{32}$/i.test(settings.accountSid))
      problems.push('TWILIO_ACCOUNT_SID must look like AC…');
    if (settings.authToken.length < 32) problems.push('TWILIO_AUTH_TOKEN is missing');
    if (!/^\+\d{8,15}$/.test(settings.from))
      problems.push('SMS_FROM must be the place number in E.164 (+52…)');
  }
  return problems;
}

/**
 * Twilio's request signature: HMAC-SHA1 (auth token) of the full URL followed by every POST
 * parameter, sorted by name, as name+value; base64. https://www.twilio.com/docs/usage/webhooks/webhooks-security
 */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + (params[key] ?? ''), url);
  return createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

export function validTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>,
  signature: string | undefined,
): boolean {
  if (signature === undefined) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Sends through Twilio's Messages API. Any non-2xx is an error: the outbox retries. */
export class TwilioSms implements SmsSender {
  readonly name = 'twilio';

  constructor(
    private readonly settings: { accountSid: string; authToken: string; from: string },
    private readonly fetchImpl: Fetch = fetch,
  ) {}

  async send(to: string, body: string): Promise<void> {
    const { accountSid, authToken, from } = this.settings;
    const response = await this.fetchImpl(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: to, From: from, Body: body }).toString(),
        signal: AbortSignal.timeout(10_000),
      },
    );
    // The provider's body may name the account: it is never passed on or logged (ADR 0017).
    if (!response.ok) throw new Error(`sms provider answered ${response.status} for ${maskPhone(to)}`);
  }
}

export interface SimulatedText {
  readonly to: string;
  readonly body: string;
  readonly at: string;
}

/** Development: keeps the last texts in memory so a person (or a test) can read them. */
export class SimulatedSms implements SmsSender {
  readonly name = 'simulator';
  private readonly texts: SimulatedText[] = [];
  /** Set by a test to make the next sends fail. */
  failing = false;

  send(to: string, body: string): Promise<void> {
    if (this.failing) return Promise.reject(new Error('simulated outage'));
    this.texts.unshift({ to, body, at: new Date().toISOString() });
    this.texts.length = Math.min(this.texts.length, 50);
    return Promise.resolve();
  }

  sent(): readonly SimulatedText[] {
    return this.texts;
  }
}
