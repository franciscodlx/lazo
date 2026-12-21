import type { KeyPair } from '@lazo/protocol';
import { CheckPerson } from '../application/check-person.ts';
import type {
  CandidateRefs,
  Clock,
  IdGenerator,
  PublicFactsRepository,
  RandomSource,
  ResidentRepository,
  ShelterProfile,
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
import { Ed25519Signer } from '../infrastructure/system.ts';

export interface Infrastructure {
  readonly residents: ResidentRepository;
  readonly facts: PublicFactsRepository;
  readonly requests: TracingRequestRepository;
  readonly refs: CandidateRefs;
  readonly ids: IdGenerator;
  readonly random: RandomSource;
  readonly clock: Clock;
  readonly keys: KeyPair;
}

/** Wires every use case of one shelter. The only place that knows the concrete adapters. */
export function shelterContainer(shelter: ShelterProfile, infra: Infrastructure) {
  const signer = new Ed25519Signer(infra.keys);
  const { residents, requests, refs, ids, random, clock, facts } = infra;
  return {
    shelter,
    // Public: families and other agentic sites.
    shelterInfo: new GetShelterInfo(shelter, facts, infra.keys.keyId),
    checkPerson: new CheckPerson(shelter, residents, refs, signer, clock),
    leaveRequest: new LeaveTracingRequest(shelter, requests, refs, ids, random, signer, clock),
    tracingStatus: new GetTracingStatus(shelter, requests, signer),
    // Staff only.
    registerResident: new RegisterResident(residents, requests, ids, clock),
    correctResident: new CorrectResident(residents, requests, clock),
    recordPresence: new RecordPresence(residents, clock),
    listResidents: new ListResidents(residents),
    updateFacts: new UpdatePublicFacts(facts, clock),
    openRequests: new ListOpenRequests(requests, residents),
    askResident: new AskResidentAboutRequest(requests, residents, clock),
    recordAnswer: new RecordResidentAnswer(requests, clock),
    closeRequest: new CloseTracingRequest(requests, clock),
  };
}

export type ShelterContainer = ReturnType<typeof shelterContainer>;
