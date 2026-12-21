import { generateKeyPair, type KeyPair } from '@lazo/protocol';
import { CheckPerson } from '../../src/application/check-person.ts';
import type { Clock, ShelterProfile } from '../../src/application/ports.ts';
import { CorrectResident, RecordPresence, RegisterResident } from '../../src/application/residents.ts';
import {
  AskResidentAboutRequest,
  CloseTracingRequest,
  ListOpenRequests,
  RecordResidentAnswer,
} from '../../src/application/staff-queue.ts';
import { GetTracingStatus, LeaveTracingRequest } from '../../src/application/tracing.ts';
import {
  MemoryCandidateRefs,
  MemoryResidents,
  MemoryTracingRequests,
} from '../../src/infrastructure/memory.ts';
import { Ed25519Signer } from '../../src/infrastructure/system.ts';

export const SHELTER: ShelterProfile = {
  id: 'albergue-norte',
  name: 'Albergue Deportivo Norte',
  kind: 'shelter',
  locality: 'Ciudad de México',
  operator: 'Demo operator',
};

export class FixedClock implements Clock {
  constructor(private current = new Date('2027-01-05T10:00:00.000Z')) {}

  now(): Date {
    return this.current;
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

const counter = (prefix: string) => {
  let n = 0;
  return () => `${prefix}${++n}`;
};

/** The whole shelter, wired as `main` will wire it, with in-memory storage and fixed time. */
export async function shelterWorld(options: { codeBytes?: Uint8Array[] } = {}) {
  const keys: KeyPair = await generateKeyPair();
  const clock = new FixedClock();
  const residents = new MemoryResidents();
  const requests = new MemoryTracingRequests();
  const refs = new MemoryCandidateRefs(counter('ref-'));
  const residentIds = { next: counter('r') };
  const requestIds = { next: counter('q') };
  const codes = [...(options.codeBytes ?? [])];
  let seed = 0;
  const random = {
    bytes: (count: number) =>
      codes.shift() ?? new Uint8Array(Array.from({ length: count }, () => (seed += 7) % 256)),
  };
  const signer = new Ed25519Signer(keys);

  return {
    keys,
    clock,
    residents,
    requests,
    check: new CheckPerson(SHELTER, residents, refs, signer, clock),
    leave: new LeaveTracingRequest(SHELTER, requests, refs, requestIds, random, signer, clock),
    status: new GetTracingStatus(SHELTER, requests, signer),
    register: new RegisterResident(residents, requests, residentIds, clock),
    correct: new CorrectResident(residents, requests, clock),
    presence: new RecordPresence(residents, clock),
    queue: new ListOpenRequests(requests, residents),
    ask: new AskResidentAboutRequest(requests, residents, clock),
    answer: new RecordResidentAnswer(requests, clock),
    close: new CloseTracingRequest(requests, clock),
  };
}

export const SEEKER = {
  contact: '+52 55 1234 5678',
  relationship: 'son',
  message: 'Mamá, soy Luis. Estamos bien.',
};
