import type { PersonQuery } from '@lazo/protocol';
import { describeSought, el, tr, type PinnedPlace } from '@lazo/web-kit';

const kindLabel = (kind: PinnedPlace['kind']) =>
  ({
    shelter: tr('shelter', 'albergue'),
    hospital: tr('hospital', 'hospital'),
    field_post: tr('field post', 'puesto de socorro'),
  })[kind];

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
      tr(
        `Ask ${places.length} places about this person?`,
        `¿Preguntar a ${places.length} lugares por esta persona?`,
      ),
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
            ` (${kindLabel(place.kind)}, ${place.locality}) — ${new URL(place.origin).host}`,
          ),
        ),
      };
    });
    let chosen: PinnedPlace[] | undefined;
    const confirm = el('button', { type: 'button' }, tr('Ask these places', 'Preguntar a estos lugares'));
    const decline = el('button', { type: 'button', class: 'secondary' }, tr("Don't ask", 'No preguntar'));
    confirm.addEventListener('click', () => {
      chosen = boxes.filter((b) => b.box.checked).map((b) => b.place);
      dialog.close();
    });
    decline.addEventListener('click', () => {
      dialog.close();
    });
    dialog.append(
      title,
      el(
        'p',
        {},
        tr(
          'Each place gets only this description, never your name, phone or anything else:',
          'Cada lugar recibe solo esta descripción, nunca tu nombre, teléfono ni nada más:',
        ),
      ),
      el('p', { class: 'sent' }, describeSought(query)),
      el('ul', { class: 'consent-places' }, ...boxes.map((b) => b.row)),
      el(
        'p',
        { class: 'muted' },
        tr(
          'Answers are checked against each place’s signature. Untick a place to skip it.',
          'Las respuestas se comprueban con la firma de cada lugar. Desmarca un lugar para no preguntarle.',
        ),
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
