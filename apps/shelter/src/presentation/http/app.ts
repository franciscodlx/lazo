import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { serveAgentFacts, serveSite, type AgentFactsInput } from '@lazo/site-host';
import type { AuditTrail } from '../../application/audit.ts';
import type { CheckPerson } from '../../application/check-person.ts';
import type { CloseEmergency } from '../../application/retention.ts';
import type { ReadIntake, TranscribeVoice } from '../../application/intake.ts';
import type {
  CorrectResident,
  ListResidents,
  RecordPresence,
  RegisterResident,
} from '../../application/residents.ts';
import type { GetShelterInfo, UpdatePublicFacts } from '../../application/shelter-info.ts';
import type {
  AskResidentAboutRequest,
  CloseTracingRequest,
  ListOpenRequests,
  RecordResidentAnswer,
} from '../../application/staff-queue.ts';
import type { GetTracingStatus, LeaveTracingRequest } from '../../application/tracing.ts';
import type { Resident } from '../../domain/resident.ts';
import { auditKey, auditStaff } from './audit-middleware.ts';
import { liteRouter } from './lite.ts';
import { mcpHandler } from './mcp.ts';
import { smsRouter, type SmsRoutesOptions } from './sms-routes.ts';
import { personDto, queueItemDto, residentDto } from './dto.ts';
import { RateLimiter } from './rate-limit.ts';
import { AnswerSchema, FactsSchema, LeaveRequestSchema, ResidentInputSchema, toPerson } from './schemas.ts';
import { readCookie, SESSION_COOKIE, type StaffSessions } from './staff-session.ts';

/**
 * What the published demo access may not do (ADR 0022): correct or move people others rely on,
 * change the place's public facts, close the emergency, or send photos, voice or text to a model.
 */
export const DEMO_REFUSED: ReadonlySet<string> = new Set([
  'PUT /residents/:id',
  'POST /residents/:id/presence',
  'PUT /facts',
  'POST /emergency/close',
  'POST /intake/photo',
  'POST /intake/voice',
  'POST /intake/text',
  'POST /transcribe',
]);

/** The use cases the HTTP layer drives. `main` supplies them (see `shelterContainer`). */
export interface ShelterUseCases {
  readonly shelter: { readonly id: string };
  readonly shelterInfo: GetShelterInfo;
  readonly updateFacts: UpdatePublicFacts;
  readonly checkPerson: CheckPerson;
  readonly leaveRequest: LeaveTracingRequest;
  readonly tracingStatus: GetTracingStatus;
  readonly registerResident: RegisterResident;
  readonly correctResident: CorrectResident;
  readonly recordPresence: RecordPresence;
  readonly listResidents: ListResidents;
  readonly openRequests: ListOpenRequests;
  readonly askResident: AskResidentAboutRequest;
  readonly recordAnswer: RecordResidentAnswer;
  readonly closeRequest: CloseTracingRequest;
  readonly readIntake: ReadIntake;
  readonly transcribeVoice: TranscribeVoice;
  /** What intake can read here: which reader, and whether photos and voice are on. */
  readonly intakeCapabilities: { readonly reader: string; readonly photo: boolean; readonly voice: boolean };
  readonly audit: AuditTrail;
  readonly closeEmergency: CloseEmergency;
}

export interface AppOptions {
  readonly useCases: ShelterUseCases;
  readonly identity: object;
  /** What this place tells the NANDA Index (ADR 0018), served at /agentfacts. */
  readonly agentFacts?: AgentFactsInput;
  readonly sessions: StaffSessions;
  /** The built site for this shelter (see scripts/build-site.ts). */
  readonly siteDir: string;
  /** Trust X-Forwarded-For from one proxy hop (Cloudflare tunnel in production). */
  readonly trustProxy?: boolean;
  readonly secureCookies?: boolean;
  readonly limits?: { check: number; status: number; requests: number };
  /** The site-funded model router (llm_router.base_url), mounted at /api/llm/v1 (ADR 0008). */
  readonly llm?: express.Router;
  /** Speak instead of typing (ADR 0012), mounted at /api/voice. */
  readonly voice?: express.Router;
  /** Families without data (ADR 0020): the light page at /c always; texts when a provider is on. */
  readonly placeName?: string;
  readonly sms?:
    (Omit<SmsRoutesOptions, 'placeName' | 'perNumber'> & { readonly number: string }) | undefined;
}

const MINUTE = 60_000;
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'audio/wav', 'audio/x-wav'];
/** Staff uploads: a phone photo of a list, or up to two minutes of 16 kHz speech. */
const media = express.raw({ type: MEDIA_TYPES, limit: '9mb' });

export function createApp(options: AppOptions): express.Express {
  const { useCases: uc, sessions } = options;
  const limits = options.limits ?? { check: 30, status: 30, requests: 5 };
  const checkLimiter = new RateLimiter(limits.check, MINUTE);
  const statusLimiter = new RateLimiter(limits.status, MINUTE);
  const requestLimiter = new RateLimiter(limits.requests, 10 * MINUTE);

  const app = express();
  app.disable('x-powered-by');
  if (options.trustProxy === true) app.set('trust proxy', 1);
  app.use(
    helmet({
      // Pages set their own CSP in site.ts; the bridge must be frameable by any agentic site.
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginResourcePolicy: false,
      crossOriginEmbedderPolicy: false,
      // Partner write windows and the desk hand-off talk through window.opener across origins;
      // helmet's default COOP (same-origin) would cut that link.
      crossOriginOpenerPolicy: false,
    }),
  );
  // The model router takes whole conversations, so it parses its own (larger) bodies first.
  if (options.llm !== undefined) app.use('/api/llm/v1', options.llm);
  if (options.voice !== undefined) app.use('/api/voice', options.voice);
  // Text messages post forms (ADR 0020): parsed by their own router, before the JSON parser.
  if (options.sms !== undefined) {
    app.use(
      '/api/sms',
      smsRouter({
        ...options.sms,
        placeName: options.placeName ?? uc.shelter.id,
        perNumber: new RateLimiter(10, 60 * MINUTE),
      }),
    );
  }
  app.use(
    liteRouter({
      placeName: options.placeName ?? uc.shelter.id,
      status: uc.tracingStatus,
      limiter: statusLimiter,
      smsNumber: options.sms?.number,
    }),
  );
  // A spreadsheet pasted or opened in the console may be up to 40 000 characters (ADR 0015).
  app.use('/api/staff/intake/text', express.json({ limit: '96kb' }));
  app.use(express.json({ limit: '16kb' }));

  // --- Public API: any agentic site, any origin (no cookies, no credentials) -------------------
  const cors = (req: Request, res: Response, next: NextFunction) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  };
  const limited = (limiter: RateLimiter) => (req: Request, res: Response, next: NextFunction) => {
    if (limiter.take(req.ip ?? 'unknown')) {
      next();
      return;
    }
    res
      .status(429)
      .type('text/plain')
      .send('Too many requests from this connection. Please wait a minute and try again.');
  };

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/.well-known/lazo-shelter.json', cors, (_req, res) => {
    res.json(options.identity);
  });
  if (options.agentFacts !== undefined) serveAgentFacts(app, options.agentFacts);

  // Read-only MCP for agents outside the browser (ADR 0018). Each MCP call is an HTTP request, so
  // it gets three times the searches' budget: initialize, list and call.
  const mcpLimiter = new RateLimiter(limits.check * 3, MINUTE);
  const mcpCors = (req: Request, res: Response, next: NextFunction) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Accept, Mcp-Protocol-Version');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  };
  app.options('/mcp', mcpCors);
  app.post('/mcp', mcpCors, limited(mcpLimiter), mcpHandler(uc.shelter.id, uc));
  app.all('/mcp', (_req, res) => {
    res.status(405).set('Allow', 'POST').json({ error: 'post_only' });
  });

  // The audit chain's head, signed: anyone may keep copies to prove history was not rewritten.
  // Families without data (ADR 0020): the light page, and the place's SMS number if it has one.
  app.get('/api/channels', cors, (_req, res) => {
    res.json({ lite: '/c', sms: options.sms?.number ?? null });
  });
  app.get('/api/audit/head', cors, async (_req, res) => {
    res.json(await uc.audit.signedHead());
  });
  app.get('/api/info', cors, (_req, res) => {
    res.json(uc.shelterInfo.execute());
  });
  app.options('/api/check', cors);
  app.options('/api/status/:code', cors);
  app.post('/api/check', cors, limited(checkLimiter), async (req, res) => {
    const answer = await uc.checkPerson.execute(req.body);
    if (!answer.ok) {
      res.status(400).json({ error: answer.error });
      return;
    }
    res.json(answer.value);
  });
  app.get('/api/status/:code', cors, limited(statusLimiter), async (req, res) => {
    const status = await uc.tracingStatus.execute(String(req.params['code']));
    if (!status.ok) {
      res.status(status.error === 'not_found' ? 404 : 400).json({ error: status.error });
      return;
    }
    res.json(status.value);
  });

  // --- Same-origin calls: the shelter's own pages and its bridge window. A cross-site form post
  // carries a foreign Origin and is refused; bodies must be JSON, which forms cannot send. ------
  const sameOrigin = (req: Request, res: Response, next: NextFunction) => {
    const origin = req.get('origin');
    if (origin !== undefined && origin !== `${req.protocol}://${req.get('host') ?? ''}`) {
      res.status(403).json({ error: 'cross_origin' });
      return;
    }
    const hasBody = Number(req.get('content-length') ?? 0) > 0 || req.get('transfer-encoding') !== undefined;
    // JSON, or the photo and voice uploads of staff intake: types a cross-site form cannot send.
    if (hasBody && !req.is(['application/json', ...MEDIA_TYPES])) {
      res.status(415).json({ error: 'json_required' });
      return;
    }
    next();
  };

  app.post('/api/requests', sameOrigin, limited(requestLimiter), async (req, res) => {
    const parsed = LeaveRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_request' });
      return;
    }
    const left = await uc.leaveRequest.execute({
      query: parsed.data.query,
      ref: parsed.data.ref,
      seeker: parsed.data.seeker,
    });
    if (!left.ok) {
      res.status(400).json({ error: left.error });
      return;
    }
    res.status(201).json(left.value);
  });

  // --- Staff console --------------------------------------------------------------------------
  const staff = express.Router();
  staff.use(sameOrigin);
  staff.use(auditStaff(uc.audit));
  staff.post('/session', (req, res) => {
    const body = req.body as { passcode?: unknown };
    const token = typeof body.passcode === 'string' ? sessions.signIn(body.passcode) : undefined;
    if (token === undefined) {
      res.status(401).json({ error: sessions.enabled ? 'wrong_passcode' : 'staff_disabled' });
      return;
    }
    res.locals['staffToken'] = token;
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: options.secureCookies === true,
      path: '/api/staff',
      maxAge: 12 * 60 * MINUTE,
    });
    res.json({ signedIn: true });
  });
  // Asking "am I signed in?" is not an error: the console starts with it.
  staff.get('/session', (req, res) => {
    const role = sessions.roleOf(readCookie(req.get('cookie'), SESSION_COOKIE));
    res.json(role === undefined ? { signedIn: false } : { signedIn: true, demo: role === 'demo' });
  });
  staff.use((req, res, next) => {
    const role = sessions.roleOf(readCookie(req.get('cookie'), SESSION_COOKIE));
    if (role === undefined) {
      res.status(401).json({ error: 'sign_in_required' });
      return;
    }
    // The published demo access (ADR 0022) never changes what others rely on, and never spends AI.
    if (role === 'demo' && DEMO_REFUSED.has(auditKey(req.method, req.originalUrl).key)) {
      res.status(403).json({ error: 'not_in_demo' });
      return;
    }
    next();
  });
  staff.delete('/session', (req, res) => {
    sessions.signOut(readCookie(req.get('cookie'), SESSION_COOKIE));
    res.clearCookie(SESSION_COOKIE, { path: '/api/staff' });
    res.json({ signedIn: false });
  });

  staff.get('/residents', (_req, res) => {
    res.json(uc.listResidents.execute().map(residentDto));
  });
  staff.post('/residents', (req, res) => {
    const parsed = ResidentInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_resident' });
      return;
    }
    const made = uc.registerResident.execute({
      person: toPerson(parsed.data),
      findability: parsed.data.findability,
      clientId: parsed.data.clientId,
    });
    if (!made.ok) {
      res.status(400).json({ error: made.error });
      return;
    }
    res.locals['auditSubject'] = made.value.resident.id;
    res
      .status(201)
      .json({ resident: residentDto(made.value.resident), lookingForThem: made.value.lookingForThem });
  });
  staff.put('/residents/:id', (req, res) => {
    const parsed = ResidentInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_resident' });
      return;
    }
    const made = uc.correctResident.execute(req.params.id, {
      person: toPerson(parsed.data),
      findability: parsed.data.findability,
    });
    if (!made.ok) {
      res.status(made.error === 'not_found' ? 404 : 400).json({ error: made.error });
      return;
    }
    res.json({ resident: residentDto(made.value.resident), lookingForThem: made.value.lookingForThem });
  });
  staff.post('/residents/:id/presence', (req, res) => {
    const presence = (req.body as { presence?: unknown }).presence;
    if (presence !== 'present' && presence !== 'transferred' && presence !== 'left') {
      res.status(400).json({ error: 'invalid_presence' });
      return;
    }
    const updated = uc.recordPresence.execute(req.params.id, presence);
    if (!updated.ok) {
      res.status(404).json({ error: updated.error });
      return;
    }
    res.json(residentDto(updated.value));
  });

  staff.get('/requests', (_req, res) => {
    const residents = new Map<string, Resident>(uc.listResidents.execute().map((r) => [r.id, r]));
    res.json(uc.openRequests.execute().map((item) => queueItemDto(item, residents)));
  });
  staff.post('/requests/:id/ask', (req, res) => {
    const residentId = (req.body as { residentId?: unknown }).residentId;
    if (typeof residentId !== 'string') {
      res.status(400).json({ error: 'invalid_resident' });
      return;
    }
    const asked = uc.askResident.execute(req.params.id, residentId);
    if (!asked.ok) {
      res.status(asked.error.endsWith('not_found') ? 404 : 409).json({ error: asked.error });
      return;
    }
    res.json({ state: asked.value.state });
  });
  staff.post('/requests/:id/answer', (req, res) => {
    const parsed = AnswerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_answer' });
      return;
    }
    const answered = uc.recordAnswer.execute(req.params.id, parsed.data);
    if (!answered.ok) {
      res.status(answered.error === 'request_not_found' ? 404 : 409).json({ error: answered.error });
      return;
    }
    res.json({ state: answered.value.state });
  });
  staff.post('/requests/:id/close', (req, res) => {
    const closed = uc.closeRequest.execute(req.params.id);
    if (!closed.ok) {
      res.status(404).json({ error: closed.error });
      return;
    }
    res.json({ state: closed.value.state });
  });
  staff.get('/intake', (_req, res) => {
    res.json(uc.intakeCapabilities);
  });
  const intakeReply = (res: Response, result: Awaited<ReturnType<ReadIntake['execute']>>) => {
    if (!result.ok) {
      res
        .status(result.error === 'unreadable' ? 502 : result.error === 'intake_off' ? 503 : 400)
        .json({ error: result.error });
      return;
    }
    res.json({
      reader: result.value.reader,
      transcript: result.value.transcript,
      drafts: result.value.drafts.map((d) => ({
        ...d,
        person: d.person === undefined ? undefined : personDto(d.person),
      })),
    });
  };
  staff.post('/intake/photo', media, async (req, res) => {
    intakeReply(res, await uc.readIntake.execute({ kind: 'image', bytes: bodyBytes(req) }));
  });
  staff.post('/intake/voice', media, async (req, res) => {
    intakeReply(res, await uc.readIntake.execute({ kind: 'voice', wav: bodyBytes(req) }));
  });
  staff.post('/intake/text', async (req, res) => {
    const text = (req.body as { text?: unknown }).text;
    intakeReply(
      res,
      await uc.readIntake.execute({ kind: 'text', text: typeof text === 'string' ? text : '' }),
    );
  });
  staff.post('/transcribe', media, async (req, res) => {
    const heard = await uc.transcribeVoice.execute(bodyBytes(req));
    if (!heard.ok) {
      res
        .status(heard.error === 'unreadable' ? 502 : heard.error === 'intake_off' ? 503 : 400)
        .json({ error: heard.error });
      return;
    }
    res.json({ text: heard.value });
  });
  staff.put('/facts', (req, res) => {
    const parsed = FactsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_facts' });
      return;
    }
    const updated = uc.updateFacts.execute(parsed.data);
    if (!updated.ok) {
      res.status(400).json({ error: updated.error });
      return;
    }
    res.json(uc.shelterInfo.execute());
  });
  // Long-term trust (ADR 0014): the chain's state for staff, closing the emergency.
  staff.get('/audit', (_req, res) => {
    res.json(uc.audit.report(50));
  });
  staff.post('/emergency/close', (req, res) => {
    const body = req.body as { confirm?: unknown };
    if (body.confirm !== true) {
      res.status(400).json({ error: 'confirm_required' });
      return;
    }
    const closed = uc.closeEmergency.execute();
    if (!closed.ok) {
      res.status(409).json({ error: closed.error });
      return;
    }
    res.json(closed.value);
  });
  app.use('/api/staff', staff);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  serveSite(app, options.siteDir);

  // Last: unexpected errors never leak details.
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = (error as { status?: number }).status;
    if (status === 400 || status === 413) {
      res.status(status).json({ error: 'bad_request' });
      return;
    }
    res.status(500).json({ error: 'internal' });
  });
  return app;
}

function bodyBytes(req: Request): Uint8Array {
  return Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : new Uint8Array();
}
