import { describe, expect, it } from 'vitest';
import { PROTOCOL, type TracingStatus } from '@lazo/protocol';
import {
  AnswerTextMessage,
  DeliverTextMessages,
  NotifyFamilyBySms,
  SMS_BACKOFF_MINUTES,
} from '../../src/application/sms.ts';
import {
  codeFromText,
  maskPhone,
  newsText,
  phoneFrom,
  problemText,
  segments,
  statusText,
  toGsm7,
} from '../../src/domain/sms.ts';
import { openRequest, type TracingRequest } from '../../src/domain/tracing-request.ts';
import { MemorySmsOutbox, MemoryTracingRequests } from '../../src/infrastructure/memory.ts';
import {
  SimulatedSms,
  smsProblems,
  smsSettings,
  TwilioSms,
  twilioSignature,
  validTwilioSignature,
} from '../../src/infrastructure/sms.ts';
import { FixedClock, SHELTER } from '../support/world.ts';

const GSM7_ONLY =
  /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\\[~\]|€]*$/;

describe('phoneFrom', () => {
  it.each([
    ['+52 55 1234 5678', '+525512345678'],
    ['55-1234-5678', '+525512345678'],
    ['mi cel 55 1234 5678, tarde', '+525512345678'],
    ['044 55 1234 5678', '+525512345678'],
    ['+1 (555) 010-0199', '+15550100199'],
    ['0052 55 1234 5678', '+525512345678'],
  ])('reads %s as %s', (contact, expected) => {
    expect(phoneFrom(contact)).toBe(expected);
  });

  it.each([
    ['en la iglesia de la calle 5'],
    ['luis@example.org'],
    ['ext. 1234'],
    // Two numbers: we never guess which one to text.
    ['55 1234 5678 o 55 8765 4321'],
  ])('finds no single number in %s', (contact) => {
    expect(phoneFrom(contact)).toBeUndefined();
  });

  it('uses the place country for ten-digit numbers', () => {
    expect(phoneFrom('612 345 6789', '1')).toBe('+16123456789');
  });

  it('masks all but the last four digits', () => {
    expect(maskPhone('+525512345678')).toBe('…5678');
  });
});

describe('codeFromText', () => {
  it.each([
    ['LZ-7K2M-9QXD', 'LZ-7K2M-9QXD'],
    ['lz 7k2m 9qxd', 'LZ-7K2M-9QXD'],
    ['Hola, mi código es LZ7K2M9QXD gracias', 'LZ-7K2M-9QXD'],
    // People confuse O and 0, I and 1.
    ['LZ-7K2M-9QXO', 'LZ-7K2M-9QX0'],
  ])('finds the code in %s', (body, code) => {
    expect(codeFromText(body)).toBe(code);
  });

  it('finds nothing in a message without a code', () => {
    expect(codeFromText('hola, busco a mi mamá')).toBeUndefined();
    expect(codeFromText('LZ-7K2M')).toBeUndefined();
  });
});

describe('texts that fit one GSM-7 segment where they can', () => {
  it('folds the accents GSM-7 lacks and keeps ñ and é', () => {
    expect(toGsm7('Información, código, niño, café, “sí”')).toBe('Informacion, codigo, niño, café, "si"');
  });

  it('counts segments: 160 in one, then 153 each', () => {
    expect(segments('a'.repeat(160))).toBe(1);
    expect(segments('a'.repeat(161))).toBe(2);
    expect(segments('€'.repeat(80))).toBe(1);
    expect(segments('€'.repeat(81))).toBe(2);
  });

  const status = (state: TracingStatus['state'], reply?: string): TracingStatus => ({
    protocol: PROTOCOL,
    shelterId: SHELTER.id,
    code: 'LZ-7K2M-9QXD',
    state,
    updatedAt: '2027-01-05T10:00:00.000Z',
    reply,
  });

  it.each(['waiting', 'safe', 'closed'] as const)('says %s in Spanish and English, GSM-7 only', (state) => {
    for (const lang of ['es', 'en'] as const) {
      const text = statusText(SHELTER.name, status(state), lang);
      expect(text).toMatch(GSM7_ONLY);
      expect(text).toContain('LZ-7K2M-9QXD');
      expect(segments(text)).toBeLessThanOrEqual(2);
    }
  });

  it("gives the person's reply, and never more than three segments", () => {
    const short = statusText(SHELTER.name, status('reply', 'Llámame al 55 8765 4321'), 'es');
    expect(short).toContain('"Llamame al 55 8765 4321"');
    const long = statusText(SHELTER.name, status('reply', 'á'.repeat(400)), 'es');
    expect(segments(long)).toBeLessThanOrEqual(3);
  });

  it('a news text says there is news, never what it is', () => {
    const text = newsText(SHELTER.name, 'LZ-7K2M-9QXD', 'es');
    expect(text).toMatch(GSM7_ONLY);
    expect(segments(text)).toBe(1);
    expect(text).toContain('LZ-7K2M-9QXD');
    expect(text).not.toMatch(/salvo|respond[ií]o|cerrada/i);
  });

  it('every problem answer is one segment', () => {
    for (const problem of ['help', 'no_code', 'invalid_code', 'not_found', 'too_many'] as const) {
      for (const lang of ['es', 'en'] as const) {
        expect(segments(problemText(SHELTER.name, problem, lang)), `${problem} ${lang}`).toBeLessThanOrEqual(
          1,
        );
      }
    }
  });
});

function request(
  overrides: Partial<TracingRequest> = {},
  seeker: Partial<TracingRequest['seeker']> = {},
): TracingRequest {
  const opened = openRequest({
    id: 'q1',
    code: 'LZ-7K2M-9QXD',
    sought: { givenNames: ['maria'], surnames: ['hernandez'] } as unknown as TracingRequest['sought'],
    seeker: {
      contact: '55 1234 5678',
      relationship: 'hijo',
      message: '',
      notifyBySms: true,
      lang: 'es',
      ...seeker,
    },
    now: new Date('2027-01-05T10:00:00.000Z'),
  });
  if (!opened.ok) throw new Error(opened.error);
  return { ...opened.value, ...overrides };
}

describe('the request rules', () => {
  it('refuses "text me" without a phone number', () => {
    const opened = openRequest({
      id: 'q1',
      code: 'LZ-7K2M-9QXD',
      sought: {} as TracingRequest['sought'],
      seeker: { contact: 'en la iglesia', relationship: '', message: '', notifyBySms: true },
      now: new Date(),
    });
    expect(opened).toEqual({ ok: false, error: 'sms_needs_phone' });
  });
});

describe('NotifyFamilyBySms', () => {
  const ids = { next: () => 'm1' };

  it('queues a news text when what the family sees changes', () => {
    const outbox = new MemorySmsOutbox();
    const clock = new FixedClock();
    const notify = new NotifyFamilyBySms(SHELTER, outbox, ids, clock);
    const before = request({ state: 'asking' });
    notify.changed(before, { ...before, state: 'connected', reply: 'Llámame al 55 8765 4321' });
    const [queued] = outbox.due(clock.now(), 10);
    expect(queued).toMatchObject({ requestId: 'q1', to: '+525512345678', attempts: 0 });
    // A mistyped number must learn nothing: not the reply, not the state.
    expect(queued?.body).not.toContain('8765');
    expect(queued?.body).toContain('LZ-7K2M-9QXD');
  });

  it('stays quiet while staff are asking (the family sees "waiting" either way)', () => {
    const outbox = new MemorySmsOutbox();
    const notify = new NotifyFamilyBySms(SHELTER, outbox, ids, new FixedClock());
    const before = request();
    notify.changed(before, { ...before, state: 'asking', residentId: 'r1' });
    expect(outbox.size()).toBe(0);
  });

  it('never texts a family that did not ask for it', () => {
    const outbox = new MemorySmsOutbox();
    const notify = new NotifyFamilyBySms(SHELTER, outbox, ids, new FixedClock());
    const before = request({}, { notifyBySms: undefined });
    notify.changed(before, { ...before, state: 'safe_only' });
    expect(outbox.size()).toBe(0);
  });
});

describe('DeliverTextMessages', () => {
  function world() {
    const clock = new FixedClock();
    const outbox = new MemorySmsOutbox();
    const sender = new SimulatedSms();
    outbox.add({
      id: 'm1',
      requestId: 'q1',
      to: '+525512345678',
      body: 'hay novedades',
      attempts: 0,
      nextAt: clock.now(),
    });
    return { clock, outbox, sender, deliver: new DeliverTextMessages(outbox, sender, clock) };
  }

  it('sends what is due and deletes it, number and all', async () => {
    const { outbox, sender, deliver } = world();
    expect(await deliver.run()).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect(sender.sent()).toHaveLength(1);
    expect(outbox.size()).toBe(0);
  });

  it('retries with backoff, then gives up and deletes the text', async () => {
    const { clock, outbox, sender, deliver } = world();
    sender.failing = true;
    for (const wait of SMS_BACKOFF_MINUTES) {
      expect(await deliver.run()).toMatchObject({ retried: 1 });
      expect(await deliver.run()).toEqual({ sent: 0, retried: 0, failed: 0 });
      clock.advance(wait * 60_000);
    }
    expect(await deliver.run()).toEqual({ sent: 0, retried: 0, failed: 1 });
    expect(outbox.size()).toBe(0);
  });

  it('a provider back up sends the waiting text', async () => {
    const { clock, outbox, sender, deliver } = world();
    sender.failing = true;
    await deliver.run();
    sender.failing = false;
    clock.advance(60_000);
    expect(await deliver.run()).toMatchObject({ sent: 1 });
    expect(outbox.size()).toBe(0);
  });
});

describe('AnswerTextMessage', () => {
  function world(state: TracingRequest['state'], reply?: string) {
    const requests = new MemoryTracingRequests();
    requests.save(request({ state, reply }));
    return new AnswerTextMessage(SHELTER, requests);
  }

  it('answers a code with its coarse state', () => {
    expect(world('waiting').execute('LZ-7K2M-9QXD')).toContain('en espera');
    expect(world('connected', 'En la cancha 3').execute('lz 7k2m 9qxd')).toContain('"En la cancha 3"');
  });

  it('says "waiting" while staff are asking: the same as the web', () => {
    expect(world('asking').execute('LZ-7K2M-9QXD')).toBe(world('waiting').execute('LZ-7K2M-9QXD'));
  });

  it('a declined request reads as closed, like on the web', () => {
    expect(world('declined').execute('LZ-7K2M-9QXD')).toBe(world('closed').execute('LZ-7K2M-9QXD'));
  });

  it('explains what to send when there is no code, or an unknown one', () => {
    const answer = world('waiting');
    expect(answer.execute('AYUDA')).toContain('LZ-7K2M-9QXD');
    expect(answer.execute('hola')).toContain('no encontramos un codigo');
    expect(answer.execute('LZ-AAAA-BBBB')).toContain('ninguna solicitud');
    expect(answer.execute('LZ-7K2M')).toContain('incompleto');
    expect(answer.execute('help')).toContain('text your request code');
  });
});

describe('Twilio', () => {
  it("signs requests the way Twilio's documentation shows", () => {
    // https://www.twilio.com/docs/usage/webhooks/webhooks-security (published example).
    const params = {
      CallSid: 'CA1234567890ABCDE',
      Caller: '+12349013030',
      Digits: '1234',
      From: '+12349013030',
      To: '+18005551212',
    };
    const url = 'https://mycompany.com/myapp.php?foo=1&bar=2';
    expect(twilioSignature('12345', url, params)).toBe('0/KCTR6DLpKmkAf8muzZqo1nDgQ=');
    expect(validTwilioSignature('12345', url, params, '0/KCTR6DLpKmkAf8muzZqo1nDgQ=')).toBe(true);
    expect(
      validTwilioSignature('12345', url, { ...params, Digits: '9' }, '0/KCTR6DLpKmkAf8muzZqo1nDgQ='),
    ).toBe(false);
    expect(validTwilioSignature('12345', url, params, undefined)).toBe(false);
  });

  it('sends through the Messages API and treats any refusal as an error to retry', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const sid = `AC${'0'.repeat(32)}`;
    const ok = new TwilioSms(
      { accountSid: sid, authToken: 't'.repeat(32), from: '+525500000000' },
      (url, init) => {
        calls.push({ url, init });
        return Promise.resolve(new Response('{}', { status: 201 }));
      },
    );
    await ok.send('+525512345678', 'hola');
    expect(calls[0]?.url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`);
    const sentBody = calls[0]?.init.body;
    expect(typeof sentBody === 'string' ? sentBody : '').toBe(
      'To=%2B525512345678&From=%2B525500000000&Body=hola',
    );

    const refused = new TwilioSms({ accountSid: sid, authToken: 't'.repeat(32), from: '+525500000000' }, () =>
      Promise.resolve(new Response('{"message":"account AC… suspended"}', { status: 401 })),
    );
    // The error names the status and the last four digits, never the provider's body.
    await expect(refused.send('+525512345678', 'hola')).rejects.toThrow(
      /^sms provider answered 401 for …5678$/,
    );
  });

  it('refuses a simulator in production, and an incomplete Twilio setup anywhere', () => {
    expect(smsProblems(smsSettings({ SMS_PROVIDER: 'simulator' }), true)).toHaveLength(1);
    expect(smsProblems(smsSettings({ SMS_PROVIDER: 'simulator' }), false)).toEqual([]);
    expect(smsProblems(smsSettings({ SMS_PROVIDER: 'twilio' }), false)).toHaveLength(3);
    expect(smsSettings({})).toEqual({ provider: 'off' });
    expect(
      smsProblems(
        smsSettings({
          SMS_PROVIDER: 'twilio',
          TWILIO_ACCOUNT_SID: `AC${'a'.repeat(32)}`,
          TWILIO_AUTH_TOKEN: 'b'.repeat(32),
          SMS_FROM: '+525500000000',
        }),
        true,
      ),
    ).toEqual([]);
  });

  it('reads an empty setting as unset, so an empty webhook URL never signs against ""', () => {
    const settings = smsSettings({
      SMS_PROVIDER: ' twilio ',
      TWILIO_ACCOUNT_SID: `AC${'a'.repeat(32)}`,
      TWILIO_AUTH_TOKEN: 'b'.repeat(32),
      SMS_FROM: '+16824510570',
      SMS_DEFAULT_COUNTRY: '',
      SMS_WEBHOOK_URL: '',
    });
    expect(settings).toMatchObject({ provider: 'twilio', defaultCountry: '52' });
    expect(settings.provider === 'twilio' && settings.webhookUrl).toBeUndefined();
  });
});
