import type { MatchReason } from '@lazo/match';
import type { CheckResult, TracingState } from '@lazo/protocol';
import { lang, tr, type Lang } from './i18n.ts';

/**
 * Plain words for the matcher's reason codes (ADR 0003), in Spanish and English. The page and the
 * agent both use these: the model may rephrase them, never invent new ones.
 */
const REASONS: Record<MatchReason, readonly [string, string]> = {
  given_exact: ['the given name is the same', 'el nombre es el mismo'],
  given_nickname: ['the given name matches a common nickname', 'el nombre coincide con un apodo común'],
  given_phonetic: [
    'the given name sounds the same, spelled differently',
    'el nombre suena igual, escrito distinto',
  ],
  given_initial: ['only an initial was written for the given name', 'del nombre solo se escribió la inicial'],
  given_fuzzy: ['the given name is spelled almost the same', 'el nombre se escribe casi igual'],
  given_mismatch: ['the given name is different', 'el nombre es distinto'],
  surname_exact: ['the surname is the same', 'el apellido es el mismo'],
  surname_phonetic: [
    'the surname sounds the same, spelled differently',
    'el apellido suena igual, escrito distinto',
  ],
  surname_fuzzy: ['the surname is spelled almost the same', 'el apellido se escribe casi igual'],
  surname_initial: [
    'only an initial was written for the surname',
    'del apellido solo se escribió la inicial',
  ],
  surname_mismatch: ['the surname is different', 'el apellido es distinto'],
  surname_missing: ['no surname was written down', 'no se anotó apellido'],
  surnames_swapped: [
    'the two surnames were written in the other order',
    'los dos apellidos se escribieron al revés',
  ],
  second_surname_match: ['the second surname matches too', 'el segundo apellido también coincide'],
  second_surname_mismatch: ['the second surname is different', 'el segundo apellido es distinto'],
  age_consistent: ['the age fits', 'la edad coincide'],
  age_uncertain: ['the age is a few years off', 'la edad difiere unos años'],
  age_conflict: ['the age does not fit', 'la edad no coincide'],
  age_unknown: ['the age is not known on one side', 'la edad no se sabe de un lado'],
  sex_conflict: ['the sex recorded is different', 'el sexo anotado es distinto'],
  hometown_match: ['the hometown is the same', 'el lugar de origen es el mismo'],
};

export function explainReasons(reasons: readonly MatchReason[], language: Lang = lang()): string {
  const words = reasons.map((reason) => REASONS[reason][language === 'es' ? 1 : 0]);
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} ${language === 'es' ? 'y' : 'and'} ${words.at(-1) ?? ''}`;
}

export function explainResult(result: CheckResult, shelterName: string): string {
  switch (result.status) {
    case 'possible_match':
      return result.candidates.some((c) => c.band === 'strong')
        ? tr(
            `Someone at ${shelterName} may be the person you are looking for. Staff will ask them before anything is shared.`,
            `Alguien en ${shelterName} podría ser la persona que buscas. El personal le preguntará antes de compartir nada.`,
          )
        : tr(
            `Someone at ${shelterName} could be the person you are looking for, but the details do not fully agree. Staff can ask them.`,
            `Alguien en ${shelterName} podría ser la persona que buscas, aunque los datos no coinciden del todo. El personal puede preguntarle.`,
          );
    case 'no_confirmed_match':
      return tr(
        `${shelterName} cannot confirm anyone with these details. You can still leave a request: if the person is here and wants to be asked first, or arrives later, staff will ask them.`,
        `${shelterName} no puede confirmar a nadie con estos datos. Aun así puedes dejar una solicitud: si la persona está aquí y pidió que le pregunten primero, o llega después, el personal le preguntará.`,
      );
    case 'refused':
      return tr(
        'Please give at least one full given name and one full surname, not initials. This keeps anyone from browsing who is here.',
        'Escribe al menos un nombre y un apellido completos, no iniciales. Así nadie puede revisar quién está aquí.',
      );
  }
}

export function explainState(state: TracingState): string {
  switch (state) {
    case 'waiting':
      return tr(
        'Your request is open. Staff will look for the person and ask them. Check again later.',
        'Tu solicitud está abierta. El personal buscará a la persona y le preguntará. Vuelve a revisar más tarde.',
      );
    case 'reply':
      return tr(
        'The person was asked and chose to answer you.',
        'Le preguntaron a la persona y decidió responderte.',
      );
    case 'safe':
      return tr(
        'The person received your message and wants you to know they are safe. They chose not to share where they are.',
        'La persona recibió tu mensaje y quiere que sepas que está a salvo. Decidió no decir dónde está.',
      );
    case 'closed':
      return tr(
        'This request is closed. The shelter could not put you in touch through it.',
        'Esta solicitud está cerrada. El lugar no pudo ponerte en contacto por este medio.',
      );
  }
}
