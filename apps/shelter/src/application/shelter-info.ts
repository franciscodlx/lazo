import { PROTOCOL, type KeySuccession, type PublicKey } from '@lazo/protocol';
import {
  definePublicFacts,
  type FactsError,
  type FactsInput,
  type PublicFacts,
} from '../domain/public-facts.ts';
import type { Result } from '../domain/result.ts';
import type { Clock, PublicFactsRepository, ShelterProfile } from './ports.ts';

export interface ShelterInfo {
  readonly protocol: typeof PROTOCOL;
  readonly id: string;
  readonly name: string;
  readonly kind: ShelterProfile['kind'];
  readonly locality: string;
  readonly operator: string;
  readonly keyId: string;
  readonly address: string;
  readonly hours: string;
  readonly services: readonly string[];
  readonly needs: readonly string[];
  readonly doNotBring: readonly string[];
  readonly updatedAt: string;
  /** Said on every Lazo surface: impostors ask for money, shelters never do. */
  readonly safetyNotice: string;
  /** Present once staff closed the emergency: when, and when everything is deleted (ADR 0014). */
  readonly closing?: { readonly closedAt: string; readonly deleteAfter: string } | undefined;
}

export const SAFETY_NOTICE =
  'Shelters never ask for money, bank details or gift cards to find or release anyone. If someone does, it is a scam: hang up and report it.';

/** The shelter's public facts, for its page, its agent and any other site. */
export class GetShelterInfo {
  constructor(
    private readonly shelter: ShelterProfile,
    private readonly facts: PublicFactsRepository,
    private readonly keyId: string,
    private readonly closing: () => ShelterInfo['closing'] = () => undefined,
  ) {}

  execute(): ShelterInfo {
    const facts = this.facts.get();
    const closing = this.closing();
    return {
      protocol: PROTOCOL,
      ...this.shelter,
      keyId: this.keyId,
      address: facts.address,
      hours: facts.hours,
      services: facts.services,
      needs: facts.needs,
      doNotBring: facts.doNotBring,
      updatedAt: facts.updatedAt.toISOString(),
      safetyNotice: SAFETY_NOTICE,
      ...(closing === undefined ? {} : { closing }),
    };
  }
}

/** Staff update what the shelter needs today. */
export class UpdatePublicFacts {
  constructor(
    private readonly facts: PublicFactsRepository,
    private readonly clock: Clock,
  ) {}

  execute(input: FactsInput): Result<PublicFacts, FactsError> {
    const defined = definePublicFacts(input, this.clock.now());
    if (defined.ok) this.facts.save(defined.value);
    return defined;
  }
}

/** The identity document published at /.well-known/lazo-shelter.json (ADR 0004). */
export function shelterIdentity(
  shelter: ShelterProfile,
  keyId: string,
  publicKey: PublicKey,
  succession: readonly KeySuccession[] = [],
) {
  return {
    protocol: PROTOCOL,
    ...shelter,
    keyId,
    publicKey,
    // Published only once the place has rotated (ADR 0014).
    ...(succession.length > 0 ? { succession } : {}),
  };
}
