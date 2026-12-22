/**
 * The shelter's public page. Everything here works with no AI model and no key: the search, the
 * request form and the status check call the same `App.page` methods the agent's actions use.
 */
import { askForContact } from './lib/contact-form.ts';
import { channels, noDataNote } from './lib/no-data.ts';
import {
  byId,
  compact,
  el,
  explainReasons,
  explainResult,
  explainState,
  field,
  formById,
  list,
  readSearchFragment,
  startLang,
  tr,
} from '@lazo/web-kit';
import type { PersonQuery } from '@lazo/protocol';
import { App, toQuery, type PersonArgs } from './lib/shelter-page.ts';

const kindLabel = (kind: 'shelter' | 'hospital' | 'field_post') =>
  ({
    shelter: tr('Shelter', 'Albergue'),
    hospital: tr('Hospital', 'Hospital'),
    field_post: tr('Field post', 'Puesto de socorro'),
  })[kind];

let shelterName = '';

async function renderFacts(): Promise<void> {
  const info = await App.page.info();
  shelterName = info.name;
  document.title = `${info.name} · Lazo`;
  byId('shelter-name').textContent = info.name;
  byId('shelter-kind').textContent = kindLabel(info.kind);
  byId('shelter-locality').textContent = info.locality;
  byId('shelter-operator').textContent = info.operator;
  byId('safety-notice').textContent = tr(
    info.safetyNotice,
    'Los albergues nunca piden dinero, datos bancarios ni tarjetas de regalo para encontrar o liberar a nadie. Si alguien lo hace, es una estafa: cuelga y denúncialo.',
  );
  byId('fact-address').textContent = info.address;
  byId('fact-hours').textContent = info.hours;
  byId('fact-services').replaceChildren(list(info.services, tr('Not listed.', 'Sin datos.')));
  byId('fact-needs').replaceChildren(
    list(info.needs, tr('Nothing listed today.', 'Hoy no hay nada en la lista.')),
  );
  byId('fact-donotbring').replaceChildren(list(info.doNotBring, tr('Nothing listed.', 'Nada en la lista.')));
  const updated = new Date(info.updatedAt);
  byId('fact-updated').textContent =
    updated.getTime() > 0
      ? tr(
          `Updated by staff on ${updated.toLocaleString()}.`,
          `Actualizado por el personal el ${updated.toLocaleString('es-MX')}.`,
        )
      : tr('As first published by this place.', 'Tal como lo publicó este lugar.');
  byId('key-id').textContent = info.keyId;
  // Closed emergency (ADR 0014): say it first, with the date the list is deleted.
  const closing = byId('closing-notice');
  closing.hidden = info.closing === undefined;
  if (info.closing !== undefined) {
    const closedOn = new Date(info.closing.closedAt).toLocaleDateString(tr('en', 'es-MX'));
    const deletedOn = new Date(info.closing.deleteAfter).toLocaleDateString(tr('en', 'es-MX'));
    closing.textContent = tr(
      `This place closed on ${closedOn} and takes no new requests. Its list of people will be deleted on ${deletedOn}. Requests already left can still be checked by code until then.`,
      `Este lugar cerró el ${closedOn} y ya no recibe solicitudes. Su lista de personas se borrará el ${deletedOn}. Hasta entonces, las solicitudes que ya se dejaron se pueden consultar con su código.`,
    );
  }
}

function personFromForm(form: HTMLFormElement): PersonArgs {
  const number = (name: string) => {
    const value = field(form, name);
    return value === undefined ? undefined : Number(value);
  };
  const sex = field(form, 'sex');
  return {
    givenNames: field(form, 'givenNames') ?? '',
    firstSurname: field(form, 'firstSurname'),
    secondSurname: field(form, 'secondSurname'),
    ageYears: number('age'),
    sex: sex === 'female' || sex === 'male' ? sex : undefined,
    hometown: field(form, 'hometown'),
  };
}

function wireSearch(): void {
  const form = formById('search-form');
  const result = byId('search-result');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const query = toQuery(personFromForm(form));
      if ('ok' in query) {
        result.replaceChildren(el('p', { class: 'field-error' }, query.reason));
        return;
      }
      result.replaceChildren(
        el('p', { class: 'muted' }, tr('Asking this place…', 'Preguntando a este lugar…')),
      );
      const outcome = await App.page.check(query);
      if (!outcome.ok) {
        result.replaceChildren(el('p', { class: 'field-error' }, outcome.reason));
        return;
      }
      renderOutcome(result);
    })();
  });
  // The agent's searches show here too, so the page and the chat never disagree.
  App.page.onChange(() => {
    renderOutcome(result);
  });
}

function renderOutcome(result: HTMLElement): void {
  const last = App.page.lastCheck;
  if (last === undefined) return;
  const { query, outcome } = last;
  const candidates =
    outcome.answer.result.status === 'possible_match' ? outcome.answer.result.candidates : [];
  const canLeave = outcome.answer.result.status !== 'refused';
  const leave = el('button', { type: 'button' }, tr('Leave a request', 'Dejar una solicitud'));
  leave.addEventListener('click', () => {
    void leaveRequestFromPage(query, result);
  });
  result.replaceChildren(
    ...compact(
      el('p', { class: 'result-text' }, explainResult(outcome.answer.result, shelterName)),
      candidates.length === 0
        ? null
        : el(
            'ul',
            { class: 'reasons' },
            ...candidates.map((c) =>
              el(
                'li',
                {},
                `${c.band === 'strong' ? tr('Close match', 'Coincidencia cercana') : tr('Possible match', 'Posible coincidencia')}: ${explainReasons(c.reasons)}.`,
              ),
            ),
          ),
      el(
        'p',
        { class: outcome.verified ? 'verified' : 'field-error' },
        outcome.verified
          ? tr('Signed by this place.', 'Firmado por este lugar.')
          : tr(
              'Warning: this answer is not signed by this place.',
              'Cuidado: esta respuesta no está firmada por este lugar.',
            ),
      ),
      canLeave ? leave : null,
    ),
  );
}

async function leaveRequestFromPage(
  query: NonNullable<typeof App.page.lastCheck>['query'],
  result: HTMLElement,
): Promise<void> {
  const info = await App.page.info();
  const found = await channels();
  const seeker = await askForContact(info.name, query, found?.sms);
  if (seeker === undefined) return;
  const left = await App.page.leaveRequest(query, App.page.refFor(query), seeker);
  if ('ok' in left) {
    result.append(el('p', { class: 'field-error', role: 'alert' }, left.reason));
    return;
  }
  notifyDesk(info.id, left.code);
  const code = el('p', { class: 'code', tabindex: '-1' }, left.code);
  result.replaceChildren(
    el('h3', {}, tr('Your request is kept', 'Tu solicitud quedó guardada')),
    el(
      'p',
      {},
      tr(
        'Write down this code. Use it here, or give it to anyone helping you, to check for an answer:',
        'Anota este código. Úsalo aquí, o dáselo a quien te ayude, para ver si hay respuesta:',
      ),
    ),
    code,
    el(
      'p',
      { class: 'muted' },
      tr(
        'Staff will look for the person and ask them. They decide whether to answer you.',
        'El personal buscará a la persona y le preguntará. Ella decide si te responde.',
      ),
    ),
    noDataNote(found),
  );
  code.focus();
}

let lastStatus: Awaited<ReturnType<typeof App.page.status>> | undefined;

function wireStatus(): void {
  const form = formById('status-form');
  const result = byId('status-result');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const code = field(form, 'code') ?? '';
      const status = await App.page.status(code);
      lastStatus = status;
      if (!status.ok) {
        result.replaceChildren(el('p', { class: 'field-error' }, status.reason));
        return;
      }
      result.replaceChildren(
        ...compact(
          el('p', { class: 'result-text' }, explainState(status.status.state)),
          status.status.reply === undefined ? null : el('blockquote', {}, status.status.reply),
          el(
            'p',
            { class: status.verified ? 'verified' : 'field-error' },
            status.verified
              ? tr('Signed by this place.', 'Firmado por este lugar.')
              : tr('Warning: not signed by this place.', 'Cuidado: no está firmado por este lugar.'),
          ),
        ),
      );
    })();
  });
}

/** Filled in at build time from LAZO_DESK_ORIGINS: the family desks this shelter trusts. */
declare const __LAZO_DESK_ORIGINS__: string[];

/** Tells the desk window that opened this page the code, so the family's list updates itself. */
function notifyDesk(shelterId: string, code: string): void {
  const opener = window.opener as Window | null;
  if (opener === null) return;
  for (const origin of __LAZO_DESK_ORIGINS__) {
    opener.postMessage({ type: 'lazo/request-left', shelterId, code }, origin);
  }
}

/** A family desk opened this page with a search in the fragment: fill the form and ask. */
function searchFromFragment(): void {
  const query: PersonQuery | undefined = readSearchFragment(location.hash);
  if (query === undefined) return;
  history.replaceState(null, '', location.pathname + location.search);
  const form = formById('search-form');
  const set = (name: string, value: string | undefined) => {
    const control = form.elements.namedItem(name);
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement)
      control.value = value ?? '';
  };
  set('givenNames', query.givenNames);
  set('firstSurname', query.firstSurname);
  set('secondSurname', query.secondSurname);
  set(
    'age',
    query.age === undefined
      ? undefined
      : 'years' in query.age
        ? String(query.age.years)
        : String(Math.round((query.age.min + query.age.max) / 2)),
  );
  set('sex', query.sex);
  set('hometown', query.hometown);
  form.requestSubmit();
  byId('search').scrollIntoView();
}

startLang();
document.addEventListener('lazo:lang', () => {
  void renderFacts();
  renderOutcome(byId('search-result'));
  if (lastStatus !== undefined) formById('status-form').requestSubmit();
});

renderFacts().catch(() => {
  byId('shelter-name').textContent = tr(
    'This shelter could not be reached',
    'No se pudo contactar a este lugar',
  );
});
wireSearch();
wireStatus();
searchFromFragment();
