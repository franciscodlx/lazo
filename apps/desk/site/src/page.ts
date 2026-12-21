/**
 * The family desk page. Works with no AI model: describe the person once, choose the places to
 * ask, read signed answers, open a place to leave a request, and follow every request here.
 */
import { byId, compact, el, field, formById, toQuery, type PinnedPlace } from '@lazo/web-kit';
import { App, type RequestView } from './lib/desk.ts';
import type { PlaceResult } from './lib/sweep.ts';

const KIND = { shelter: 'Shelter', hospital: 'Hospital', field_post: 'Field post' } as const;

const UNTRUSTED = {
  wrong_key: 'is not signed by this place',
  bad_signature: 'has a broken signature',
  wrong_place: 'is signed for another place',
  wrong_question: 'answers a different question',
} as const;

function wireSearch(): void {
  const form = formById('search-form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const age = field(form, 'age');
      const sex = field(form, 'sex');
      const query = toQuery({
        givenNames: field(form, 'givenNames') ?? '',
        firstSurname: field(form, 'firstSurname'),
        secondSurname: field(form, 'secondSurname'),
        ageYears: age === undefined ? undefined : Number(age),
        sex: sex === 'female' || sex === 'male' ? sex : undefined,
        hometown: field(form, 'hometown'),
      });
      const box = byId('results');
      if ('ok' in query) {
        box.replaceChildren(el('p', { class: 'field-error' }, query.reason));
        return;
      }
      box.replaceChildren(el('p', { class: 'muted' }, 'Waiting for your choice of places…'));
      const search = await App.desk.search(query);
      if ('ok' in search) box.replaceChildren(el('p', { class: 'muted' }, 'Nothing was sent.'));
    })();
  });
}

function renderResults(): void {
  const search = App.desk.lastSearch;
  if (search === undefined) return;
  const { summary } = search;
  const headline = summary.refused
    ? 'Please give at least one full given name and one full surname, not initials.'
    : summary.possible > 0
      ? `${summary.possible} of ${summary.asked} places may have the person you are looking for. Staff ask the person before anything is shared.`
      : `None of the ${summary.asked} places can confirm anyone with these details. Leaving a request still helps: it reaches people who chose to be asked first, and people who arrive later.`;
  byId('results').replaceChildren(
    el('p', { class: 'result-text', role: 'status' }, headline),
    summary.untrusted > 0
      ? el(
          'p',
          { class: 'notice warning' },
          `${summary.untrusted} answer(s) failed the signature check. Do not trust them, and never pay anyone who contacts you.`,
        )
      : el('p', { class: 'verified' }, `Every answer is signed by the place it came from.`),
    el('ul', { class: 'place-results' }, ...search.results.map((r) => resultCard(r, search.query))),
  );
}

function resultCard(result: PlaceResult, query: Parameters<typeof App.desk.openPlace>[1]): HTMLElement {
  const { place, outcome } = result;
  const leave = (label: string) => {
    const button = el('button', { type: 'button' }, label);
    button.addEventListener('click', () => {
      App.desk.openPlace(place, query);
    });
    return button;
  };
  const header = el('h3', {}, place.name, el('span', { class: 'badge' }, KIND[place.kind]));
  const body: (HTMLElement | null)[] = [];
  switch (outcome.kind) {
    case 'answered':
      if (outcome.result.status === 'possible_match') {
        body.push(
          el(
            'p',
            {},
            outcome.candidates.some((c) => c.band === 'strong')
              ? 'Someone here may be the person.'
              : 'Someone here could be the person; the details do not fully agree.',
          ),
          el(
            'ul',
            { class: 'reasons' },
            ...outcome.candidates.map((c) =>
              el('li', {}, `${c.band === 'strong' ? 'Close match' : 'Possible match'}: ${c.why}.`),
            ),
          ),
          leave(`Leave a request at ${place.name}`),
        );
      } else if (outcome.result.status === 'no_confirmed_match') {
        body.push(
          el('p', { class: 'muted' }, 'Cannot confirm anyone with these details.'),
          leave('Leave a request anyway'),
        );
      } else {
        body.push(el('p', { class: 'muted' }, 'Needs a full given name and surname.'));
      }
      break;
    case 'untrusted':
      body.push(
        el('p', { class: 'field-error' }, `Warning: this answer ${UNTRUSTED[outcome.check]}. Ignore it.`),
      );
      break;
    case 'limited':
      body.push(el('p', { class: 'muted' }, 'This place is busy. Try again in a minute.'));
      break;
    case 'unreachable':
      body.push(
        el('p', { class: 'muted' }, 'This place did not answer. It may be offline; try again later.'),
      );
      break;
  }
  return el(
    'li',
    { class: 'panel place' },
    header,
    el('p', { class: 'muted small' }, place.locality),
    ...compact(...body),
  );
}

async function renderRequests(): Promise<void> {
  const views = await App.desk.views();
  byId('requests-count').textContent = String(views.length);
  const list = byId('requests');
  if (views.length === 0) {
    list.replaceChildren(
      el('li', { class: 'muted' }, 'No requests yet. When you leave one at a place, its code appears here.'),
    );
    return;
  }
  list.replaceChildren(...views.map(requestRow));
}

function requestRow(view: RequestView): HTMLElement {
  const forget = el('button', { type: 'button', class: 'secondary' }, 'Remove from this list');
  forget.addEventListener('click', () => {
    App.desk.forget(view.request.shelterId, view.request.code);
  });
  const status = view.status;
  let state: HTMLElement;
  if (status === undefined) state = el('p', { class: 'muted' }, 'Not checked yet.');
  else if (status.kind !== 'status') {
    state = el(
      'p',
      { class: 'muted' },
      status.kind === 'unknown_code'
        ? 'The place does not know this code.'
        : status.kind === 'untrusted'
          ? 'Warning: the answer was not signed by this place.'
          : 'The place did not answer.',
    );
  } else {
    const words = {
      waiting: 'Open: staff will look for the person and ask them.',
      reply: 'The person chose to answer you:',
      safe: 'The person is safe. They chose not to share where they are.',
      closed: 'Closed: the place could not put you in touch through this request.',
    } as const;
    state = el(
      'div',
      {},
      el(
        'p',
        { class: status.state === 'reply' || status.state === 'safe' ? 'verified' : '' },
        words[status.state],
      ),
      status.reply === undefined ? null : el('blockquote', {}, status.reply),
    );
  }
  return el(
    'li',
    { class: 'panel request' },
    el('h3', {}, view.request.sought),
    el(
      'p',
      {},
      `At ${view.place?.name ?? view.request.shelterId} · code `,
      el('code', {}, view.request.code),
    ),
    state,
    forget,
  );
}

function wireRequests(): void {
  byId('refresh-requests').addEventListener('click', () => {
    void App.desk.refreshStatuses();
  });
  const form = formById('add-code-form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const shelterId = field(form, 'place') ?? '';
    const code = (field(form, 'code') ?? '').toUpperCase();
    void App.desk.remember(shelterId, code, field(form, 'sought') ?? 'Request added by hand').then(() => {
      form.reset();
    });
  });
}

async function renderPlaces(): Promise<void> {
  const { places } = await App.desk.directory();
  byId('place-count').textContent = String(places.length);
  byId('ask-button').textContent = `Ask ${places.length} places`;
  byId('places').replaceChildren(...places.map(placeRow));
  const select = byId('add-place');
  select.replaceChildren(...places.map((place) => el('option', { value: place.id }, place.name)));
}

function placeRow(place: PinnedPlace): HTMLElement {
  return el(
    'tr',
    {},
    el('td', {}, el('a', { href: `${place.origin}/` }, place.name)),
    el('td', {}, KIND[place.kind]),
    el('td', {}, place.locality),
    el('td', {}, el('code', {}, place.keyId)),
  );
}

App.desk.onChange(() => {
  renderResults();
  void renderRequests();
});
App.desk.listenForCodes();
wireSearch();
wireRequests();
void renderPlaces();
void renderRequests();
