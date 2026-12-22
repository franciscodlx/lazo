import type { KeyPair } from '@lazo/protocol';
import { AuditTrail } from '../application/audit.ts';
import { CloseEmergency, PurgeExpired, closingOf } from '../application/retention.ts';
import { CheckPerson } from '../application/check-person.ts';
import { ReadIntake, TranscribeVoice, type IntakeReader, type SpeechToText } from '../application/intake.ts';
import type {
  AuditLog,
  CandidateRefs,
  LifecycleRepository,
  Clock,
  IdGenerator,
  PublicFactsRepository,
  RandomSource,
  ResidentRepository,
  ShelterProfile,
  SmsOutbox,
  SmsSender,
  TracingRequestRepository,
} from '../application/ports.ts';
import {
  CorrectResident,
  ListResidents,
  RecordPresence,
  RegisterResident,
} from '../application/residents.ts';
import { GetShelterInfo, UpdatePublicFacts } from '../application/shelter-info.ts';
import {
  AskResidentAboutRequest,
  CloseTracingRequest,
  ListOpenRequests,
  RecordResidentAnswer,
} from '../application/staff-queue.ts';
import { GetTracingStatus, LeaveTracingRequest } from '../application/tracing.ts';
import { AnswerTextMessage, DeliverTextMessages, NotifyFamilyBySms } from '../application/sms.ts';
import { DEFAULT_RETENTION, type RetentionPolicy } from '../domain/retention.ts';
import { MemoryAuditLog, MemoryLifecycle, MemorySmsOutbox } from '../infrastructure/memory.ts';
import { Ed25519Signer, sha256 } from '../infrastructure/system.ts';

export interface Infrastructure {
  readonly residents: ResidentRepository;
  readonly facts: PublicFactsRepository;
  readonly requests: TracingRequestRepository;
  readonly refs: CandidateRefs;
  readonly ids: IdGenerator;
  readonly random: RandomSource;
  readonly clock: Clock;
  readonly keys: KeyPair;
  /** Muse when the shelter has a key; the rules reader (typed lists only) otherwise. */
  readonly intake: IntakeReader;
  readonly speech?: SpeechToText | undefined;
  /** ADR 0014. In memory when not given (tests, the demo); SQLite in the server. */
  readonly audit?: AuditLog;
  readonly lifecycle?: LifecycleRepository;
  readonly retention?: RetentionPolicy;
  /** Families without data (ADR 0020): texts go out only when a sender is given. */
  readonly sms?: {
    readonly sender: SmsSender;
    readonly outbox?: SmsOutbox;
    readonly defaultCountry?: string;
  };
}

/** Wires every use case of one shelter. The only place that knows the concrete adapters. */
export function shelterContainer(shelter: ShelterProfile, infra: Infrastructure) {
  const signer = new Ed25519Signer(infra.keys);
  const { residents, requests, refs, ids, random, clock, facts } = infra;
  const lifecycle = infra.lifecycle ?? new MemoryLifecycle();
  const retention = infra.retention ?? DEFAULT_RETENTION;
  const audit = new AuditTrail(infra.audit ?? new MemoryAuditLog(), clock, sha256, signer, shelter.id);
  const outbox = infra.sms?.outbox ?? new MemorySmsOutbox();
  const notifier =
    infra.sms === undefined
      ? undefined
      : new NotifyFamilyBySms(shelter, outbox, ids, clock, infra.sms.defaultCountry);
  return {
    shelter,
    // Public: families and other agentic sites.
    shelterInfo: new GetShelterInfo(shelter, facts, infra.keys.keyId, () => closingOf(lifecycle, retention)),
    checkPerson: new CheckPerson(shelter, residents, refs, signer, clock),
    leaveRequest: new LeaveTracingRequest(shelter, requests, refs, ids, random, signer, clock, lifecycle),
    tracingStatus: new GetTracingStatus(shelter, requests, signer),
    // Staff only.
    registerResident: new RegisterResident(residents, requests, ids, clock),
    correctResident: new CorrectResident(residents, requests, clock),
    recordPresence: new RecordPresence(residents, clock),
    listResidents: new ListResidents(residents),
    updateFacts: new UpdatePublicFacts(facts, clock),
    openRequests: new ListOpenRequests(requests, residents),
    askResident: new AskResidentAboutRequest(requests, residents, clock),
    recordAnswer: new RecordResidentAnswer(requests, clock, notifier),
    closeRequest: new CloseTracingRequest(requests, clock, notifier),
    readIntake: new ReadIntake(infra.intake, infra.speech, residents, requests),
    transcribeVoice: new TranscribeVoice(infra.speech),
    // Families without data (ADR 0020).
    answerText: new AnswerTextMessage(shelter, requests, audit),
    smsOutbox: outbox,
    deliverTexts:
      infra.sms === undefined ? undefined : new DeliverTextMessages(outbox, infra.sms.sender, clock, audit),
    // Long-term trust (ADR 0014).
    audit,
    closeEmergency: new CloseEmergency(lifecycle, retention, clock),
    purgeExpired: new PurgeExpired(residents, requests, refs, lifecycle, retention, clock, audit, outbox),
    intakeCapabilities: {
      reader: infra.intake.name,
      photo: infra.intake.readsImages,
      voice: infra.speech !== undefined,
    },
  };
}

export type ShelterContainer = ReturnType<typeof shelterContainer>;
