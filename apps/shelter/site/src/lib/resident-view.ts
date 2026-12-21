/**
 * The screen staff hand to the person who is being looked for (ADR 0010). Large, bilingual
 * (Spanish first), one decision per screen: the person decides, not staff and not the system.
 */
import { ApiError, call } from './api.ts';
import { el } from '@lazo/web-kit';
import { startRecording, type Recording } from './media.ts';

export interface AskedRequest {
  readonly id: string;
  readonly seeker: { readonly contact: string; readonly relationship: string; readonly message: string };
}

const both = (es: string, en: string) =>
  el('span', { class: 'both' }, el('span', { lang: 'es' }, es), el('span', { lang: 'en', class: 'en' }, en));

export function showToPerson(request: AskedRequest, onDone: () => Promise<void>): void {
  const dialog = el('dialog', { class: 'resident-view', 'aria-labelledby': 'rv-title' });
  const body = el('div', { class: 'rv-body' });
  const close = () => {
    dialog.close();
  };
  dialog.addEventListener('close', () => {
    dialog.remove();
    void onDone();
  });

  const answer = async (payload: object, thanksEs: string, thanksEn: string) => {
    try {
      await call('POST', `/api/staff/requests/${request.id}/answer`, payload);
      body.replaceChildren(
        el('h2', { id: 'rv-title', tabindex: '-1' }, both('Gracias. Ya quedó.', 'Thank you. It is done.')),
        el('p', { class: 'rv-lead' }, both(thanksEs, thanksEn)),
        button('Cerrar', 'Close', close),
      );
    } catch (error) {
      body.append(
        el(
          'p',
          { class: 'field-error', role: 'alert' },
          error instanceof ApiError ? `No se pudo guardar (${error.code}).` : 'Sin conexión.',
        ),
      );
    }
    body.querySelector<HTMLElement>('#rv-title')?.focus();
  };

  const firstScreen = () => {
    const who = request.seeker.relationship.length > 0 ? request.seeker.relationship : 'Alguien / Someone';
    body.replaceChildren(
      el(
        'h2',
        { id: 'rv-title', tabindex: '-1' },
        both('Alguien te está buscando', 'Someone is looking for you'),
      ),
      el('p', { class: 'rv-who' }, who),
      request.seeker.message.length > 0
        ? el('blockquote', { class: 'rv-message' }, request.seeker.message)
        : '',
      el('p', { class: 'rv-lead' }, both('Tú decides qué pasa ahora.', 'You decide what happens now.')),
      el(
        'div',
        { class: 'rv-choices' },
        button('Quiero responder', 'I want to answer', replyScreen, 'primary'),
        button(
          'Solo diles que estoy a salvo',
          'Only tell them I am safe',
          () =>
            void answer(
              { kind: 'safe_only' },
              'Les diremos que estás a salvo, sin decir dónde.',
              'We will tell them you are safe, without saying where.',
            ),
        ),
        button(
          'No quiero contacto',
          'I do not want contact',
          () =>
            void answer(
              { kind: 'decline' },
              'No les diremos nada. Tu decisión es privada.',
              'We will tell them nothing. Your choice is private.',
            ),
        ),
        button(
          'No soy yo',
          'This is not me',
          () =>
            void answer(
              { kind: 'not_them' },
              'Seguiremos buscando a quien buscan.',
              'We will keep looking for the person they want.',
            ),
        ),
      ),
    );
    body.querySelector<HTMLElement>('#rv-title')?.focus();
  };

  const replyScreen = () => {
    const text = el('textarea', { id: 'rv-reply', rows: '3', maxlength: '280' });
    const dictate = el(
      'button',
      { type: 'button', class: 'secondary', 'aria-pressed': 'false' },
      '🎙 ',
      both('Dictar', 'Dictate'),
    );
    let recording: Recording | undefined;
    const stop = async () => {
      const current = recording;
      if (current === undefined) return;
      recording = undefined;
      dictate.setAttribute('aria-pressed', 'false');
      try {
        const wav = await current.stop();
        const response = await fetch('/api/staff/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'audio/wav' },
          body: new Blob([new Uint8Array(wav)], { type: 'audio/wav' }),
          credentials: 'same-origin',
        });
        const heard = response.ok ? ((await response.json()) as { text: string }).text : '';
        text.value = [text.value, heard].filter((part) => part.length > 0).join(' ');
      } catch {
        // the person can still type
      }
      text.focus();
    };
    dictate.addEventListener('click', () => {
      if (recording !== undefined) {
        void stop();
        return;
      }
      void startRecording(() => void stop()).then((started) => {
        recording = started;
        dictate.setAttribute('aria-pressed', 'true');
      });
    });
    body.replaceChildren(
      el(
        'h2',
        { id: 'rv-title', tabindex: '-1' },
        both('¿Qué quieres decirles?', 'What do you want to tell them?'),
      ),
      el(
        'p',
        { class: 'rv-lead' },
        both(
          'Un teléfono, un mensaje o dónde verse. Solo esto se compartirá.',
          'A phone number, a message or where to meet. Only this will be shared.',
        ),
      ),
      request.seeker.contact.length > 0
        ? el(
            'p',
            {},
            both('Te dejaron este contacto: ', 'They left this contact: '),
            el('strong', {}, request.seeker.contact),
          )
        : '',
      el('label', { for: 'rv-reply' }, both('Tu respuesta', 'Your answer')),
      text,
      el(
        'div',
        { class: 'rv-choices' },
        dictate,
        button(
          'Enviar mi respuesta',
          'Send my answer',
          () => {
            if (text.value.trim().length === 0) {
              text.focus();
              return;
            }
            void answer(
              { kind: 'connect', reply: text.value.trim() },
              'Le daremos tu respuesta a quien te busca.',
              'We will give your answer to the person looking for you.',
            );
          },
          'primary',
        ),
        button('Regresar', 'Back', firstScreen),
      ),
    );
    body.querySelector<HTMLElement>('#rv-title')?.focus();
  };

  dialog.append(body);
  document.body.append(dialog);
  dialog.showModal();
  firstScreen();
}

function button(es: string, en: string, onClick: () => void, kind = 'secondary'): HTMLButtonElement {
  const b = el('button', { type: 'button', class: kind === 'primary' ? '' : 'secondary' }, both(es, en));
  b.addEventListener('click', onClick);
  return b;
}
