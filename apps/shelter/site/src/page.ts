/**
 * The shelter's public page. Everything here works with no AI model and no key: the search, the
 * request form and the status check call the same `App.page` methods the agent's actions use.
 */
import { askForContact } from './lib/contact-form.ts';
import { byId, compact, el, field, formById, list, readSearchFragment } from '@lazo/web-kit';
import type { PersonQuery } from '@lazo/protocol';
import { App, toQuery, type PersonArgs } from './lib/shelter-page.ts';

const KIND_LABEL = { shelter: 'Shelter', hospital: 'Hospital', field_post: 'Field post' } as const;

async function renderFacts(): Promise<void> {
  const info = await App.page.info();
  document.title = `${info.name} · Lazo`;
  byId('shelter-name').textContent = info.name;
  byId('shelter-kind').textContent = KIND_LABEL[info.kind];
  byId('shelter-locality').textContent = info.locality;
  byId('shelter-operator').textContent = info.operator;
  byId('safety-notice').textContent = info.safetyNotice;
  byId('fact-address').textContent = info.address;
  byId('fact-hours').textContent = info.hours;
  byId('fact-services').replaceChildren(list(info.services, 'Not listed.'));
  byId('fact-needs').replaceChildren(list(info.needs, 'Nothing listed today.'));
  byId('fact-donotbring').replaceChildren(list(info.doNotBring, 'Nothing listed.'));
  const updated = new Date(info.updatedAt);
  byId('fact-updated').textContent =
    updated.getTime() > 0
      ? `Updated by staff on ${updated.toLocaleString()}.`
      : 'As first published by this place.';
  byId('key-id').textContent = info.keyId;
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
      result.replaceChildren(el('p', { class: 'muted' }, 'Asking this place…'));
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
  const candidates = App.page.candidatesExplained(outcome.answer);
  const canLeave = outcome.answer.result.status !== 'refused';
  const leave = el('button', { type: 'button' }, 'Leave a request');
  leave.addEventListener('click', () => {
    void leaveRequestFromPage(query, result);
  });
  result.replaceChildren(
    ...compact(
      el('p', { class: 'result-text' }, outcome.explanation),
      candidates.length === 0
        ? null
        : el(
            'ul',
            { class: 'reasons' },
            ...candidates.map((c) =>
              el('li', {}, `${c.band === 'strong' ? 'Close match' : 'Possible match'}: ${c.why}.`),
            ),
          ),
      el(
        'p',
        { class: outcome.verified ? 'verified' : 'field-error' },
        outcome.verified ? 'Signed by this place.' : 'Warning: this answer is not signed by this place.',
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
  const seeker = await askForContact(info.name, query);
  if (seeker === undefined) return;
  const left = await App.page.leaveRequest(query, App.page.refFor(query), seeker);
  if ('ok' in left) {
    result.append(el('p', { class: 'field-error', role: 'alert' }, left.reason));
    return;
  }
  notifyDesk(info.id, left.code);
  const code = el('p', { class: 'code', tabindex: '-1' }, left.code);
  result.replaceChildren(
    el('h3', {}, 'Your request is kept'),
    el(
      'p',
      {},
      'Write down this code. Use it here, or give it to anyone helping you, to check for an answer:',
    ),
    code,
    el(
      'p',
      { class: 'muted' },
      'Staff will look for the person and ask them. They decide whether to answer you.',
    ),
  );
  code.focus();
}

function wireStatus(): void {
  const form = formById('status-form');
  const result = byId('status-result');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const code = field(form, 'code') ?? '';
      const status = await App.page.status(code);
      if (!status.ok) {
        result.replaceChildren(el('p', { class: 'field-error' }, status.reason));
        return;
      }
      result.replaceChildren(
        ...compact(
          el('p', { class: 'result-text' }, status.explanation),
          status.status.reply === undefined ? null : el('blockquote', {}, status.status.reply),
          el(
            'p',
            { class: status.verified ? 'verified' : 'field-error' },
            status.verified ? 'Signed by this place.' : 'Warning: not signed by this place.',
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

renderFacts().catch(() => {
  byId('shelter-name').textContent = 'This shelter could not be reached';
});
wireSearch();
wireStatus();
searchFromFragment();
