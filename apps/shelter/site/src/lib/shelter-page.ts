import {
  verify,
  type CheckAnswer,
  type PersonQuery,
  type ShelterIdentity,
  type SignedEnvelope,
  type TracingStatus,
} from '@lazo/protocol';
import { api, ApiError, type LeftRequest, type Seeker, type ShelterInfo } from './api.ts';
import { explainReasons, explainResult, explainState, tr, type Refusal } from '@lazo/web-kit';
export { toQuery, type PersonArgs, type Refusal } from '@lazo/web-kit';

export interface CheckOutcome {
  readonly ok: true;
  readonly answer: CheckAnswer;
  readonly verified: boolean;
  readonly explanation: string;
}

type Listener = () => void;

/**
 * The shelter page's operations. The page's forms, its agent actions and its tests call the same
 * methods, so the assistant can never do something the page would not.
 */
export class ShelterPage {
  private infoPromise: Promise<ShelterInfo> | undefined;
  private identityPromise: Promise<ShelterIdentity> | undefined;
  private readonly listeners = new Set<Listener>();
  /** The last search the page or the agent made, so "leave a request" can follow it. */
  lastCheck: { query: PersonQuery; outcome: CheckOutcome } | undefined;

  info(): Promise<ShelterInfo> {
    this.infoPromise ??= api.info();
    return this.infoPromise;
  }

  onChange(listener: Listener): void {
    this.listeners.add(listener);
  }

  /** Searches this shelter. The answer is checked against the key the shelter publishes. */
  async check(query: PersonQuery): Promise<CheckOutcome | Refusal> {
    try {
      const envelope = await api.check(query);
      const outcome: CheckOutcome = {
        ok: true,
        answer: envelope.payload,
        verified: await this.verified(envelope),
        explanation: explainResult(envelope.payload.result, (await this.info()).name),
      };
      this.lastCheck = { query, outcome };
      this.emit();
      return outcome;
    } catch (error) {
      return refusal(error);
    }
  }

  /** Sends a request the family already confirmed, with the details they typed. */
  async leaveRequest(
    query: PersonQuery,
    ref: string | undefined,
    seeker: Seeker,
  ): Promise<LeftRequest | Refusal> {
    try {
      return await api.leaveRequest(query, ref, seeker);
    } catch (error) {
      // A refusal changed nothing. Anything else (a dropped connection) may have reached the
      // shelter: rethrow so the runtime reports an unknown outcome and never retries (spec 3.1).
      if (error instanceof ApiError) return refusal(error);
      throw error;
    }
  }

  async status(
    code: string,
  ): Promise<{ ok: true; status: TracingStatus; verified: boolean; explanation: string } | Refusal> {
    try {
      const envelope = await api.status(code);
      return {
        ok: true,
        status: envelope.payload,
        verified: await this.verified(envelope),
        explanation: explainState(envelope.payload.state),
      };
    } catch (error) {
      if (error instanceof ApiError && error.code === 'not_found') {
        return {
          ok: false,
          reason: tr(
            'No request has this code here. Check the code, or ask the shelter that gave it to you.',
            'Aquí no hay ninguna solicitud con ese código. Revísalo, o pregunta al lugar que te lo dio.',
          ),
        };
      }
      return refusal(error);
    }
  }

  /** The reference from the last search, if the family is answering a possible match. */
  refFor(query: PersonQuery): string | undefined {
    if (this.lastCheck === undefined || JSON.stringify(this.lastCheck.query) !== JSON.stringify(query))
      return undefined;
    const result = this.lastCheck.outcome.answer.result;
    return result.status === 'possible_match' ? result.candidates[0]?.ref : undefined;
  }

  candidatesExplained(answer: CheckAnswer): { ref: string; band: string; why: string }[] {
    return answer.result.status === 'possible_match'
      ? answer.result.candidates.map((c) => ({ ref: c.ref, band: c.band, why: explainReasons(c.reasons) }))
      : [];
  }

  private async verified<T>(envelope: SignedEnvelope<T>): Promise<boolean> {
    this.identityPromise ??= api.identity();
    const identity = await this.identityPromise;
    return (await verify(identity.publicKey, envelope)).ok;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

export function refusal(error: unknown): Refusal {
  if (error instanceof ApiError) {
    if (error.status === 429) return { ok: false, reason: error.code };
    const reasons: Record<string, string> = {
      place_closed: tr(
        'This place has closed and takes no new requests. Try the other places on the Lazo desk.',
        'Este lugar cerró y ya no recibe solicitudes. Prueba con los otros lugares en el escritorio de Lazo.',
      ),
      query_too_vague: tr(
        'Please give at least one full given name and one full surname, not initials.',
        'Escribe al menos un nombre y un apellido completos, no iniciales.',
      ),
      sms_needs_phone: tr(
        'To get texts, write a phone number with its area code in "How can they reach you?".',
        'Para recibir SMS, escribe un teléfono con lada en «¿Cómo te pueden localizar?».',
      ),
      contact_required: tr(
        'Please say how the person can reach you.',
        'Di cómo te puede localizar la persona.',
      ),
      invalid_query: tr(
        'Those details are not valid: check the names and the age.',
        'Esos datos no son válidos: revisa los nombres y la edad.',
      ),
      invalid_code: tr(
        'That does not look like a Lazo code. Codes look like LZ-7K4Q-9MXT.',
        'Eso no parece un código de Lazo. Los códigos son como LZ-7K4Q-9MXT.',
      ),
    };
    return {
      ok: false,
      reason:
        reasons[error.code] ??
        tr(`The shelter could not do that (${error.code}).`, `El lugar no pudo hacerlo (${error.code}).`),
    };
  }
  return {
    ok: false,
    reason: tr(
      'The shelter could not be reached. Check your connection and try again.',
      'No se pudo contactar al lugar. Revisa tu conexión e inténtalo de nuevo.',
    ),
  };
}

/** One page object per page load: the page script and the actions module share it. */
export const App = { page: new ShelterPage() };
