import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPair } from '@lazo/protocol';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { shelterIdentity } from '../../src/application/shelter-info.ts';
import {
  openDatabase,
  SqliteAuditLog,
  SqliteCandidateRefs,
  SqliteLifecycle,
  SqlitePublicFacts,
  SqliteResidents,
  SqliteSmsOutbox,
  SqliteTracingRequests,
} from '../../src/infrastructure/sqlite.ts';
import { RulesIntakeReader } from '../../src/infrastructure/rules-intake.ts';
import { SimulatedSms, twilioSignature, validTwilioSignature } from '../../src/infrastructure/sms.ts';
import { cryptoRandom, randomToken, systemClock, uuidIds } from '../../src/infrastructure/system.ts';
import { shelterContainer } from '../../src/main/container.ts';
import { createApp } from '../../src/presentation/http/app.ts';
import { StaffSessions } from '../../src/presentation/http/staff-session.ts';
import { SHELTER } from '../support/world.ts';

const PASSCODE = 'test-passcode-123';
const SEARCH = { givenNames: 'María Guadalupe', firstSurname: 'Hernández', age: { years: 67 } };
const LUPE = { givenNames: 'Lupe', firstSurname: 'Hernández', age: { min: 65, max: 70 }, sex: 'female' };
const TOKEN = 'x'.repeat(32);

async function setup(mode: 'off' | 'simulator' | 'twilio') {
  const dir = mkdtempSync(join(tmpdir(), 'lazo-sms-'));
  const siteDir = join(dir, 'site');
  mkdirSync(siteDir, { recursive: true });
  writeFileSync(join(siteDir, 'index.html'), '<!doctype html><title>t</title>');
  const keys = await generateKeyPair();
  const db = openDatabase(join(dir, 'shelter.db'));
  const sender = new SimulatedSms();
  const outbox = new SqliteSmsOutbox(db);
  const container = shelterContainer(SHELTER, {
    residents: new SqliteResidents(db),
    requests: new SqliteTracingRequests(db),
    refs: new SqliteCandidateRefs(db, randomToken),
    facts: new SqlitePublicFacts(db, {
      address: 'Gym B',
      hours: '24h',
      services: [],
      needs: [],
      doNotBring: [],
      updatedAt: new Date(0),
    }),
    ids: uuidIds,
    random: cryptoRandom,
    clock: systemClock,
    keys,
    intake: new RulesIntakeReader(),
    audit: new SqliteAuditLog(db),
    lifecycle: new SqliteLifecycle(db),
    sms: mode === 'off' ? undefined : { sender, outbox },
  });
  const app = createApp({
    useCases: container,
    identity: shelterIdentity(SHELTER, keys.keyId, keys.publicKey),
    sessions: new StaffSessions(PASSCODE),
    siteDir,
    placeName: SHELTER.name,
    sms:
      mode === 'off'
        ? undefined
        : {
            number: '+525500000000',
            answer: container.answerText,
            simulator: mode === 'simulator' ? sender : undefined,
            authentic: (req, params) =>
              mode === 'simulator' ||
              validTwilioSignature(
                TOKEN,
                `${req.protocol}://${req.get('host') ?? ''}${req.originalUrl}`,
                params,
                req.get('x-twilio-signature'),
              ),
          },
  });
  return { app, container, sender, outbox };
}

function leave(app: Awaited<ReturnType<typeof setup>>['app'], seeker: object) {
  return request(app)
    .post('/api/requests')
    .send({ query: SEARCH, seeker: { relationship: 'hijo', message: 'Mamá, soy Luis', ...seeker } });
}

describe('the light status page (/c)', () => {
  it('is one small page with no script, styled only by its own hashed stylesheet', async () => {
    const { app } = await setup('off');
    const page = await request(app).get('/c').set('accept-language', 'es-MX,es;q=0.9').expect(200);
    expect(page.text.length).toBeLessThan(10_000);
    expect(page.text).not.toMatch(/<script|<img|<link/i);
    expect(page.text).toContain('Consulta tu solicitud');
    const csp = String(page.headers['content-security-policy']);
    expect(csp).toMatch(/default-src 'none'/);
    expect(csp).toMatch(/style-src 'sha256-[A-Za-z0-9+/=]+'/);
    expect(csp).not.toMatch(/script-src|unsafe/);
    expect(page.headers['cache-control']).toBe('no-store');
    // No SMS number when the place sends no texts.
    expect(page.text).not.toContain('sms:');
  });

  it('reads a code posted from the form (never in the URL), in the visitor language', async () => {
    const { app } = await setup('off');
    const left = await leave(app, { contact: '+52 55 1234 5678' }).expect(201);
    const code = left.body.code as string;
    const page = await request(app)
      .post('/c?lang=en')
      .type('form')
      .send({ code: code.toLowerCase().replace(/-/g, ' ') })
      .expect(200);
    expect(page.text).toContain(code);
    expect(page.text).toContain('Your request is waiting');
    const missing = await request(app)
      .post('/c?lang=es')
      .type('form')
      .send({ code: 'LZ-AAAA-BBBB' })
      .expect(404);
    expect(missing.text).toContain('Ninguna solicitud de aquí');
    await request(app).post('/c').type('form').send({ code: 'nope' }).expect(400);
  });

  it('escapes what the person replied', async () => {
    const { app, container } = await setup('off');
    const left = await leave(app, { contact: '+52 55 1234 5678' }).expect(201);
    const queued = container.openRequests.execute()[0]?.request;
    if (queued === undefined) throw new Error('no request');
    const agent = request.agent(app);
    await agent.post('/api/staff/session').send({ passcode: PASSCODE }).expect(200);
    const made = await agent
      .post('/api/staff/residents')
      .send({ ...LUPE, findability: 'ask_first' })
      .expect(201);
    await agent
      .post(`/api/staff/requests/${queued.id}/ask`)
      .send({ residentId: made.body.resident.id })
      .expect(200);
    await agent
      .post(`/api/staff/requests/${queued.id}/answer`)
      .send({ kind: 'connect', reply: '<b>Cancha 3</b>' })
      .expect(200);
    const page = await request(app).post('/c').type('form').send({ code: left.body.code }).expect(200);
    expect(page.text).toContain('&#60;b&#62;Cancha 3&#60;/b&#62;');
    expect(page.text).not.toContain('<b>Cancha');
  });
});

describe('text messages (ADR 0020)', () => {
  it('publishes the channels a family without data can use', async () => {
    expect(
      (
        await request((await setup('off')).app)
          .get('/api/channels')
          .expect(200)
      ).body,
    ).toEqual({
      lite: '/c',
      sms: null,
    });
    const on = await request((await setup('simulator')).app)
      .get('/api/channels')
      .expect(200);
    expect(on.body).toEqual({ lite: '/c', sms: '+525500000000' });
    expect(on.headers['access-control-allow-origin']).toBe('*');
  });

  it('answers a texted code with TwiML, and refuses texts not signed by the provider', async () => {
    const { app } = await setup('twilio');
    const left = await leave(app, { contact: '+52 55 1234 5678' }).expect(201);
    const params = { From: '+525512345678', Body: `Hola ${left.body.code as string}` };
    await request(app).post('/api/sms/inbound').type('form').send(params).expect(403);
    const host = '127.0.0.1';
    const url = `http://${host}/api/sms/inbound`;
    const answer = await request(app)
      .post('/api/sms/inbound')
      .set('host', host)
      .set('x-twilio-signature', twilioSignature(TOKEN, url, params))
      .type('form')
      .send(params)
      .expect(200);
    expect(answer.headers['content-type']).toMatch(/text\/xml/);
    expect(answer.text).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?><Response><Message>Lazo - /);
    expect(answer.text).toContain('en espera');
  });

  it('stops a number walking through codes: ten texts an hour', async () => {
    const { app } = await setup('simulator');
    for (let i = 0; i < 10; i++)
      await request(app)
        .post('/api/sms/inbound')
        .type('form')
        .send({ From: '+525511111111', Body: 'LZ-AAAA-BBBB' });
    const eleventh = await request(app)
      .post('/api/sms/inbound')
      .type('form')
      .send({ From: '+525511111111', Body: 'LZ-AAAA-BBBB' })
      .expect(200);
    expect(eleventh.text).toContain('demasiados mensajes');
  });

  it('refuses "text me" without a phone in the contact', async () => {
    const { app } = await setup('simulator');
    const left = await leave(app, { contact: 'en la iglesia', notifyBySms: true }).expect(400);
    expect(left.body).toEqual({ error: 'sms_needs_phone' });
  });

  it('tells a family that asked by text when the person answers, and nothing else', async () => {
    const { app, container, sender, outbox } = await setup('simulator');
    const left = await leave(app, { contact: 'cel 55 1234 5678', notifyBySms: true, lang: 'es' }).expect(201);
    const queued = container.openRequests.execute()[0]?.request;
    if (queued === undefined) throw new Error('no request');
    expect(queued.seeker).toMatchObject({ notifyBySms: true, lang: 'es' });

    const agent = request.agent(app);
    await agent.post('/api/staff/session').send({ passcode: PASSCODE }).expect(200);
    const made = await agent
      .post('/api/staff/residents')
      .send({ ...LUPE, findability: 'ask_first' })
      .expect(201);
    await agent
      .post(`/api/staff/requests/${queued.id}/ask`)
      .send({ residentId: made.body.resident.id })
      .expect(200);
    // Asking changes nothing the family sees: no text.
    expect(outbox.size()).toBe(0);
    await agent
      .post(`/api/staff/requests/${queued.id}/answer`)
      .send({ kind: 'connect', reply: 'Llámame al 55 8765 4321' })
      .expect(200);
    expect(outbox.size()).toBe(1);

    await container.deliverTexts?.run();
    expect(outbox.size()).toBe(0);
    const [text] = sender.sent();
    expect(text?.to).toBe('+525512345678');
    expect(text?.body).toContain(left.body.code as string);
    expect(text?.body).not.toContain('8765');

    // The family texts its code back and reads the answer.
    const answer = await request(app)
      .post('/api/sms/inbound')
      .type('form')
      .send({ From: '+525512345678', Body: left.body.code as string })
      .expect(200);
    expect(answer.text).toContain('Llamame al 55 8765 4321');

    // The change log says texts went out, never to whom.
    const audit = await agent.get('/api/staff/audit').expect(200);
    const actions = (audit.body.recent as { action: string; subject?: string }[]).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['sms.sent', 'sms.answered']));
    expect(JSON.stringify(audit.body)).not.toContain('5512345678');
  });

  it('the simulator shows what was sent, for development', async () => {
    const { app } = await setup('simulator');
    expect((await request(app).get('/api/sms/simulator').expect(200)).body).toEqual({ sent: [] });
    await request((await setup('twilio')).app)
      .get('/api/sms/simulator')
      .expect(404);
  });
});
