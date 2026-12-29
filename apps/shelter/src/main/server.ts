/**
 * Runs one shelter's site: `SHELTER=albergue-norte PORT=7331 node … server.ts`.
 * Data lives in `$DATA_DIR/<shelter>/` (SQLite + the Ed25519 key); the built site in
 * `dist/sites/<shelter>/` (see scripts/build-site.ts).
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fallbackFromEnv, llmRouter, voiceFallbackFromEnv, voiceRouter } from '@lazo/llm-proxy';
import { shelterIdentity } from '../application/shelter-info.ts';
import {
  fallbackIntakeFrom,
  loadShelterConfig,
  productionProblems,
  requestLimits,
  retentionPolicy,
} from '../infrastructure/config.ts';
import { loadOrCreateKeys, loadSuccession } from '../infrastructure/keys.ts';
import {
  openDatabase,
  SqliteAuditLog,
  SqliteCandidateRefs,
  SqliteLifecycle,
  SqlitePublicFacts,
  SqliteResidents,
  SqliteSmsOutbox,
  SqliteTracingRequests,
} from '../infrastructure/sqlite.ts';
import {
  SimulatedSms,
  smsProblems,
  smsSettings,
  TwilioSms,
  validTwilioSignature,
} from '../infrastructure/sms.ts';
import { MuseIntakeReader, MuseSpeechToText, OpenAiSpeechToText } from '../infrastructure/muse-intake.ts';
import {
  FallbackIntakeReader,
  FallbackSpeechToText,
  type IntakeReader,
  type SpeechToText,
} from '../application/intake.ts';
import { RulesIntakeReader } from '../infrastructure/rules-intake.ts';
import { cryptoRandom, randomToken, systemClock, uuidIds } from '../infrastructure/system.ts';
import { createApp } from '../presentation/http/app.ts';
import { StaffSessions } from '../presentation/http/staff-session.ts';
import { shelterAgentFacts } from './agent-facts.ts';
import { shelterContainer } from './container.ts';

const appRoot = resolve(import.meta.dirname, '../..');
const shelterId = process.env['SHELTER'] ?? 'albergue-norte';
const port = Number(process.env['PORT'] ?? 7331);
const dataDir = resolve(process.env['DATA_DIR'] ?? join(appRoot, '.data'), shelterId);
const siteDir = resolve(process.env['SITE_DIR'] ?? join(appRoot, 'dist/sites', shelterId));
const production = process.env['NODE_ENV'] === 'production';
const sheltersDir = resolve(process.env['SHELTERS_DIR'] ?? join(appRoot, 'shelters'));

const sms = smsSettings(process.env);
const problems = [...productionProblems(process.env), ...smsProblems(sms, production)];
if (problems.length > 0) {
  console.error(`Refusing to start:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

const config = loadShelterConfig(join(sheltersDir, `${shelterId}.json`));
mkdirSync(dataDir, { recursive: true });
const keys = await loadOrCreateKeys(join(dataDir, 'key.json'));
const db = openDatabase(join(dataDir, 'shelter.db'));
const profile = {
  id: config.id,
  name: config.name,
  kind: config.kind,
  locality: config.locality,
  operator: config.operator,
};

// Staff intake (ADR 0010): Muse reads photos and voice when the shelter has a key and has not
// turned it off (INTAKE_AI=off); typed and pasted lists always work, read by rules.
const museKey = process.env['MUSE_API_KEY'];
const muse =
  museKey && process.env['INTAKE_AI'] !== 'off'
    ? {
        apiKey: museKey,
        baseUrl: process.env['MUSE_BASE_URL'] ?? 'https://api.meta.ai/v1',
        model: process.env['MUSE_MODEL'] ?? 'muse-spark-1.3',
        transcribeModel: process.env['MUSE_TRANSCRIBE_MODEL'] ?? 'muse-voice-transcribe-1.0',
      }
    : undefined;

// A second provider for photos and voice (ADR 0021): when Muse is spent or down, Otari reads them.
const second = process.env['INTAKE_AI'] === 'off' ? undefined : fallbackIntakeFrom(process.env);
const secondReader =
  second === undefined
    ? undefined
    : new MuseIntakeReader({
        provider: 'otari',
        apiKey: second.apiKey,
        baseUrl: second.baseUrl,
        model: second.visionModel,
        textModel: second.textModel,
        transcribeModel: second.transcribeModel ?? '',
      });
const secondSpeech =
  second?.transcribeModel === undefined
    ? undefined
    : new OpenAiSpeechToText({
        apiKey: second.apiKey,
        baseUrl: second.baseUrl,
        model: second.transcribeModel,
      });
const firstReader: IntakeReader | undefined = muse === undefined ? undefined : new MuseIntakeReader(muse);
const firstSpeech: SpeechToText | undefined = muse === undefined ? undefined : new MuseSpeechToText(muse);
const intakeReader: IntakeReader =
  firstReader !== undefined && secondReader !== undefined
    ? new FallbackIntakeReader(firstReader, secondReader)
    : (firstReader ?? secondReader ?? new RulesIntakeReader());
const speech: SpeechToText | undefined =
  firstSpeech !== undefined && secondSpeech !== undefined
    ? new FallbackSpeechToText(firstSpeech, secondSpeech)
    : (firstSpeech ?? secondSpeech);

const retention = retentionPolicy(process.env);
// Families without data (ADR 0020): texts only when this place turned a provider on.
const simulator = sms.provider === 'simulator' ? new SimulatedSms() : undefined;
const sender = sms.provider === 'twilio' ? new TwilioSms(sms) : simulator;
const container = shelterContainer(profile, {
  residents: new SqliteResidents(db),
  requests: new SqliteTracingRequests(db),
  refs: new SqliteCandidateRefs(db, randomToken),
  facts: new SqlitePublicFacts(db, { ...config.facts, updatedAt: new Date(0) }),
  ids: uuidIds,
  random: cryptoRandom,
  clock: systemClock,
  keys,
  intake: intakeReader,
  speech,
  audit: new SqliteAuditLog(db),
  lifecycle: new SqliteLifecycle(db),
  retention,
  sms:
    sender === undefined || sms.provider === 'off'
      ? undefined
      : { sender, outbox: new SqliteSmsOutbox(db), defaultCountry: sms.defaultCountry },
});

// The SMS outbox drains every 15 s; a provider outage only delays texts (retries, then gives up).
const deliver = container.deliverTexts;
if (deliver !== undefined) {
  setInterval(
    () => {
      void deliver.run().then((done) => {
        if (done.failed > 0) console.error(`SMS: gave up on ${done.failed} text(s) after retries`);
      });
    },
    Number(process.env['SMS_DELIVER_EVERY_MS'] ?? 15_000),
  ).unref();
}

// Retention (ADR 0014): at start, then every hour.
const purge = () => {
  const purged = container.purgeExpired.execute();
  if (purged.residents + purged.requests > 0)
    console.log(`Retention: deleted ${purged.residents} people and ${purged.requests} requests`);
};
purge();
setInterval(purge, 60 * 60_000).unref();

const sessions = new StaffSessions(
  process.env['STAFF_PASSCODE'],
  Date.now,
  process.env['STAFF_DEMO_PASSCODE'],
);
const app = createApp({
  useCases: container,
  identity: shelterIdentity(profile, keys.keyId, keys.publicKey, loadSuccession(dataDir)),
  agentFacts: shelterAgentFacts(profile, config.network, keys.publicKey, retention),
  sessions,
  siteDir,
  trustProxy: process.env['TRUST_PROXY'] === '1',
  limits: requestLimits(process.env),
  secureCookies: production,
  placeName: config.name,
  sms:
    sms.provider === 'off'
      ? undefined
      : {
          number: sms.from,
          answer: container.answerText,
          simulator,
          authentic: (req, params) => {
            if (sms.provider === 'simulator') return true;
            const url = sms.webhookUrl ?? `${req.protocol}://${req.get('host') ?? ''}${req.originalUrl}`;
            return validTwilioSignature(sms.authToken, url, params, req.get('x-twilio-signature'));
          },
        },
  voice: voiceRouter({
    upstream: process.env['MUSE_BASE_URL'] ?? 'https://api.meta.ai/v1',
    apiKey: process.env['MUSE_API_KEY'],
    model: process.env['MUSE_TRANSCRIBE_MODEL'] ?? 'muse-voice-transcribe-1.0',
    perDay: Number(process.env['VOICE_DAILY_CAP'] ?? 500),
    fallback: voiceFallbackFromEnv(process.env),
  }),
  llm: llmRouter({
    upstream: process.env['MUSE_BASE_URL'] ?? 'https://api.meta.ai/v1',
    apiKey: process.env['MUSE_API_KEY'],
    policy: { model: process.env['MUSE_MODEL'] ?? 'muse-spark-1.3' },
    perMinute: Number(process.env['LLM_RATE_PER_MINUTE'] ?? 20),
    perDay: Number(process.env['LLM_DAILY_REQUEST_CAP'] ?? 2000),
    fallback: fallbackFromEnv(process.env),
  }),
});

const server = app.listen(port, () => {
  console.log(`${config.name} on http://localhost:${port} (key ${keys.keyId})`);
  console.log(
    `Site-funded AI router: ${process.env['MUSE_API_KEY'] ? 'on (Muse)' : 'off (visitors bring their own key)'}`,
  );
  if (!sessions.enabled) console.log('Staff console off: set STAFF_PASSCODE (8+ characters) to turn it on.');
  if (sessions.demoEnabled)
    console.log('Demo staff access on (STAFF_DEMO_PASSCODE): limited actions, 2-hour sessions.');
});

const stop = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
