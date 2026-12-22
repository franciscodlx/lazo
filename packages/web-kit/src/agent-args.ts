import { PersonQuerySchema, type PersonQuery } from '@lazo/protocol';
import { tr } from './i18n.ts';

/**
 * How agents describe the person sought, on every Lazo site: flat fields a model fills in
 * reliably, never the family's own details.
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

/** What an agent passes to describe a person: flat fields a model fills in easily. */
export interface PersonArgs {
  readonly givenNames: string;
  readonly firstSurname?: string | undefined;
  readonly secondSurname?: string | undefined;
  readonly ageYears?: number | undefined;
  readonly ageFrom?: number | undefined;
  readonly ageTo?: number | undefined;
  readonly sex?: 'female' | 'male' | undefined;
  readonly hometown?: string | undefined;
}

export interface Refusal {
  readonly ok: false;
  readonly reason: string;
}

export function toQuery(args: PersonArgs): PersonQuery | Refusal {
  const age =
    args.ageYears !== undefined
      ? { years: args.ageYears }
      : args.ageFrom !== undefined && args.ageTo !== undefined
        ? { min: Math.min(args.ageFrom, args.ageTo), max: Math.max(args.ageFrom, args.ageTo) }
        : undefined;
  const parsed = PersonQuerySchema.safeParse({
    givenNames: args.givenNames,
    firstSurname: blank(args.firstSurname),
    secondSurname: blank(args.secondSurname),
    age,
    sex: args.sex,
    hometown: blank(args.hometown),
  });
  return parsed.success
    ? parsed.data
    : { ok: false, reason: 'Those details are not valid: check the names and the age.' };
}

function blank(text: string | undefined): string | undefined {
  const trimmed = text?.trim();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

/** One line for a person sought: "Ana Vega, 29, from Tlalpan". */
export function describeSought(query: PersonQuery): string {
  const name = [query.givenNames, query.firstSurname, query.secondSurname].filter(Boolean).join(' ');
  const age =
    query.age === undefined
      ? ''
      : 'years' in query.age
        ? `, ${query.age.years}`
        : `, ${query.age.min}–${query.age.max}`;
  const from = query.hometown === undefined ? '' : tr(`, from ${query.hometown}`, `, de ${query.hometown}`);
  return `${name}${age}${from}`;
}
