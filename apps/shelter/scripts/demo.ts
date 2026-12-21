/**
 * `pnpm demo`: one family, one shelter, no network and no model. Shows what each side sees.
 */
import { aboutAge } from '@lazo/match';
import { generateKeyPair, verify, type PersonQuery } from '@lazo/protocol';
import {
  MemoryCandidateRefs,
  MemoryPublicFacts,
  MemoryResidents,
  MemoryTracingRequests,
} from '../src/infrastructure/memory.ts';
import { RulesIntakeReader } from '../src/infrastructure/rules-intake.ts';
import { cryptoRandom, randomToken, systemClock, uuidIds } from '../src/infrastructure/system.ts';
import { shelterContainer } from '../src/main/container.ts';

const step = (title: string) => {
  console.log(`\n\u001b[1m▸ ${title}\u001b[0m`);
};
const show = (label: string, value: unknown) => {
  console.log(`  ${label}:`, JSON.stringify(value, null, 2).replace(/\n/g, '\n  '));
};

const keys = await generateKeyPair();
const shelter = shelterContainer(
  {
    id: 'albergue-norte',
    name: 'Albergue Deportivo Norte',
    kind: 'shelter',
    locality: 'Ciudad de México',
    operator: 'Demo',
  },
  {
    residents: new MemoryResidents(),
    facts: new MemoryPublicFacts({
      address: 'Demo',
      hours: '24h',
      services: [],
      needs: [],
      doNotBring: [],
      updatedAt: new Date(),
    }),
    requests: new MemoryTracingRequests(),
    refs: new MemoryCandidateRefs(randomToken),
    ids: uuidIds,
    random: cryptoRandom,
    clock: systemClock,
    keys,
    intake: new RulesIntakeReader(),
  },
);

step('Intake: a volunteer writes "Lupe Hernández, about 68" and asks whether she wants to be findable');
const lupe = shelter.registerResident.execute({
  person: { givenNames: 'Lupe', firstSurname: 'Hernández', age: aboutAge(68), sex: 'female' },
  findability: 'ask_first',
});
if (!lupe.ok) throw new Error(lupe.error);
console.log('  She chooses "ask me first": searches will never be told she is here.');

step('Her son searches for "María Guadalupe Hernández López, 67" from any agentic website');
const search: PersonQuery = {
  givenNames: 'María Guadalupe',
  firstSurname: 'Hernández',
  secondSurname: 'López',
  age: { years: 67 },
};
const check = await shelter.checkPerson.execute(search);
if (!check.ok) throw new Error(check.error);
show('Signed answer', check.value.payload.result);
console.log('  Signature valid for the pinned shelter key:', (await verify(keys.publicKey, check.value)).ok);

step("He leaves a request in the shelter's own window (his phone never passes through an agent)");
const left = await shelter.leaveRequest.execute({
  query: search,
  seeker: {
    contact: '+52 55 1234 5678',
    relationship: 'son',
    message: 'Mamá, soy Luis. Estamos bien. ¿Dónde estás?',
  },
});
if (!left.ok) throw new Error(left.error);
console.log(`  Tracing code, to read over the phone: ${left.value.code}`);

step('Staff see the request with whom to ask');
const [item] = shelter.openRequests.execute();
if (item === undefined) throw new Error('no request');
show('Suggestion (staff only)', item.suggestions[0]);

step('Staff ask Lupe. She wants to answer.');
const asked = shelter.askResident.execute(item.request.id, lupe.value.resident.id);
if (!asked.ok) throw new Error(asked.error);
const answered = shelter.recordAnswer.execute(item.request.id, {
  kind: 'connect',
  reply: 'Luis, estoy bien. Llámame al 55 8765 4321.',
});
if (!answered.ok) throw new Error(answered.error);

step('Luis checks his code');
const status = await shelter.tracingStatus.execute(left.value.code);
if (!status.ok) throw new Error(status.error);
show('Signed status', status.value.payload);
