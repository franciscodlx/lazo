import { z } from 'zod';
import { AgeSchema, toAge } from '@lazo/protocol';
import type { PersonDescriptor } from '@lazo/match';
import { parseAgeText } from '../../domain/intake.ts';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value === undefined || value.length === 0 ? undefined : value));

/** A person as staff register them: only the given name is required ("Unknown woman"). */
export const ResidentInputSchema = z
  .object({
    givenNames: z.string().trim().min(1).max(60),
    firstSurname: optionalText(60),
    secondSurname: optionalText(60),
    age: z.optional(AgeSchema),
    /** An age as written on a list ("~70", "65-70"), read by the domain's rules. */
    ageText: optionalText(20),
    sex: z.enum(['female', 'male']).optional(),
    hometown: optionalText(60),
    findability: z.enum(['open', 'ask_first', 'hidden']),
    /** A registration queued offline carries its device id (ADR 0012). */
    clientId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{8,64}$/)
      .optional(),
  })
  .strict();

export function toPerson(input: z.infer<typeof ResidentInputSchema>): PersonDescriptor {
  return {
    givenNames: input.givenNames,
    firstSurname: input.firstSurname,
    secondSurname: input.secondSurname,
    age:
      input.age === undefined
        ? input.ageText === undefined
          ? undefined
          : parseAgeText(input.ageText)
        : toAge(input.age),
    sex: input.sex,
    hometown: input.hometown,
  };
}

export const SeekerSchema = z
  .object({
    contact: z.string().max(200),
    relationship: z.string().max(100).default(''),
    message: z.string().max(400).default(''),
    notifyBySms: z.boolean().optional(),
    lang: z.enum(['en', 'es']).optional(),
  })
  .strict();

export const LeaveRequestSchema = z
  .object({ query: z.unknown(), ref: z.string().max(64).optional(), seeker: SeekerSchema })
  .strict();

export const AnswerSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('connect'), reply: z.string().max(400) }).strict(),
  z.object({ kind: z.literal('safe_only') }).strict(),
  z.object({ kind: z.literal('decline') }).strict(),
  z.object({ kind: z.literal('not_them') }).strict(),
]);

export const FactsSchema = z
  .object({
    address: z.string().max(400),
    hours: z.string().max(400),
    services: z.array(z.string().max(200)).max(30),
    needs: z.array(z.string().max(200)).max(30),
    doNotBring: z.array(z.string().max(200)).max(30),
  })
  .strict();
