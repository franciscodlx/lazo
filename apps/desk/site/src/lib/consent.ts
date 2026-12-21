import type { PersonQuery } from '@lazo/protocol';
import { describeSought, el, type PinnedPlace } from '@lazo/web-kit';

const KIND = { shelter: 'shelter', hospital: 'hospital', field_post: 'field post' } as const;

/**
 * The consent card for a sweep (spec 3.2 "Consent", 5 "Explicit destinations"): it names every
 * origin that will be contacted and shows exactly what each receives. Asking several places at
 * once is the visitor's explicit choice, made here; nothing is sent before they choose.
 * Resolves with the places they kept ticked, or undefined when they decline.
 */
export function askToContact(
  places: readonly PinnedPlace[],
  query: PersonQuery,
): Promise<PinnedPlace[] | undefined> {
  return new Promise((resolve) => {
    const dialog = el('dialog', { class: 'consent-dialog', 'aria-labelledby': 'consent-title' });
    const title = el(
      'h2',
      { id: 'consent-title', tabindex: '-1' },
      `Ask ${places.length} places about this person?`,
    );
    const boxes = places.map((place, i) => {
      const box = el('input', { type: 'checkbox', id: `consent-${i}`, checked: '' });
      return {
        place,
        box,
        row: el(
          'li',
          {},
          box,
          el(
            'label',
            { for: `consent-${i}` },
            el('strong', {}, place.name),
            ` (${KIND[place.kind]}, ${place.locality}) — ${new URL(place.origin).host}`,
          ),
        ),
      };
    });
    let chosen: PinnedPlace[] | undefined;
    const confirm = el('button', { type: 'button' }, 'Ask these places');
    const decline = el('button', { type: 'button', class: 'secondary' }, "Don't ask");
    confirm.addEventListener('click', () => {
      chosen = boxes.filter((b) => b.box.checked).map((b) => b.place);
      dialog.close();
    });
    decline.addEventListener('click', () => {
      dialog.close();
    });
    dialog.append(
      title,
      el('p', {}, 'Each place gets only this description, never your name, phone or anything else:'),
      el('p', { class: 'sent' }, describeSought(query)),
      el('ul', { class: 'consent-places' }, ...boxes.map((b) => b.row)),
      el(
        'p',
        { class: 'muted' },
        'Answers are checked against each place’s signature. Untick a place to skip it.',
      ),
      el('div', { class: 'actions' }, confirm, decline),
    );
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(chosen !== undefined && chosen.length > 0 ? chosen : undefined);
    });
    document.body.append(dialog);
    dialog.showModal();
    title.focus();
  });
}
