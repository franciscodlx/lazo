import { createHash } from 'node:crypto';
import express, { type Request, type Response } from 'express';
import type { TracingState } from '@lazo/protocol';
import type { GetTracingStatus } from '../../application/tracing.ts';
import type { RateLimiter } from './rate-limit.ts';

/**
 * The light status page (ADR 0020): `/c`. One HTML document, no script, no image, no web font,
 * well under 10 KB, so it opens on a feature phone, on 2G, in Opera Mini, or in a zero-rated
 * browser. It reads the same signed status as the API; only its form is different. The code is
 * posted, never put in the URL, so it stays out of history and logs.
 */

type Lang = 'en' | 'es';

const CSS =
  'body{font:16px/1.5 system-ui,sans-serif;margin:0 auto;max-width:34em;padding:1em;color:#1a1a1a;background:#fff}' +
  'h1{font-size:1.25em;margin:.2em 0}label{display:block;font-weight:600;margin-top:1em}' +
  'input{font:inherit;font-size:1.2em;width:100%;box-sizing:border-box;padding:.4em;border:2px solid #444;letter-spacing:.08em;text-transform:uppercase}' +
  'button{font:inherit;margin-top:.8em;padding:.5em 1.2em;border:0;background:#1d4ed8;color:#fff;border-radius:4px}' +
  '.s{border-left:6px solid #1d4ed8;padding:.4em .8em;background:#eef2ff;margin:1em 0}.e{border-color:#b91c1c;background:#fef2f2}' +
  'small,.m{color:#444}a{color:#1d4ed8}';
/** The CSP names this exact stylesheet by hash: no other style, and no script, can run here. */
const CSS_HASH = createHash('sha256').update(CSS).digest('base64');
const CSP = `default-src 'none'; style-src 'sha256-${CSS_HASH}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;

const T = {
  title: ['Check your request', 'Consulta tu solicitud'],
  lead: [
    'Type the code you got when you left your request at this place.',
    'Escribe el código que recibiste al dejar tu solicitud en este lugar.',
  ],
  label: ['Your code', 'Tu código'],
  check: ['Check', 'Consultar'],
  sms: ['No data? Text your code to', '¿Sin datos? Manda tu código por SMS al'],
  full: ['Full site', 'Sitio completo'],
  other: ['Español', 'English'],
  invalid_code: [
    'That code is not complete. It looks like LZ-7K2M-9QXD.',
    'Ese código está incompleto. Se ve así: LZ-7K2M-9QXD.',
  ],
  not_found: [
    'No request here has that code. Each code works only at the place that gave it.',
    'Ninguna solicitud de aquí tiene ese código. Cada código sirve solo en el lugar que lo dio.',
  ],
  too_many: ['Too many tries. Wait a minute and try again.', 'Demasiados intentos. Espera un minuto.'],
  never_pay: [
    'Places never ask for money. Nobody needs to pay to find anyone.',
    'Los lugares nunca piden dinero. Nadie tiene que pagar para encontrar a alguien.',
  ],
} satisfies Record<string, [string, string]>;

const STATES: Record<TracingState, [string, string]> = {
  waiting: [
    'Your request is waiting. Staff ask everyone who arrives. Check again later.',
    'Tu solicitud sigue en espera. El personal pregunta a cada persona que llega. Vuelve a consultar más tarde.',
  ],
  safe: [
    'The person is safe here. They chose not to share more for now.',
    'La persona está a salvo aquí. Por ahora eligió no compartir más.',
  ],
  reply: ['The person answered:', 'La persona respondió:'],
  closed: [
    'This request is closed. You can leave a new one at any place.',
    'Esta solicitud está cerrada. Puedes dejar una nueva en cualquier lugar.',
  ],
};

export function langFrom(req: Request): Lang {
  const asked = req.query['lang'];
  if (asked === 'es' || asked === 'en') return asked;
  const header = (req.get('accept-language') ?? '').trim().toLowerCase();
  return header.startsWith('es') ? 'es' : header.length === 0 ? 'es' : 'en';
}

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export interface LiteOptions {
  readonly placeName: string;
  readonly status: GetTracingStatus;
  readonly limiter: RateLimiter;
  /** The place's SMS number, when it has one (ADR 0020). */
  readonly smsNumber?: string | undefined;
}

export function litePage(
  options: Pick<LiteOptions, 'placeName' | 'smsNumber'>,
  lang: Lang,
  result?:
    | { kind: 'status'; state: TracingState; code: string; reply?: string | undefined }
    | { kind: 'problem'; text: string },
): string {
  const i = lang === 'en' ? 0 : 1;
  const t = (key: keyof typeof T) => escape(T[key][i]);
  const other: Lang = lang === 'en' ? 'es' : 'en';
  let box = '';
  if (result?.kind === 'status') {
    box =
      `<div class="s" role="status"><p><strong>${escape(result.code)}</strong></p><p>${escape(STATES[result.state][i])}</p>` +
      (result.state === 'reply' ? `<p><strong>“${escape(result.reply ?? '')}”</strong></p>` : '') +
      '</div>';
  } else if (result?.kind === 'problem') {
    box = `<div class="s e" role="alert"><p>${escape(result.text)}</p></div>`;
  }
  const sms =
    options.smsNumber === undefined
      ? ''
      : `<p>${t('sms')} <a href="sms:${escape(options.smsNumber)}">${escape(options.smsNumber)}</a></p>`;
  return (
    `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex">' +
    `<title>${t('title')} · ${escape(options.placeName)}</title><style>${CSS}</style></head><body>` +
    `<p class="m">${escape(options.placeName)} · Lazo</p><h1>${t('title')}</h1>${box}` +
    `<form method="post" action="/c?lang=${lang}"><p>${t('lead')}</p>` +
    `<label for="code">${t('label')}</label>` +
    '<input id="code" name="code" required maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="LZ-7K2M-9QXD">' +
    `<button type="submit">${t('check')}</button></form>${sms}` +
    `<p><small>${t('never_pay')}</small></p>` +
    `<p><small><a href="/c?lang=${other}">${t('other')}</a> · <a href="/">${t('full')}</a></small></p>` +
    '</body></html>'
  );
}

export function liteRouter(options: LiteOptions): express.Router {
  const router = express.Router();
  const send = (res: Response, status: number, html: string) => {
    res
      .status(status)
      .set('Content-Security-Policy', CSP)
      .set('Cache-Control', 'no-store')
      .set('Referrer-Policy', 'no-referrer')
      .type('html')
      .send(html);
  };
  router.get('/c', (req, res) => {
    send(res, 200, litePage(options, langFrom(req)));
  });
  router.post('/c', express.urlencoded({ extended: false, limit: '1kb' }), async (req, res) => {
    const lang = langFrom(req);
    const i = lang === 'en' ? 0 : 1;
    if (!options.limiter.take(req.ip ?? 'unknown')) {
      send(res, 429, litePage(options, lang, { kind: 'problem', text: T.too_many[i] }));
      return;
    }
    const body = req.body as { code?: unknown } | undefined;
    const code = typeof body?.code === 'string' ? body.code : '';
    const status = await options.status.execute(code);
    if (!status.ok) {
      send(
        res,
        status.error === 'not_found' ? 404 : 400,
        litePage(options, lang, { kind: 'problem', text: T[status.error][i] }),
      );
      return;
    }
    const { payload } = status.value;
    send(
      res,
      200,
      litePage(options, lang, {
        kind: 'status',
        state: payload.state,
        code: payload.code,
        reply: payload.reply,
      }),
    );
  });
  return router;
}
