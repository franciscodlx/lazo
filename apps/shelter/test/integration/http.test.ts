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
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shelterIdentity } from '../../src/application/shelter-info.ts';
import {
  openDatabase,
  SqliteAuditLog,
  SqliteCandidateRefs,
  SqliteLifecycle,
  SqlitePublicFacts,
  SqliteResidents,
  SqliteTracingRequests,
} from '../../src/infrastructure/sqlite.ts';
import { RulesIntakeReader } from '../../src/infrastructure/rules-intake.ts';
import { cryptoRandom, randomToken, systemClock, uuidIds } from '../../src/infrastructure/system.ts';
import { shelterAgentFacts } from '../../src/main/agent-facts.ts';
import { shelterContainer } from '../../src/main/container.ts';
import { DEFAULT_RETENTION } from '../../src/domain/retention.ts';
import { createApp } from '../../src/presentation/http/app.ts';
import { StaffSessions } from '../../src/presentation/http/staff-session.ts';
import { SHELTER } from '../support/world.ts';

const PASSCODE = 'test-passcode-123';
const DEMO_PASSCODE = 'judges-demo-123';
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
    audit: new SqliteAuditLog(db),
    lifecycle: new SqliteLifecycle(db),
  });
  const app = createApp({
    useCases: container,
    identity: shelterIdentity(SHELTER, keys.keyId, keys.publicKey),
    agentFacts: shelterAgentFacts(SHELTER, 'albergue_norte', keys.publicKey, DEFAULT_RETENTION),
    sessions: new StaffSessions(PASSCODE, Date.now, DEMO_PASSCODE),
    siteDir,
    limits,
  });
  return { app, keys, db, container };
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

    expect((await agent.get('/api/staff/session').expect(200)).body).toEqual({ signedIn: true, demo: false });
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

describe('long-term trust (ADR 0014)', () => {
  it('chains every staff change, without names, and publishes the signed head', async () => {
    const ctx = await setup();
    await request(ctx.app).post('/api/staff/session').send({ passcode: 'wrong-passcode' }).expect(401);
    const staff = await staffAgent(ctx.app);
    const made = await staff
      .post('/api/staff/residents')
      .send({ givenNames: 'Lupe', firstSurname: 'Hernández', findability: 'ask_first' })
      .expect(201);
    const id = (made.body as { resident: { id: string } }).resident.id;
    await staff.post(`/api/staff/residents/${id}/presence`).send({ presence: 'left' }).expect(200);
    await staff.get('/api/staff/residents').expect(200);

    const report = (await staff.get('/api/staff/audit').expect(200)).body as {
      length: number;
      intact: boolean;
      head: string;
      recent: { action: string; subject?: string; actor?: string }[];
    };
    expect(report.intact).toBe(true);
    expect(report.recent.map((r) => r.action)).toEqual([
      'resident.presence_changed',
      'resident.registered',
      'staff.signed_in',
      'staff.sign_in_failed',
    ]);
    expect(report.recent[0]?.subject).toBe(id);
    expect(report.recent[0]?.actor).toMatch(/^s-/);
    expect(report.recent[3]?.actor).toMatch(/^ip-/);
    expect(JSON.stringify(report)).not.toContain('Lupe');

    const head = (await request(ctx.app).get('/api/audit/head').expect(200)).body as SignedEnvelope<{
      seq: number;
      head: string;
    }>;
    expect(head.payload).toMatchObject({ seq: report.length, head: report.head });
    expect((await verify(ctx.keys.publicKey, head)).ok).toBe(true);

    // Someone with the database file rewrites history: the chain says where.
    ctx.db.prepare("UPDATE audit_log SET subject = 'x' WHERE seq = 2").run();
    expect((await staff.get('/api/staff/audit').expect(200)).body).toMatchObject({
      intact: false,
      brokenAt: 2,
    });
  });

  it('closing the emergency stops new requests, is said in public, and needs a confirmation', async () => {
    const ctx = await setup();
    const staff = await staffAgent(ctx.app);
    await staff.post('/api/staff/emergency/close').send({}).expect(400);
    const closed = (await staff.post('/api/staff/emergency/close').send({ confirm: true }).expect(200))
      .body as {
      closedAt: string;
      deleteAfter: string;
    };
    expect(Date.parse(closed.deleteAfter) - Date.parse(closed.closedAt)).toBe(14 * 86_400_000);
    await staff.post('/api/staff/emergency/close').send({ confirm: true }).expect(409);
    expect((await request(ctx.app).get('/api/info').expect(200)).body).toMatchObject({ closing: closed });
    expect(
      (
        await request(ctx.app)
          .post('/api/requests')
          .send({ query: SEARCH, seeker: { contact: '555 0101' } })
          .expect(400)
      ).body,
    ).toEqual({ error: 'place_closed' });
    const actions = (
      (await staff.get('/api/staff/audit').expect(200)).body as { recent: { action: string }[] }
    ).recent.map((r) => r.action);
    expect(actions[0]).toBe('emergency.closed');
  });

  it('deletes people who left and finished requests after the keep period, in SQLite', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lazo-retention-'));
    const db = openDatabase(join(dir, 'shelter.db'));
    const old = new Date('2026-01-01T00:00:00Z');
    const residents = new SqliteResidents(db);
    residents.save({
      id: 'gone',
      person: { givenNames: 'A' },
      findability: 'open',
      presence: 'left',
      registeredAt: old,
      updatedAt: old,
      clientId: 'device-1',
    });
    residents.save({
      id: 'here',
      person: { givenNames: 'B' },
      findability: 'open',
      presence: 'present',
      registeredAt: old,
      updatedAt: old,
    });
    const refs = new SqliteCandidateRefs(db, () => 'ref-gone');
    refs.issue('gone', new Date());
    const requests = new SqliteTracingRequests(db);
    requests.save({
      id: 'q1',
      code: 'LZ-1',
      sought: { givenNames: 'A' },
      seeker: { contact: '1', relationship: '', message: '' },
      state: 'closed',
      ruledOut: [],
      createdAt: old,
      updatedAt: old,
    });
    const audit = new SqliteAuditLog(db);
    const container = shelterContainer(SHELTER, {
      residents,
      requests,
      refs,
      facts: new SqlitePublicFacts(db, {
        address: '',
        hours: '',
        services: [],
        needs: [],
        doNotBring: [],
        updatedAt: old,
      }),
      ids: uuidIds,
      random: cryptoRandom,
      clock: systemClock,
      keys: ctxKeys,
      intake: new RulesIntakeReader(),
      audit,
      lifecycle: new SqliteLifecycle(db),
    });
    expect(container.purgeExpired.execute()).toEqual({ residents: 1, requests: 1, everything: false });
    expect(residents.all().map((r) => r.id)).toEqual(['here']);
    expect(residents.byClientId('device-1')).toBeUndefined();
    expect(refs.resolve('ref-gone', new Date())).toBeUndefined();
    expect(requests.all()).toEqual([]);
    expect(audit.last()).toMatchObject({
      action: 'data.purged',
      subject: '1 people, 1 requests',
      actor: 'retention',
    });
    expect(container.purgeExpired.execute()).toEqual({ residents: 0, requests: 0, everything: false });
  });
});

const ctxKeys = await generateKeyPair();

describe('audit log robustness', () => {
  it('two writers on one database (server and rotation command) keep one intact chain', async () => {
    const { AuditTrail } = await import('../../src/application/audit.ts');
    const { verifyChain } = await import('../../src/domain/audit.ts');
    const { Ed25519Signer, sha256 } = await import('../../src/infrastructure/system.ts');
    const file = join(mkdtempSync(join(tmpdir(), 'lazo-audit-')), 'shelter.db');
    const signer = new Ed25519Signer(ctxKeys);
    const a = new AuditTrail(new SqliteAuditLog(openDatabase(file)), systemClock, sha256, signer, 'x');
    const b = new AuditTrail(new SqliteAuditLog(openDatabase(file)), systemClock, sha256, signer, 'x');
    for (let i = 0; i < 10; i++) {
      a.record({ action: 'facts.updated' });
      b.record({ action: 'key.rotated', actor: 'operator' });
    }
    const all = new SqliteAuditLog(openDatabase(file)).all();
    expect(all).toHaveLength(20);
    expect(verifyChain(all, sha256)).toMatchObject({ intact: true, length: 20 });
  });

  it('a failed audit write does not take the server down or change the answer', async () => {
    const { auditStaff } = await import('../../src/presentation/http/audit-middleware.ts');
    const express = (await import('express')).default;
    const app = express();
    const broken = {
      record: () => {
        throw new Error('disk full');
      },
    } as unknown as Parameters<typeof auditStaff>[0];
    app.use('/api/staff', auditStaff(broken));
    app.put('/api/staff/facts', (_req, res) => {
      res.json({ ok: true });
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect((await request(app).put('/api/staff/facts').expect(200)).body).toEqual({ ok: true });
      await request(app).put('/api/staff/facts').expect(200);
      expect(logged).toHaveBeenCalledTimes(2);
    } finally {
      logged.mockRestore();
    }
  });
});

describe('spreadsheet intake (ADR 0015)', () => {
  it('reads a 250-row CSV by rules, past the 16 kB body limit, with no model', async () => {
    const ctx = await setup();
    const staff = await staffAgent(ctx.app);
    const body = Array.from(
      { length: 250 },
      (_v, i) =>
        `Persona${i};Apellido${i};Segundo${i};${20 + (i % 60)};F;Colonia Centro de la ciudad número ${i}`,
    ).join('\n');
    const text = `Nombre;Apellido paterno;Apellido materno;Edad;Sexo;Procedencia\n${body}`;
    expect(text.length).toBeGreaterThan(16_000);
    const read = await staff.post('/api/staff/intake/text').send({ text }).expect(200);
    const result = read.body as { reader: string; drafts: { row: { givenNames: string; sex: string } }[] };
    expect(result.reader).toBe('table');
    expect(result.drafts).toHaveLength(250);
    expect(result.drafts[249]?.row).toMatchObject({ givenNames: 'Persona249', sex: 'female' });
    await staff
      .post('/api/staff/intake/text')
      .send({ text: `Nombre,Edad\n${'x,1\n'.repeat(12_000)}` })
      .expect(400);
  });
});

describe('NANDA AgentFacts and MCP (ADR 0018)', () => {
  it('publishes AgentFacts v1 with a did:key tied to the signing key', async () => {
    const { AgentFactsV1 } = await import('../../../../packages/site-host/test/agentfacts-v1.ts');
    const { didKeyFromEd25519 } = await import('@lazo/site-host');
    const ctx = await setup();
    const facts = (await request(ctx.app).get('/agentfacts').set('Host', 'norte.example').expect(200))
      .body as {
      provider: { did: string };
      endpoints: { static: string[] };
      skills: { id: string }[];
    };
    expect(AgentFactsV1.safeParse(facts).success).toBe(true);
    expect(facts.provider.did).toBe(didKeyFromEd25519(ctx.keys.publicKey.x));
    expect(facts.endpoints.static).toContain('http://norte.example/mcp');
    expect(facts.skills.map((s) => s.id)).toEqual([
      'check_person',
      'get_shelter_info',
      'request_status',
      'leave_request',
    ]);
  });

  it('answers a real MCP client with the same signed, privacy-preserving answers as the web', async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StreamableHTTPClientTransport } =
      await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
    const { createServer } = await import('node:http');
    const ctx = await setup();
    const staff = await staffAgent(ctx.app);
    await staff
      .post('/api/staff/residents')
      .send({ givenNames: 'Lupe', firstSurname: 'Hernández', age: { years: 67 }, findability: 'ask_first' })
      .expect(201);
    await staff
      .post('/api/staff/residents')
      .send({
        givenNames: 'Jimena',
        firstSurname: 'Vaes',
        secondSurname: 'Kiroz',
        age: { years: 34 },
        findability: 'open',
      })
      .expect(201);
    const server = createServer(ctx.app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as { port: number };
    const client = new Client({ name: 'lazo-test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
    try {
      const tools = await client.listTools();
      expect(tools.tools.map((t) => t.name).sort()).toEqual([
        'check_person',
        'get_shelter_info',
        'request_status',
      ]);
      expect(tools.tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);

      const text = (r: unknown) =>
        JSON.parse(
          (r as { content: { text: string }[] }).content[0]?.text ?? '{}',
        ) as SignedEnvelope<CheckAnswer>;
      const found = text(
        await client.callTool({
          name: 'check_person',
          arguments: { givenNames: 'Ximena', firstSurname: 'Báez', secondSurname: 'Quiroz', ageYears: 34 },
        }),
      );
      expect(found.payload.result.status).toBe('possible_match');
      expect((await verify(ctx.keys.publicKey, found)).ok).toBe(true);
      expect(JSON.stringify(found)).not.toMatch(/Jimena|Vaes|Kiroz/);

      const hidden = text(
        await client.callTool({
          name: 'check_person',
          arguments: { givenNames: 'María Guadalupe', firstSurname: 'Hernández', ageYears: 67 },
        }),
      );
      expect(hidden.payload.result.status).toBe('no_confirmed_match');

      // Too vague to search: a signed refusal, as on the web, so nobody can enumerate the list.
      const vague = text(await client.callTool({ name: 'check_person', arguments: { givenNames: 'M' } }));
      expect(vague.payload.result.status).toBe('refused');
      const unknown = await client.callTool({ name: 'request_status', arguments: { code: 'LZ-0000-0000' } });
      expect(unknown.isError).toBe(true);
      const info = JSON.parse(
        (
          (await client.callTool({ name: 'get_shelter_info', arguments: {} })) as {
            content: { text: string }[];
          }
        ).content[0]?.text ?? '{}',
      ) as { needs: string[] };
      expect(info.needs).toEqual(['Water']);
    } finally {
      await client.close();
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      );
    }
    await request(ctx.app).get('/mcp').expect(405);
  });
});

describe("judges' demo access (ADR 0022)", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  it('registers people and handles requests, but refuses what others rely on', async () => {
    const demo = request.agent(ctx.app);
    await demo.post('/api/staff/session').send({ passcode: DEMO_PASSCODE }).expect(200);
    expect((await demo.get('/api/staff/session').expect(200)).body).toEqual({ signedIn: true, demo: true });

    const made = await demo
      .post('/api/staff/residents')
      .send({ givenNames: 'Judge', firstSurname: 'Demo', findability: 'open' })
      .expect(201);
    const id = (made.body as { resident: { id: string } }).resident.id;
    await demo.get('/api/staff/requests').expect(200);
    await demo.get('/api/staff/audit').expect(200);

    for (const [method, path, body] of [
      [
        'put',
        `/api/staff/residents/${id}`,
        { givenNames: 'Changed', firstSurname: 'Demo', findability: 'open' },
      ],
      ['post', `/api/staff/residents/${id}/presence`, { presence: 'left' }],
      ['put', '/api/staff/facts', {}],
      ['post', '/api/staff/emergency/close', { confirm: true }],
      ['post', '/api/staff/intake/text', { text: 'Ana López, 30' }],
    ] as const) {
      const refused = await demo[method](path).send(body).expect(403);
      expect(refused.body).toEqual({ error: 'not_in_demo' });
    }

    // The real passcode still does everything.
    const staff = await staffAgent(ctx.app);
    expect((await staff.get('/api/staff/session').expect(200)).body).toEqual({ signedIn: true, demo: false });
    await staff.post(`/api/staff/residents/${id}/presence`).send({ presence: 'left' }).expect(200);
    // Closing works now, so the demo session did not close it.
    await staff.post('/api/staff/emergency/close').send({ confirm: true }).expect(200);
  });
});
