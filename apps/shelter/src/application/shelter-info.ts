import { PROTOCOL, type PublicKey } from '@lazo/protocol';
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
}

export const SAFETY_NOTICE =
  'Shelters never ask for money, bank details or gift cards to find or release anyone. If someone does, it is a scam: hang up and report it.';

/** The shelter's public facts, for its page, its agent and any other site. */
export class GetShelterInfo {
  constructor(
    private readonly shelter: ShelterProfile,
    private readonly facts: PublicFactsRepository,
    private readonly keyId: string,
  ) {}

  execute(): ShelterInfo {
    const facts = this.facts.get();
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
export function shelterIdentity(shelter: ShelterProfile, keyId: string, publicKey: PublicKey) {
  return { protocol: PROTOCOL, ...shelter, keyId, publicKey };
}
