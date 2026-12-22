import { el, tr } from '@lazo/web-kit';
import { api, type Channels } from './api.ts';

let cached: Promise<Channels | undefined> | undefined;

/** This place's channels for families without data (ADR 0020), read once; undefined if unreachable. */
export function channels(): Promise<Channels | undefined> {
  cached ??= api.channels().catch(() => undefined);
  return cached;
}

/** Under a new code: how to check it later without a data plan. */
export function noDataNote(found: Channels | undefined): HTMLElement {
  const lite = `${location.host}${found?.lite ?? '/c'}`;
  const sms = found?.sms ?? null;
  return el(
    'p',
    { class: 'notice no-data' },
    el('strong', {}, tr('No data? ', '¿Sin datos? ')),
    tr(`Check it on the light page ${lite}`, `Consúltalo en la página ligera ${lite}`),
    sms === null ? '.' : tr(`, or text the code to ${sms}.`, `, o manda el código por SMS al ${sms}.`),
  );
}
