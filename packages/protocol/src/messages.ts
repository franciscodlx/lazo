// zod/mini, not zod: this package reaches every Lazo page, and full zod (with every locale) was 95 %
// of the desk's script. Same checks, a twentieth of the bytes (ADR 0015).
import * as z from 'zod/mini';
import type { Age, MatchBand, MatchReason, PersonDescriptor } from '@lazo/match';

/**
 * Lazo pages forbid eval (strict CSP, Trusted Types). zod decides when a schema is created whether
 * to compile it with `new Function`, and its probe shows up as a blocked-script error. jitless
 * turns that off for every schema, so it must run before the first one below.
 */
z.config({ jitless: true });

/** Version tag carried by every Lazo message, so a site can refuse what it does not speak. */
export const PROTOCOL = 'lazo/1';

const name = (max: number) => z.string().check(z.trim(), z.minLength(1), z.maxLength(max));
const text = (min: number, max: number) => z.string().check(z.minLength(min), z.maxLength(max));
const years = () => z.int().check(z.minimum(0), z.maximum(120));
const placeId = () => z.string().check(z.regex(/^[a-z0-9-]{3,40}$/));

export const AgeSchema = z.union([
  z.strictObject({ years: years() }),
  z
    .strictObject({ min: years(), max: years() })
    .check(z.refine((range) => range.min <= range.max, { error: 'min must not exceed max' })),
]);
export type WireAge = z.infer<typeof AgeSchema>;

/**
 * What a family's agent sends a shelter. Only what identifies the person sought: never the
 * family's own name, phone or address (those stay in the family's browser or are typed into the
 * shelter's own window).
 */
export const PersonQuerySchema = z.strictObject({
  givenNames: name(60),
  firstSurname: z.optional(name(40)),
  secondSurname: z.optional(name(40)),
  age: z.optional(AgeSchema),
  sex: z.optional(z.enum(['female', 'male'])),
  hometown: z.optional(name(60)),
});
export type PersonQuery = z.infer<typeof PersonQuerySchema>;

export function toDescriptor(query: PersonQuery): PersonDescriptor {
  return {
    givenNames: query.givenNames,
    firstSurname: query.firstSurname,
    secondSurname: query.secondSurname,
    age: query.age === undefined ? undefined : toAge(query.age),
    sex: query.sex,
    hometown: query.hometown,
  };
}

export function toAge(age: WireAge): Age {
  return 'years' in age ? { kind: 'exact', years: age.years } : { kind: 'range', min: age.min, max: age.max };
}

export function fromAge(age: Age): WireAge {
  return age.kind === 'exact' ? { years: age.years } : { min: age.min, max: age.max };
}

/** One person on a shelter's list who may be the one sought. `ref` is opaque and expires. */
export interface CandidateRef {
  readonly ref: string;
  readonly band: Exclude<MatchBand, 'none'>;
  readonly reasons: readonly MatchReason[];
}

/**
 * A shelter's answer. It never contains a name, a photo, a bed or a room: only whether it is worth
 * leaving a request, and the opaque reference to leave it against.
 *
 * - possible_match: someone on the list may be the person, and they agreed to be findable.
 * - no_confirmed_match: nobody findable matches. The family can still leave a request: if the
 *   person is here but chose to be asked first, or arrives later, the shelter asks them.
 * - refused: the query does not name one person (see `assessQuery`).
 */
export type CheckResult =
  | { readonly status: 'possible_match'; readonly candidates: readonly CandidateRef[] }
  | { readonly status: 'no_confirmed_match' }
  | { readonly status: 'refused'; readonly missing: readonly ('given_name' | 'surname')[] };

export interface CheckAnswer {
  readonly protocol: typeof PROTOCOL;
  readonly shelterId: string;
  readonly checkedAt: string;
  /** SHA-256 of the canonical query, so the family can tell the answer is for their question. */
  readonly queryDigest: string;
  readonly result: CheckResult;
}

/**
 * What the family is told about a request they left, looked up by its code. Deliberately coarse:
 * it never says that staff are asking someone, or that someone declined, because either would
 * tell the family that the person is here against that person's wishes.
 *
 * - waiting: the request is open (nobody found yet, or the shelter is still asking).
 * - reply: the person was asked and chose to answer; `reply` holds what they chose to share.
 * - safe: the person chose to let the family know only that they are safe.
 * - closed: the shelter could not connect them (not here, declined, expired or withdrawn).
 */
export type TracingState = 'waiting' | 'reply' | 'safe' | 'closed';

export interface TracingStatus {
  readonly protocol: typeof PROTOCOL;
  readonly shelterId: string;
  readonly code: string;
  readonly state: TracingState;
  readonly updatedAt: string;
  /** Only with `reply`: what the person chose to share (a message, a phone, a meeting point). */
  readonly reply?: string | undefined;
}

export const ShelterKindSchema = z.enum(['shelter', 'hospital', 'field_post']);
export type ShelterKind = z.infer<typeof ShelterKindSchema>;

export const PublicKeySchema = z.strictObject({
  kty: z.literal('OKP'),
  crv: z.literal('Ed25519'),
  x: text(40, 50),
});
export type PublicKey = z.infer<typeof PublicKeySchema>;

/** Published at /.well-known/lazo-shelter.json: who runs this site and the key its answers carry. */
export const ShelterIdentitySchema = z.strictObject({
  protocol: z.literal(PROTOCOL),
  id: placeId(),
  name: name(80),
  kind: ShelterKindSchema,
  locality: name(80),
  operator: name(120),
  keyId: text(8, 64),
  publicKey: PublicKeySchema,
  /** Signed key rotations, oldest first: each signed by the key it replaces (ADR 0014). */
  succession: z.optional(z.array(z.lazy(() => KeySuccessionSchema)).check(z.maxLength(20))),
});
export type ShelterIdentity = z.infer<typeof ShelterIdentitySchema>;

/** "My key `fromKeyId` is replaced by `toPublicKey`", signed by the old key (ADR 0014). */
export const KeySuccessionSchema = z.strictObject({
  payload: z.strictObject({
    type: z.literal('lazo/key-succession'),
    shelterId: placeId(),
    fromKeyId: text(8, 64),
    toKeyId: text(8, 64),
    toPublicKey: PublicKeySchema,
    at: z.iso.datetime(),
  }),
  keyId: text(8, 64),
  signature: text(40, 200),
});
export type KeySuccession = z.infer<typeof KeySuccessionSchema>;

/** A key a directory no longer trusts, whatever signed it (ADR 0014). */
export const RevokedKeySchema = z.strictObject({
  keyId: text(8, 64),
  placeId: text(1, 40),
  reason: text(1, 200),
  at: z.iso.datetime(),
});
export type RevokedKey = z.infer<typeof RevokedKeySchema>;
