import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  generateKeyPair,
  verify,
  type CheckAnswer,
  type SignedEnvelope,
  type TracingStatus,
} from '@lazo/protocol';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { shelterIdentity } from '../../src/application/shelter-info.ts';
import {
  openDatabase,
  SqliteCandidateRefs,
  SqlitePublicFacts,
  SqliteResidents,
  SqliteTracingRequests,
} from '../../src/infrastructure/sqlite.ts';
import { RulesIntakeReader } from '../../src/infrastructure/rules-intake.ts';
import { cryptoRandom, randomToken, systemClock, uuidIds } from '../../src/infrastructure/system.ts';
import { shelterContainer } from '../../src/main/container.ts';
import { createApp } from '../../src/presentation/http/app.ts';
import { StaffSessions } from '../../src/presentation/http/staff-session.ts';
import { SHELTER } from '../support/world.ts';

const PASSCODE = 'test-passcode-123';
const SEARCH = { givenNames: 'María Guadalupe', firstSurname: 'Hernández', age: { years: 67 } };
const LUPE = { givenNames: 'Lupe', firstSurname: 'Hernández', age: { min: 65, max: 70 }, sex: 'female' };

async function setup(limits?: { check: number; status: number; requests: number }) {
  const dir = mkdtempSync(join(tmpdir(), 'lazo-shelter-'));
  const siteDir = join(dir, 'site');
  mkdirSync(join(siteDir, 'bridge'), { recursive: true });
  mkdirSync(join(siteDir, 'runtime'), { recursive: true });
  writeFileSync(join(siteDir, 'index.html'), '<!doctype html><title>t</title>');
  writeFileSync(join(siteDir, 'agent-manifest.json'), '{}');
  writeFileSync(join(siteDir, 'albergue_norte.network.json'), '{}');
  writeFileSync(join(siteDir, 'bridge', 'action-bridge.html'), '<!doctype html>');
  writeFileSync(join(siteDir, 'runtime', 'sandbox-worker.js'), '');
  writeFileSync(join(siteDir, 'styles.css'), '');

  const keys = await generateKeyPair();
  const db = openDatabase(join(dir, 'shelter.db'));
  const facts = {
    address: 'Gym B',
    hours: '24h',
    services: [],
    needs: ['Water'],
    doNotBring: [],
    updatedAt: new Date(0),
  };
  const container = shelterContainer(SHELTER, {
    residents: new SqliteResidents(db),
    requests: new SqliteTracingRequests(db),
    refs: new SqliteCandidateRefs(db, randomToken),
    facts: new SqlitePublicFacts(db, facts),
    ids: uuidIds,
    random: cryptoRandom,
    clock: systemClock,
    keys,
    intake: new RulesIntakeReader(),
  });
  const app = createApp({
    useCases: container,
    identity: shelterIdentity(SHELTER, keys.keyId, keys.publicKey),
    sessions: new StaffSessions(PASSCODE),
    siteDir,
    limits,
  });
  return { app, keys, db };
}

async function staffAgent(app: Awaited<ReturnType<typeof setup>>['app']) {
  const agent = request.agent(app);
  await agent.post('/api/staff/session').send({ passcode: PASSCODE }).expect(200);
  return agent;
}

describe('public API', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  it('publishes identity and info to any origin', async () => {
    const identity = await request(ctx.app).get('/.well-known/lazo-shelter.json').expect(200);
    expect(identity.headers['access-control-allow-origin']).toBe('*');
    expect(identity.body).toMatchObject({
      id: 'albergue-norte',
      keyId: ctx.keys.keyId,
      publicKey: ctx.keys.publicKey,
    });

    const info = await request(ctx.app).get('/api/info').expect(200);
    expect(info.body).toMatchObject({ name: SHELTER.name, needs: ['Water'], keyId: ctx.keys.keyId });
    expect(info.body.safetyNotice).toMatch(/never ask for money/);
  });

  it('answers preflights and signed checks across origins', async () => {
    const preflight = await request(ctx.app)
      .options('/api/check')
      .set('Origin', 'https://desk.example')
      .expect(204);
    expect(preflight.headers['access-control-allow-methods']).toContain('POST');

    const res = await request(ctx.app)
      .post('/api/check')
      .set('Origin', 'https://desk.example')
      .send(SEARCH)
      .expect(200);
    const envelope = res.body as SignedEnvelope<CheckAnswer>;
    expect(envelope.payload.result).toEqual({ status: 'no_confirmed_match' });
    expect((await verify(ctx.keys.publicKey, envelope)).ok).toBe(true);
  });

  it('rejects malformed checks', async () => {
    await request(ctx.app).post('/api/check').send({ givenNames: 'A', phone: '1' }).expect(400);
    await request(ctx.app)
      .post('/api/check')
      .set('Content-Type', 'application/json')
      .send('{bad')
      .expect(400);
  });

  it('limits how fast one connection can search', async () => {
    const limited = await setup({ check: 2, status: 2, requests: 1 });
    await request(limited.app).post('/api/check').send(SEARCH).expect(200);
    await request(limited.app).post('/api/check').send(SEARCH).expect(200);
    const third = await request(limited.app).post('/api/check').send(SEARCH).expect(429);
    expect(third.text).toMatch(/Too many requests/);
  });

  it('takes requests only from its own pages, and reports status by code', async () => {
    await request(ctx.app)
      .post('/api/requests')
      .set('Origin', 'https://evil.example')
      .send({ query: SEARCH, seeker: { contact: '555' } })
      .expect(403);
    await request(ctx.app).post('/api/requests').set('Content-Type', 'text/plain').send('x').expect(415);

    const left = await request(ctx.app)
      .post('/api/requests')
      .send({ query: SEARCH, seeker: { contact: '555 0101', relationship: 'son', message: 'Hola' } })
      .expect(201);
    expect(left.body.code).toMatch(/^LZ-/);

    const status = await request(ctx.app)
      .get(`/api/status/${left.body.code as string}`)
      .expect(200);
    expect((status.body as SignedEnvelope<TracingStatus>).payload.state).toBe('waiting');
    await request(ctx.app).get('/api/status/LZ-0000-0000').expect(404);
    await request(ctx.app).get('/api/status/nope').expect(400);
    await request(ctx.app)
      .post('/api/requests')
      .send({ query: { givenNames: 'M.' }, seeker: { contact: '1' } })
      .expect(400);
    await request(ctx.app).post('/api/requests').send({ nope: true }).expect(400);
  });

  it('serves the site with CORS on agent files, CSP on pages, and a frameable bridge', async () => {
    const manifest = await request(ctx.app).get('/agent-manifest.json').expect(200);
    expect(manifest.headers['access-control-allow-origin']).toBe('*');
    const network = await request(ctx.app).get('/albergue_norte.network.json').expect(200);
    expect(network.headers['access-control-allow-origin']).toBe('*');

    const page = await request(ctx.app).get('/').expect(200);
    expect(page.headers['content-security-policy']).toMatch(/frame-ancestors 'self'/);
    expect(page.headers['access-control-allow-origin']).toBeUndefined();
    expect(page.headers['x-frame-options']).toBeUndefined();
    // A partner's write window and the desk hand-off need window.opener across origins.
    expect(page.headers['cross-origin-opener-policy']).toBeUndefined();

    const bridge = await request(ctx.app).get('/bridge/action-bridge.html').expect(200);
    expect(bridge.headers['content-security-policy']).toMatch(/frame-ancestors \*/);

    const worker = await request(ctx.app).get('/runtime/sandbox-worker.js').expect(200);
    expect(worker.headers['content-security-policy']).toMatch(/default-src 'none'/);

    const css = await request(ctx.app).get('/styles.css').expect(200);
    expect(css.headers['access-control-allow-origin']).toBeUndefined();
    await request(ctx.app).get('/api/nothing').expect(404);
  });
});

describe('staff console API', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  it('needs the passcode', async () => {
    await request(ctx.app).get('/api/staff/residents').expect(401);
    const wrong = await request(ctx.app).post('/api/staff/session').send({ passcode: 'nope' }).expect(401);
    expect(wrong.body.error).toBe('wrong_passcode');
    const res = await request(ctx.app).post('/api/staff/session').send({ passcode: PASSCODE }).expect(200);
    expect(String(res.headers['set-cookie'])).toMatch(/HttpOnly; SameSite=Strict/);
  });

  it('refuses cross-origin staff calls even with a session', async () => {
    const agent = await staffAgent(ctx.app);
    await agent.post('/api/staff/residents').set('Origin', 'https://evil.example').send({}).expect(403);
  });

  it('runs a whole reunion: arrival, family request, ask, answer, family reads the reply', async () => {
    const agent = await staffAgent(ctx.app);
    const made = await agent
      .post('/api/staff/residents')
      .send({ ...LUPE, findability: 'ask_first' })
      .expect(201);
    const residentId = made.body.resident.id as string;
    expect(made.body.resident.findability).toBe('ask_first');

    // A search is told nothing (ask first), but the request reaches staff.
    const check = await request(ctx.app).post('/api/check').send(SEARCH).expect(200);
    expect(check.body.payload.result).toEqual({ status: 'no_confirmed_match' });
    const left = await request(ctx.app)
      .post('/api/requests')
      .send({
        query: SEARCH,
        seeker: { contact: '+52 55 1234 5678', relationship: 'son', message: 'Mamá, soy Luis' },
      })
      .expect(201);

    const queue = await agent.get('/api/staff/requests').expect(200);
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0].seeker.contact).toBe('+52 55 1234 5678');
    expect(queue.body[0].suggestions[0]).toMatchObject({ residentId, band: 'strong' });

    const requestId = queue.body[0].id as string;
    await agent.post(`/api/staff/requests/${requestId}/ask`).send({ residentId }).expect(200);
    await agent.post(`/api/staff/requests/${requestId}/ask`).send({ residentId }).expect(409);
    await agent
      .post(`/api/staff/requests/${requestId}/answer`)
      .send({ kind: 'connect', reply: 'Llámame al 55 8765 4321' })
      .expect(200);

    const status = await request(ctx.app)
      .get(`/api/status/${left.body.code as string}`)
      .expect(200);
    expect(status.body.payload).toMatchObject({ state: 'reply', reply: 'Llámame al 55 8765 4321' });
    expect((await agent.get('/api/staff/requests')).body).toEqual([]);
  });

  it('corrects people, records departures, closes requests and edits public facts', async () => {
    const agent = await staffAgent(ctx.app);
    const made = await agent
      .post('/api/staff/residents')
      .send({ ...LUPE, findability: 'open' })
      .expect(201);
    const id = made.body.resident.id as string;

    await agent
      .put(`/api/staff/residents/${id}`)
      .send({ ...LUPE, givenNames: 'Guadalupe', findability: 'open' })
      .expect(200);
    await agent
      .put('/api/staff/residents/nope')
      .send({ ...LUPE, findability: 'open' })
      .expect(404);
    await agent.put(`/api/staff/residents/${id}`).send({ bad: 1 }).expect(400);
    await agent.post('/api/staff/residents').send({ givenNames: '', findability: 'open' }).expect(400);
    await agent.post(`/api/staff/residents/${id}/presence`).send({ presence: 'transferred' }).expect(200);
    await agent.post(`/api/staff/residents/${id}/presence`).send({ presence: 'gone' }).expect(400);
    await agent.post('/api/staff/residents/nope/presence').send({ presence: 'left' }).expect(404);
    const list = await agent.get('/api/staff/residents').expect(200);
    expect(list.body[0]).toMatchObject({ presence: 'transferred', person: { givenNames: 'Guadalupe' } });

    const left = await request(ctx.app)
      .post('/api/requests')
      .send({ query: SEARCH, seeker: { contact: '1' } })
      .expect(201);
    const queue = await agent.get('/api/staff/requests');
    const requestId = queue.body[0].id as string;
    await agent.post(`/api/staff/requests/${requestId}/answer`).send({ kind: 'decline' }).expect(409);
    await agent.post(`/api/staff/requests/${requestId}/answer`).send({ kind: 'nonsense' }).expect(400);
    await agent.post(`/api/staff/requests/${requestId}/ask`).send({}).expect(400);
    await agent.post('/api/staff/requests/nope/ask').send({ residentId: id }).expect(404);
    await agent.post('/api/staff/requests/nope/answer').send({ kind: 'decline' }).expect(404);
    await agent.post('/api/staff/requests/nope/close').expect(404);
    await agent.post(`/api/staff/requests/${requestId}/close`).expect(200);
    const status = await request(ctx.app).get(`/api/status/${left.body.code as string}`);
    expect(status.body.payload.state).toBe('closed');

    const facts = {
      address: 'Gym C',
      hours: '8–20',
      services: ['Meals'],
      needs: ['Diapers', ' '],
      doNotBring: ['Clothes'],
    };
    const updated = await agent.put('/api/staff/facts').send(facts).expect(200);
    expect(updated.body).toMatchObject({ address: 'Gym C', needs: ['Diapers'] });
    await agent
      .put('/api/staff/facts')
      .send({ ...facts, address: ' ' })
      .expect(400);
    await agent.put('/api/staff/facts').send({ nope: 1 }).expect(400);
    expect((await request(ctx.app).get('/api/info')).body.address).toBe('Gym C');

    expect((await agent.get('/api/staff/session').expect(200)).body).toEqual({ signedIn: true });
    await agent.delete('/api/staff/session').expect(200);
    expect((await agent.get('/api/staff/session').expect(200)).body).toEqual({ signedIn: false });
    await agent.get('/api/staff/residents').expect(401);
  });

  it('registers a re-sent offline registration only once (same clientId)', async () => {
    const agent = await staffAgent(ctx.app);
    const body = { ...LUPE, findability: 'ask_first', clientId: 'device-1-0001' };
    const first = await agent.post('/api/staff/residents').send(body).expect(201);
    const again = await agent.post('/api/staff/residents').send(body).expect(201);
    expect(again.body.resident.id).toBe(first.body.resident.id);
    expect((await agent.get('/api/staff/residents')).body).toHaveLength(1);
    await agent
      .post('/api/staff/residents')
      .send({ ...body, clientId: 'bad id!' })
      .expect(400);
  });

  it('is off when no passcode is configured', () => {
    const sessions = new StaffSessions(undefined);
    expect(sessions.enabled).toBe(false);
    expect(sessions.signIn('anything')).toBeUndefined();
  });
});

describe('staff intake API', () => {
  it('reads a typed list into drafts with no model, and says photos and voice are off', async () => {
    const ctx = await setup();
    const agent = await staffAgent(ctx.app);
    expect((await agent.get('/api/staff/intake').expect(200)).body).toEqual({
      reader: 'rules',
      photo: false,
      voice: false,
    });

    const drafts = await agent
      .post('/api/staff/intake/text')
      .send({ text: 'Lupe Hernandes, ~68, F\n, como 60, H' })
      .expect(200);
    expect(drafts.body.reader).toBe('rules');
    expect(drafts.body.drafts[0].person).toMatchObject({
      givenNames: 'Lupe',
      firstSurname: 'Hernandes',
      age: { min: 65, max: 71 },
      sex: 'female',
    });
    expect(drafts.body.drafts[1].problem).toBe('no_name');
    // Drafts are never registered by themselves.
    expect((await agent.get('/api/staff/residents')).body).toEqual([]);

    await agent.post('/api/staff/intake/text').send({ text: ' ' }).expect(400);
    await agent
      .post('/api/staff/intake/photo')
      .set('Content-Type', 'image/jpeg')
      .send(Buffer.from([0xff, 0xd8, 0xff, 0]))
      .expect(503);
    await agent
      .post('/api/staff/intake/voice')
      .set('Content-Type', 'audio/wav')
      .send(Buffer.from('RIFF'))
      .expect(503);
    const heard = await agent
      .post('/api/staff/transcribe')
      .set('Content-Type', 'audio/wav')
      .send(Buffer.from('RIFF'))
      .expect(503);
    expect(heard.body.error).toBe('intake_off');
  });

  it('accepts media only from signed-in staff, and only media types', async () => {
    const ctx = await setup();
    await request(ctx.app)
      .post('/api/staff/intake/photo')
      .set('Content-Type', 'image/jpeg')
      .send(Buffer.from([0xff, 0xd8, 0xff]))
      .expect(401);
    const agent = await staffAgent(ctx.app);
    await agent.post('/api/staff/intake/photo').set('Content-Type', 'text/plain').send('x').expect(415);
  });
});

describe('SQLite persistence', () => {
  it('keeps people, requests, references and facts across reopen', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lazo-db-'));
    const file = join(dir, 'shelter.db');
    const now = new Date('2027-01-05T10:00:00Z');
    let db = openDatabase(file);
    new SqliteResidents(db).save({
      id: 'r1',
      person: { givenNames: 'Lupe', age: { kind: 'exact', years: 68 } },
      findability: 'open',
      presence: 'present',
      registeredAt: now,
      updatedAt: now,
    });
    const refs = new SqliteCandidateRefs(db, () => 'ref-1');
    expect(refs.issue('r1', now)).toBe('ref-1');
    new SqlitePublicFacts(db, {
      address: 'x',
      hours: '',
      services: [],
      needs: [],
      doNotBring: [],
      updatedAt: now,
    }).save({
      address: 'Gym B',
      hours: '24h',
      services: [],
      needs: ['Water'],
      doNotBring: [],
      updatedAt: now,
    });
    db.close();

    db = openDatabase(file);
    expect(new SqliteResidents(db).get('r1')?.person.age).toEqual({ kind: 'exact', years: 68 });
    expect(new SqliteResidents(db).get('nope')).toBeUndefined();
    expect(new SqliteCandidateRefs(db, () => 'x').resolve('ref-1', now)).toBe('r1');
    expect(
      new SqliteCandidateRefs(db, () => 'x').resolve('ref-1', new Date('2027-01-07T10:00:00Z')),
    ).toBeUndefined();
    const facts = new SqlitePublicFacts(db, {
      address: 'x',
      hours: '',
      services: [],
      needs: [],
      doNotBring: [],
      updatedAt: now,
    }).get();
    expect(facts).toMatchObject({ address: 'Gym B', needs: ['Water'] });
    expect(facts.updatedAt).toEqual(now);
    expect(new SqliteTracingRequests(db).get('nope')).toBeUndefined();
    db.close();
  });
});
