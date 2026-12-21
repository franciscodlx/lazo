import { App, toQuery, type PersonArgs } from './shelter-page.ts';

/**
 * Definitions shared by the page's actions (site-actions.ts) and the bridge (bridge-actions.ts),
 * so an agent on this site and an agent on another site see the same tools.
 */

/** The person sought, as flat fields a model fills in reliably. No family details here. */
export const PERSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['givenNames', 'firstSurname'],
  properties: {
    givenNames: {
      type: 'string',
      minLength: 2,
      maxLength: 60,
      description:
        'Given name or names of the person sought, as the visitor said them, e.g. "María Guadalupe" or "Lupe".',
    },
    firstSurname: {
      type: 'string',
      minLength: 2,
      maxLength: 40,
      description: 'First (paternal) surname, or the only surname.',
    },
    secondSurname: { type: 'string', maxLength: 40, description: 'Second (maternal) surname, if known.' },
    ageYears: {
      type: 'integer',
      minimum: 0,
      maximum: 120,
      description: 'Age if the visitor knows it. Leave out when unsure.',
    },
    ageFrom: {
      type: 'integer',
      minimum: 0,
      maximum: 120,
      description: 'Lowest likely age, when the visitor gives a range or "about" an age.',
    },
    ageTo: { type: 'integer', minimum: 0, maximum: 120, description: 'Highest likely age, with ageFrom.' },
    sex: { type: 'string', enum: ['female', 'male'], description: 'Only if the visitor said it.' },
    hometown: {
      type: 'string',
      maxLength: 60,
      description: 'Town or neighbourhood the person comes from, if known.',
    },
  },
} as const;

export const SHELTER_INFO_DESCRIPTION =
  "Read this place's public facts: its name and kind (shelter, hospital or field post), address, hours, services, what it needs donated, what not to bring, and its safety notice. Changes nothing. Call it before answering about the place, donations or visits.";

export const CHECK_PERSON_DESCRIPTION =
  'Ask this place whether a person the visitor is looking for may be here. Needs at least a full given name and a full surname. Never send the visitor\'s own name, phone or address. Returns status: "possible_match" (someone here may be the person; staff must ask them before anything is shared, so never say the person is here), "no_confirmed_match" (nobody findable matches; the visitor can still leave a request, which reaches people who chose to be asked first and people who arrive later) or "refused" (too vague). Each candidate has a band and "why" in plain words, computed by the shelter\'s code: repeat them, never change them. "verified" says the answer carries this place\'s signature.';

export async function getShelterInfo() {
  const info = await App.page.info();
  return { ...info, page: location.origin + '/' };
}

export async function checkPerson(args: PersonArgs) {
  const query = toQuery(args);
  if ('ok' in query) return query;
  const outcome = await App.page.check(query);
  if (!outcome.ok) return outcome;
  return {
    ok: true,
    status: outcome.answer.result.status,
    explanation: outcome.explanation,
    candidates: App.page.candidatesExplained(outcome.answer),
    missing: outcome.answer.result.status === 'refused' ? outcome.answer.result.missing : undefined,
    verified: outcome.verified,
    checkedAt: outcome.answer.checkedAt,
  };
}
