import { normalizeTracingCode, type TracingStatus } from '@lazo/protocol';

/**
 * Families without data (ADR 0020): a family checks on its request by text message, and can ask to
 * be told by text when there is news. Everything here is pure: no provider, no clock.
 *
 * Two privacy rules shape it:
 * - a notification says only that there is news and how to read it, never what the person said:
 *   a mistyped number must not receive someone else's reply;
 * - a status read by text says exactly what the web status says (`publicState`), no more.
 */

export type Lang = 'en' | 'es';

/** Mexico's country code: places in the demo are there. A place abroad sets SMS_DEFAULT_COUNTRY. */
export const DEFAULT_COUNTRY = '52';

/**
 * The phone number in what a family typed as their contact, in E.164 (`+525512345678`), or
 * undefined when there is none or more than one (we never guess which to text).
 *
 * Accepts "+52 55 1234 5678", "55-1234-5678" (ten digits: the default country), "044 55 1234 5678"
 * (old Mexican mobile prefixes) and "+1 (555) 010-0199".
 */
export function phoneFrom(contact: string, defaultCountry: string = DEFAULT_COUNTRY): string | undefined {
  const runs = contact.match(/\+?\d[\d\s().-]{6,}\d/g) ?? [];
  const numbers = runs
    .map((run) => ({ plus: run.trim().startsWith('+'), digits: run.replace(/\D/g, '') }))
    .filter((n) => n.digits.length >= 10);
  if (numbers.length !== 1) return undefined;
  const [only] = numbers;
  if (only === undefined) return undefined;
  let digits = only.digits;
  if (only.plus) return digits.length <= 15 ? `+${digits}` : undefined;
  if (digits.startsWith('00')) digits = digits.slice(2);
  else if (/^04[45]\d{10}$/.test(digits)) digits = digits.slice(3);
  if (digits.length === 10) return `+${defaultCountry}${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? `+${digits}` : undefined;
}

/** The last four digits, for staff screens and logs that must not hold the whole number. */
export function maskPhone(e164: string): string {
  return `…${e164.slice(-4)}`;
}

/** The tracing code inside a text message ("LZ-7K2M-9QXD", "lz 7k2m 9qxd", "LAZO lz7k2m9qxd"). */
export function codeFromText(body: string): string | undefined {
  const match = /L\s*Z[\s-]*([0-9A-Z]{4})[\s-]*([0-9A-Z]{4})/i.exec(body);
  return match === null ? undefined : normalizeTracingCode(`LZ${match[1] ?? ''}${match[2] ?? ''}`);
}

/** Whether a message asks for the instructions ("AYUDA", "help", "?"). */
export function asksForHelp(body: string): boolean {
  return /^\s*(ayuda|help|info|\?)\s*$/i.test(body);
}

/** Spanish when the message reads as Spanish or has no clue; English when it says "help"/"status". */
export function langOf(body: string): Lang {
  return /\b(help|status|hello|hi)\b/i.test(body) ? 'en' : 'es';
}

// GSM-7 (one SMS = 160 characters) has ñ, Ñ, é, É, à, ò, ù, ì, ü, Ü, ä, ö but not á, í, ó, ú.
// Anything outside it turns the whole message into UCS-2 (70 characters a segment): a Spanish
// status would cost three times as much. We fold what GSM-7 lacks and keep what it has.
const GSM7 =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM7_EXTENDED = '^{}\\[~]|€';
const GSM7_SET = new Set(GSM7);

/** Makes text fit GSM-7: á→a, í→i, ó→o, ú→u, Á→A, “ ”→", — →-; keeps ñ and é. */
export function toGsm7(text: string): string {
  let out = '';
  for (const char of text
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')) {
    if (GSM7_SET.has(char) || GSM7_EXTENDED.includes(char)) {
      out += char;
      continue;
    }
    const folded = char.normalize('NFD').replace(/\p{M}/gu, '');
    let fits = true;
    for (const c of folded) if (!GSM7_SET.has(c)) fits = false;
    out += fits ? folded : '?';
  }
  return out;
}

/** How many SMS segments a GSM-7 text costs (153 characters each once it is split). */
export function segments(text: string): number {
  let units = 0;
  for (const char of text) units += GSM7_EXTENDED.includes(char) ? 2 : 1;
  return units <= 160 ? 1 : Math.ceil(units / 153);
}

/** The longest text Lazo sends: three segments, enough for a status with the person's reply. */
export const MAX_SEGMENTS = 3;

function fit(text: string): string {
  const gsm = toGsm7(text);
  if (segments(gsm) <= MAX_SEGMENTS) return gsm;
  return `${gsm.slice(0, MAX_SEGMENTS * 153 - 3)}...`;
}

/** The answer to a family that texted its code: the same coarse state the web shows. */
export function statusText(placeName: string, status: TracingStatus, lang: Lang): string {
  const head = `Lazo - ${placeName} - ${status.code}: `;
  const body: Record<TracingStatus['state'], [string, string]> = {
    waiting: [
      'your request is waiting. Staff ask everyone who arrives. We will text you if there is news.',
      'tu solicitud sigue en espera. El personal pregunta a cada persona que llega. Te avisamos si hay novedades.',
    ],
    safe: [
      'the person is safe here. They chose not to share more for now.',
      'la persona está a salvo aquí. Por ahora eligió no compartir más.',
    ],
    reply: ['the person answered: ', 'la persona respondió: '],
    closed: [
      'this request is closed. You can leave a new one at any place.',
      'esta solicitud está cerrada. Puedes dejar una nueva en cualquier lugar.',
    ],
  };
  const [en, es] = body[status.state];
  const text = lang === 'en' ? en : es;
  return fit(head + text + (status.state === 'reply' ? `"${status.reply ?? ''}"` : ''));
}

/** A notification: that there is news, never what it is (a mistyped number must learn nothing). */
export function newsText(placeName: string, code: string, lang: Lang): string {
  return fit(
    lang === 'en'
      ? `Lazo - ${placeName}: there is news about your request. Reply with your code ${code} to read it.`
      : `Lazo - ${placeName}: hay novedades de tu solicitud. Responde con tu código ${code} para leerlas.`,
  );
}

export type SmsProblem = 'no_code' | 'invalid_code' | 'not_found' | 'too_many';

/** What to text back when the message did not lead to a request. */
export function problemText(placeName: string, problem: SmsProblem | 'help', lang: Lang): string {
  const texts: Record<SmsProblem | 'help', [string, string]> = {
    help: [
      `Lazo - ${placeName}: text your request code (like LZ-7K2M-9QXD) to this number to see how it is going.`,
      `Lazo - ${placeName}: manda a este número el código de tu solicitud (como LZ-7K2M-9QXD) para ver cómo va.`,
    ],
    no_code: [
      `Lazo - ${placeName}: we did not find a code in your message. Send only the code, like LZ-7K2M-9QXD.`,
      `Lazo - ${placeName}: no encontramos un código en tu mensaje. Manda solo el código, como LZ-7K2M-9QXD.`,
    ],
    invalid_code: [
      `Lazo - ${placeName}: that code is not complete. It looks like LZ-7K2M-9QXD.`,
      `Lazo - ${placeName}: ese código está incompleto. Se ve así: LZ-7K2M-9QXD.`,
    ],
    not_found: [
      `Lazo - ${placeName}: no request here has that code. Each code works only at the place that gave it.`,
      `Lazo - ${placeName}: ninguna solicitud de aquí tiene ese código. Cada código sirve solo en el lugar que lo dio.`,
    ],
    too_many: [
      `Lazo - ${placeName}: too many messages from this number. Try again in an hour.`,
      `Lazo - ${placeName}: demasiados mensajes desde este número. Intenta de nuevo en una hora.`,
    ],
  };
  const [en, es] = texts[problem];
  return fit(lang === 'en' ? en : es);
}
