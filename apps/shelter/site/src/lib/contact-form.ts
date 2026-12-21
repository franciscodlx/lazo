import type { PersonQuery } from '@lazo/protocol';
import type { Seeker } from './api.ts';
import { el } from './dom.ts';

/** Limits match the shelter's domain rules (`LIMITS` in tracing-request.ts). */
const LIMITS = { contact: 120, relationship: 40, message: 280 } as const;

export interface ContactFormOptions {
  readonly shelterName: string;
  readonly sought: PersonQuery;
  /** Host of the agentic site that asked, when the form opens in the bridge window. */
  readonly caller?: string | undefined;
  readonly confirmLabel: string;
  readonly declineLabel: string;
  onSubmit(seeker: Seeker): void;
  onCancel(): void;
}

export function describeSought(query: PersonQuery): string {
  const name = [query.givenNames, query.firstSurname, query.secondSurname].filter(Boolean).join(' ');
  const age =
    query.age === undefined
      ? ''
      : 'years' in query.age
        ? `, ${query.age.years}`
        : `, ${query.age.min}–${query.age.max}`;
  const from = query.hometown === undefined ? '' : `, from ${query.hometown}`;
  return `${name}${age}${from}`;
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
          `The assistant on ${options.caller} asked ${options.shelterName} to take this request. Type your details here, not in the chat: that site only gets a confirmation.`,
        ),
    el(
      'section',
      { class: 'panel', 'aria-label': 'Who you are looking for' },
      el('p', {}, el('strong', {}, 'Looking for: '), describeSought(options.sought)),
      el(
        'p',
        { class: 'muted' },
        `${options.shelterName} keeps this request and asks the person if they are, or come, here. They decide whether to answer you.`,
      ),
    ),
    errorLine,
    el(
      'fieldset',
      {},
      el('legend', {}, 'How can they reach you?'),
      el(
        'div',
        { class: 'field' },
        el('label', { for: 'contact-contact' }, 'Phone, email or where to find you (required)'),
        contact,
        el(
          'p',
          { id: 'contact-contact-help', class: 'help' },
          'Only shelter staff see this. It is given to the person if they choose to answer.',
        ),
      ),
      el(
        'div',
        { class: 'field' },
        el('label', { for: 'contact-relationship' }, 'Your relationship to them'),
        relationship,
        el('p', { id: 'contact-relationship-help', class: 'help' }, 'For example: son, neighbour, friend.'),
      ),
      el(
        'div',
        { class: 'field' },
        el('label', { for: 'contact-message' }, 'A short message for them'),
        message,
        el(
          'p',
          { id: 'contact-message-help', class: 'help' },
          `Staff read it to them. Up to ${LIMITS.message} characters.`,
        ),
      ),
    ),
    el(
      'p',
      { class: 'notice warning' },
      'Shelters never ask for money. Nobody needs to pay to find or release anyone.',
    ),
    el('div', { class: 'actions' }, confirm, decline),
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const seeker: Seeker = {
      contact: contact.value.trim(),
      relationship: relationship.value.trim(),
      message: message.value.trim(),
    };
    if (seeker.contact.length === 0) {
      errorLine.textContent = 'Please say how the person can reach you.';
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
export function askForContact(shelterName: string, sought: PersonQuery): Promise<Seeker | undefined> {
  return new Promise((resolve) => {
    const dialog = el('dialog', { class: 'contact-dialog', 'aria-labelledby': 'contact-title' });
    let answer: Seeker | undefined;
    const title = el('h2', { id: 'contact-title', tabindex: '-1' }, `Leave a request with ${shelterName}?`);
    const form = contactForm({
      shelterName,
      sought,
      confirmLabel: 'Leave my request',
      declineLabel: "Don't send",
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
