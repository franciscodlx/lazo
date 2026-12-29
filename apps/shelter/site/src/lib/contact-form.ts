import type { PersonQuery } from '@lazo/protocol';
import type { Seeker } from './api.ts';
import { describeSought, el, lang, tr } from '@lazo/web-kit';

export { describeSought };

/** Limits match the shelter's domain rules (`LIMITS` in tracing-request.ts). */
const LIMITS = { contact: 120, relationship: 40, message: 280 } as const;

export interface ContactFormOptions {
  readonly shelterName: string;
  readonly sought: PersonQuery;
  /** Host of the agentic site that asked, when the form opens in the bridge window. */
  readonly caller?: string | undefined;
  readonly confirmLabel: string;
  /** The place's SMS number, when it sends texts (ADR 0020): offers "tell me by text". */
  readonly smsNumber?: string | null | undefined;
  readonly declineLabel: string;
  onSubmit(seeker: Seeker): void;
  onCancel(): void;
}

/**
 * The form where a family types how to reach them (ADR 0006): it opens on the shelter's own
 * origin, and what is typed goes only to the shelter's staff, never to an agent or a model.
 */
export function contactForm(options: ContactFormOptions): HTMLFormElement {
  const errorLine = el('p', { id: 'contact-error', class: 'field-error', role: 'alert' });
  errorLine.hidden = true;

  const contact = el('input', {
    id: 'contact-contact',
    name: 'contact',
    type: 'text',
    autocomplete: 'tel',
    maxlength: String(LIMITS.contact),
    required: '',
    'aria-describedby': 'contact-contact-help contact-error',
  });
  const relationship = el('input', {
    id: 'contact-relationship',
    name: 'relationship',
    type: 'text',
    maxlength: String(LIMITS.relationship),
    'aria-describedby': 'contact-relationship-help',
  });
  const message = el('textarea', {
    id: 'contact-message',
    name: 'message',
    rows: '3',
    maxlength: String(LIMITS.message),
    'aria-describedby': 'contact-message-help',
  });

  const notify = el('input', {
    id: 'contact-sms',
    name: 'notifyBySms',
    type: 'checkbox',
    'aria-describedby': 'contact-sms-help',
  });
  const smsChoice =
    options.smsNumber === undefined || options.smsNumber === null
      ? null
      : el(
          'div',
          { class: 'field checkbox' },
          notify,
          el(
            'label',
            { for: 'contact-sms' },
            tr('Text me when there is news', 'Avísenme por SMS cuando haya novedades'),
          ),
          el(
            'p',
            { id: 'contact-sms-help', class: 'help' },
            tr(
              `For a phone with no data plan. The text says only that there is news; reply with your code to ${options.smsNumber} to read it.`,
              `Para un teléfono sin datos. El SMS solo dice que hay novedades; responde con tu código al ${options.smsNumber} para leerlas.`,
            ),
          ),
        );

  const confirm = el('button', { type: 'submit' }, options.confirmLabel);
  const decline = el('button', { type: 'button', class: 'secondary' }, options.declineLabel);

  const form = el(
    'form',
    { class: 'contact-form', novalidate: '' },
    options.caller === undefined
      ? null
      : el(
          'p',
          { class: 'notice' },
          tr(
            `The assistant on ${options.caller} asked ${options.shelterName} to take this request. Type your details here, not in the chat: that site only gets a confirmation.`,
            `El asistente de ${options.caller} le pidió a ${options.shelterName} recibir esta solicitud. Escribe tus datos aquí, no en el chat: ese sitio solo recibe una confirmación.`,
          ),
        ),
    el(
      'section',
      { class: 'panel', 'aria-label': tr('Who you are looking for', 'A quién buscas') },
      el('p', {}, el('strong', {}, tr('Looking for: ', 'Buscas a: ')), describeSought(options.sought)),
      el(
        'p',
        { class: 'muted' },
        tr(
          `${options.shelterName} keeps this request and asks the person if they are, or come, here. They decide whether to answer you.`,
          `${options.shelterName} guarda esta solicitud y le pregunta a la persona si está o llega aquí. Ella decide si te responde.`,
        ),
      ),
    ),
    errorLine,
    el(
      'fieldset',
      {},
      el('legend', {}, tr('How can they reach you?', '¿Cómo te pueden localizar?')),
      el(
        'div',
        { class: 'field' },
        el(
          'label',
          { for: 'contact-contact' },
          tr(
            'Phone, email or where to find you (required)',
            'Teléfono, correo o dónde encontrarte (obligatorio)',
          ),
        ),
        contact,
        el(
          'p',
          { id: 'contact-contact-help', class: 'help' },
          tr(
            'Only shelter staff see this. It is given to the person if they choose to answer.',
            'Solo lo ve el personal del albergue. Se le da a la persona si decide responder.',
          ),
        ),
      ),
      smsChoice,
      el(
        'div',
        { class: 'field' },
        el(
          'label',
          { for: 'contact-relationship' },
          tr('Your relationship to them', 'Tu relación con la persona'),
        ),
        relationship,
        el(
          'p',
          { id: 'contact-relationship-help', class: 'help' },
          tr('For example: son, neighbour, friend.', 'Por ejemplo: hijo, vecina, amigo.'),
        ),
      ),
      el(
        'div',
        { class: 'field' },
        el(
          'label',
          { for: 'contact-message' },
          tr('A short message for them', 'Un mensaje corto para la persona'),
        ),
        message,
        el(
          'p',
          { id: 'contact-message-help', class: 'help' },
          tr(
            `Staff read it to them. Up to ${LIMITS.message} characters.`,
            `El personal se lo lee. Hasta ${LIMITS.message} caracteres.`,
          ),
        ),
      ),
    ),
    el(
      'p',
      { class: 'notice warning' },
      tr(
        'Shelters never ask for money. Nobody needs to pay to find or release anyone.',
        'Los albergues nunca piden dinero. Nadie tiene que pagar para encontrar o liberar a alguien.',
      ),
    ),
    el('div', { class: 'actions' }, confirm, decline),
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const seeker: Seeker = {
      contact: contact.value.trim(),
      relationship: relationship.value.trim(),
      message: message.value.trim(),
      ...(smsChoice !== null && notify.checked ? { notifyBySms: true } : {}),
      lang: lang(),
    };
    if (seeker.contact.length === 0) {
      errorLine.textContent = tr(
        'Please say how the person can reach you.',
        'Di cómo te puede localizar la persona.',
      );
      errorLine.hidden = false;
      contact.setAttribute('aria-invalid', 'true');
      contact.focus();
      return;
    }
    if (seeker.notifyBySms === true && seeker.contact.replace(/\D/g, '').length < 10) {
      errorLine.textContent = tr(
        'To get texts, write a phone number with its area code.',
        'Para recibir SMS, escribe un teléfono con lada.',
      );
      errorLine.hidden = false;
      contact.setAttribute('aria-invalid', 'true');
      contact.focus();
      return;
    }
    options.onSubmit(seeker);
  });
  decline.addEventListener('click', () => {
    options.onCancel();
  });
  return form;
}

/**
 * Opens the contact form in a modal dialog on the shelter's page.
 * Resolves with the family's details, or undefined when they decline or press Escape.
 */
export function askForContact(
  shelterName: string,
  sought: PersonQuery,
  smsNumber?: string | null,
): Promise<Seeker | undefined> {
  return new Promise((resolve) => {
    const dialog = el('dialog', { class: 'contact-dialog', 'aria-labelledby': 'contact-title' });
    let answer: Seeker | undefined;
    const title = el(
      'h2',
      { id: 'contact-title', tabindex: '-1' },
      tr(`Leave a request with ${shelterName}?`, `¿Dejar una solicitud en ${shelterName}?`),
    );
    const form = contactForm({
      shelterName,
      sought,
      smsNumber,
      confirmLabel: tr('Leave my request', 'Dejar mi solicitud'),
      declineLabel: tr("Don't send", 'No enviar'),
      onSubmit: (seeker) => {
        answer = seeker;
        dialog.close();
      },
      onCancel: () => {
        dialog.close();
      },
    });
    dialog.append(title, form);
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    document.body.append(dialog);
    dialog.showModal();
    title.focus();
  });
}
