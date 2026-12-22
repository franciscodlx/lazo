/**
 * leave_request, shared with trusted family desks. It runs in a window on this shelter's origin
 * that the visitor sees (write-window.js pattern): the family checks the request and types how to
 * reach them here. The calling site's agent gets only "kept" and, as private context, the code.
 */
import { PERSON_SCHEMA } from '../lib/actions.ts';
import { contactForm } from '../lib/contact-form.ts';
import { el, tr } from '@lazo/web-kit';
import { channels, noDataNote } from '../lib/no-data.ts';
import { App, toQuery, type PersonArgs } from '../lib/shelter-page.ts';

interface CallContext {
  readonly callerOrigin?: string;
}

type Result =
  | { ok: false; reason: string }
  | { ok: true; state: string; note: string; sly_data: { tracing_code: string; tracing_shelter: string } };

export const LeaveRequestWindow = {
  definition(callers: readonly string[]) {
    return {
      name: 'leave_request',
      description:
        "Leave a request with this place for the person the visitor is looking for, after website_check_person, with the same person details. A window opens on this place's site, where the visitor checks the request and types how to reach them, so never ask for their phone, email or address. It returns once the visitor has sent or cancelled there. The tracing code goes to the visitor privately: never ask for it or make one up. Returns ok true when kept, or ok false with the reason.",
      effect: 'irreversible',
      availability: 'bridge',
      callerOrigins: [...callers],
      confirmsInWindow: true,
      slyData: { writes: ['tracing_code', 'tracing_shelter'] },
      inputSchema: {
        ...PERSON_SCHEMA,
        properties: {
          ...PERSON_SCHEMA.properties,
          ref: {
            type: 'string',
            maxLength: 64,
            description: 'The candidate ref from website_check_person, if any.',
          },
        },
      },
      execute: (args: PersonArgs & { ref?: string }, context?: CallContext) =>
        LeaveRequestWindow.start(args, context),
    };
  },

  async start(args: PersonArgs & { ref?: string }, context?: CallContext): Promise<Result> {
    const query = toQuery(args);
    if ('ok' in query) return query;
    const info = await App.page.info();
    const caller = hostOf(context?.callerOrigin);
    const found = await channels();
    return new Promise<Result>((resolve) => {
      document.title = tr(`Leave a request · ${info.name}`, `Dejar una solicitud · ${info.name}`);
      const sheet = el('link', { rel: 'stylesheet', href: new URL('../styles.css', location.href).href });
      document.head.append(sheet);
      const main = el('main', { class: 'window' });
      const title = el(
        'h1',
        { tabindex: '-1' },
        tr(`Leave a request with ${info.name}`, `Dejar una solicitud en ${info.name}`),
      );
      let done = false;
      const form = contactForm({
        shelterName: info.name,
        sought: query,
        caller,
        smsNumber: found?.sms,
        confirmLabel: tr('Leave my request', 'Dejar mi solicitud'),
        declineLabel: tr("Don't send", 'No enviar'),
        onSubmit: (seeker) => {
          if (done) return;
          done = true;
          void (async () => {
            const left = await App.page.leaveRequest(query, args.ref, seeker).catch(() => undefined);
            if (left === undefined) {
              main.replaceChildren(
                el('h2', {}, tr('We could not confirm it', 'No pudimos confirmarla')),
                el(
                  'p',
                  {},
                  tr(
                    'The connection dropped. Ask staff at the shelter whether your request arrived before sending it again.',
                    'Se cortó la conexión. Pregunta al personal del albergue si llegó tu solicitud antes de enviarla otra vez.',
                  ),
                ),
              );
              resolve({
                ok: false,
                reason:
                  'Unknown outcome: the connection dropped while sending. Do not send it again; ask the visitor to check with the shelter.',
              });
              return;
            }
            if ('ok' in left) {
              done = false;
              main.append(el('p', { class: 'field-error', role: 'alert' }, left.reason));
              return;
            }
            main.replaceChildren(
              el('h2', {}, tr('Your request is kept', 'Tu solicitud quedó guardada')),
              el(
                'p',
                {},
                tr(
                  'Write down this code to check for an answer:',
                  'Anota este código para ver si hay respuesta:',
                ),
              ),
              el('p', { class: 'code' }, left.code),
              noDataNote(found),
              el(
                'p',
                { class: 'muted' },
                tr(
                  `This window closes now. The chat on ${caller} shows the code to you privately.`,
                  `Esta ventana se cierra ahora. El chat de ${caller} te muestra el código en privado.`,
                ),
              ),
            );
            resolve({
              ok: true,
              state: left.status.payload.state,
              note: "Kept. The visitor typed their details in this place's window. Staff will ask the person, who decides whether to answer.",
              sly_data: { tracing_code: left.code, tracing_shelter: info.id },
            });
          })();
        },
        onCancel: () => {
          if (done) return;
          done = true;
          main.replaceChildren(
            el('h2', {}, tr('Not sent', 'No se envió')),
            el(
              'p',
              {},
              tr(
                `Nothing was sent. This window closes now, and the chat on ${caller} carries on.`,
                `No se envió nada. Esta ventana se cierra ahora y el chat de ${caller} sigue.`,
              ),
            ),
          );
          resolve({ ok: false, reason: "The visitor cancelled in the shelter's window. Nothing was sent." });
        },
      });
      main.append(title, form);
      document.body.append(
        el('header', { class: 'site-header' }, el('span', { class: 'brand' }, info.name)),
        main,
      );
      title.focus();
    });
  },
};

function hostOf(origin: string | undefined): string {
  try {
    return origin === undefined ? 'another site' : new URL(origin).host;
  } catch {
    return 'another site';
  }
}
