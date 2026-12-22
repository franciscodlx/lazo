/**
 * Mounts the assistant. This shelter's own leave_request is confirmed in its contact form, where
 * the family also types how to reach them; nothing they type reaches the model (ADR 0007).
 */
import { mountAssistant, mountVoiceTools, tr, type ReviewItem } from '@lazo/web-kit';
import { askForContact } from './lib/contact-form.ts';
import { channels } from './lib/no-data.ts';
import { PendingContact } from './lib/pending-contact.ts';
import { App, toQuery, type PersonArgs } from './lib/shelter-page.ts';

const isLeaveRequest = (item: ReviewItem) =>
  item.origin === location.origin &&
  (item.action === 'leave_request' || item.action === 'website_leave_request');

async function review(items: ReviewItem[]): Promise<boolean | undefined> {
  const own = items.filter(isLeaveRequest);
  if (own.length === 0) return undefined;
  if (items.length > 1)
    throw new Error('Nothing ran. Leaving a request needs its own confirmation: ask for it on its own.');
  const query = toQuery((own[0]?.arguments ?? {}) as unknown as PersonArgs);
  if ('ok' in query) throw new Error(query.reason);
  const seeker = await askForContact((await App.page.info()).name, query, (await channels())?.sms);
  if (seeker === undefined) return false;
  PendingContact.put(seeker);
  return true;
}

void mountAssistant({
  greeting: tr(
    'I can tell you about this place, check whether someone you are looking for may be here, and leave a request for them. The person decides whether to answer you. Write in your own language.',
    'Puedo contarte de este lugar, ver si alguien que buscas podría estar aquí y dejarle una solicitud. La persona decide si te responde. Escríbeme en tu idioma.',
  ),
  review,
});

void mountVoiceTools();
