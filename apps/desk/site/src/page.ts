/**
 * The family desk page. Works with no AI model: describe the person once, choose the places to
 * ask, read signed answers, open a place to leave a request, and follow every request here.
 */
import { byId, compact, el, field, formById, startLang, toQuery, tr, type PinnedPlace } from '@lazo/web-kit';
import { App, type RequestView } from './lib/desk.ts';
import type { PlaceResult } from './lib/sweep.ts';

const kindLabel = (kind: PinnedPlace['kind']) =>
  ({
    shelter: tr('Shelter', 'Albergue'),
    hospital: tr('Hospital', 'Hospital'),
    field_post: tr('Field post', 'Puesto de socorro'),
  })[kind];

const untrusted = (check: 'wrong_key' | 'bad_signature' | 'revoked' | 'wrong_place' | 'wrong_question') =>
  ({
    revoked: tr(
      'is signed with a key the directory revoked',
      'está firmada con una llave que el directorio revocó',
    ),
    wrong_key: tr('is not signed by this place', 'no está firmada por este lugar'),
    bad_signature: tr('has a broken signature', 'tiene una firma rota'),
    wrong_place: tr('is signed for another place', 'está firmada para otro lugar'),
    wrong_question: tr('answers a different question', 'responde a otra pregunta'),
  })[check];

/** Demo examples (fictional people in the demo places): each button fills in the search form. */
const EXAMPLES: Record<string, Record<string, string>> = {
  jose: { givenNames: 'José', firstSurname: 'Salas', secondSurname: 'Nava', age: '58', sex: 'male' },
  ximena: { givenNames: 'Ximena', firstSurname: 'Báez', secondSurname: 'Quiroz', age: '34', sex: 'female' },
  lupe: {
    givenNames: 'María Guadalupe',
    firstSurname: 'Hernández',
    secondSurname: 'López',
    age: '67',
    sex: 'female',
  },
};

function wireExamples(): void {
  const form = formById('search-form');
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-example]')) {
    button.addEventListener('click', () => {
      const example = EXAMPLES[button.dataset['example'] ?? ''];
      if (example === undefined) return;
      for (const name of ['givenNames', 'firstSurname', 'secondSurname', 'age', 'sex', 'hometown']) {
        const input = form.elements.namedItem(name);
        if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement)
          input.value = example[name] ?? '';
      }
      byId('ask-button').focus();
    });
  }
}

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
      box.replaceChildren(
        el(
          'p',
          { class: 'muted' },
          tr('Waiting for your choice of places…', 'Esperando a que elijas los lugares…'),
        ),
      );
      const search = await App.desk.search(query);
      if ('ok' in search)
        box.replaceChildren(el('p', { class: 'muted' }, tr('Nothing was sent.', 'No se envió nada.')));
    })();
  });
}

function renderResults(): void {
  const search = App.desk.lastSearch;
  if (search === undefined) return;
  const { summary } = search;
  const headline = summary.refused
    ? tr(
        'Please give at least one full given name and one full surname, not initials.',
        'Escribe al menos un nombre y un apellido completos, no iniciales.',
      )
    : summary.possible > 0
      ? tr(
          `${summary.possible} of ${summary.asked} places may have the person you are looking for. Staff ask the person before anything is shared.`,
          `${summary.possible} de ${summary.asked} lugares podrían tener a la persona que buscas. El personal le pregunta antes de compartir nada.`,
        )
      : tr(
          `None of the ${summary.asked} places can confirm anyone with these details. Leaving a request still helps: it reaches people who chose to be asked first, and people who arrive later.`,
          `Ninguno de los ${summary.asked} lugares puede confirmar a alguien con estos datos. Dejar una solicitud sí sirve: llega a quienes pidieron que les pregunten primero y a quienes lleguen después.`,
        );
  byId('results').replaceChildren(
    el('p', { class: 'result-text', role: 'status' }, headline),
    summary.untrusted > 0
      ? el(
          'p',
          { class: 'notice warning' },
          tr(
            `${summary.untrusted} answer(s) failed the signature check. Do not trust them, and never pay anyone who contacts you.`,
            `${summary.untrusted} respuesta(s) no pasaron la revisión de firma. No confíes en ellas y nunca le pagues a quien te contacte.`,
          ),
        )
      : el(
          'p',
          { class: 'verified' },
          tr(
            `Every answer is signed by the place it came from.`,
            `Cada respuesta está firmada por el lugar del que viene.`,
          ),
        ),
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
  const header = el('h3', {}, place.name, el('span', { class: 'badge' }, kindLabel(place.kind)));
  const body: (HTMLElement | null)[] = [];
  switch (outcome.kind) {
    case 'answered':
      if (outcome.result.status === 'possible_match') {
        body.push(
          el(
            'p',
            {},
            outcome.candidates.some((c) => c.band === 'strong')
              ? tr('Someone here may be the person.', 'Alguien aquí podría ser la persona.')
              : tr(
                  'Someone here could be the person; the details do not fully agree.',
                  'Alguien aquí podría ser la persona; los datos no coinciden del todo.',
                ),
          ),
          el(
            'ul',
            { class: 'reasons' },
            ...outcome.candidates.map((c) =>
              el(
                'li',
                {},
                `${c.band === 'strong' ? tr('Close match', 'Coincidencia cercana') : tr('Possible match', 'Posible coincidencia')}: ${c.why}.`,
              ),
            ),
          ),
          leave(tr(`Leave a request at ${place.name}`, `Dejar una solicitud en ${place.name}`)),
        );
      } else if (outcome.result.status === 'no_confirmed_match') {
        body.push(
          el(
            'p',
            { class: 'muted' },
            tr('Cannot confirm anyone with these details.', 'No puede confirmar a nadie con estos datos.'),
          ),
          leave(tr('Leave a request anyway', 'Dejar una solicitud de todos modos')),
        );
      } else {
        body.push(
          el(
            'p',
            { class: 'muted' },
            tr('Needs a full given name and surname.', 'Necesita nombre y apellido completos.'),
          ),
        );
      }
      break;
    case 'untrusted':
      body.push(
        el(
          'p',
          { class: 'field-error' },
          tr(
            `Warning: this answer ${untrusted(outcome.check)}. Ignore it.`,
            `Cuidado: esta respuesta ${untrusted(outcome.check)}. Ignórala.`,
          ),
        ),
      );
      break;
    case 'limited':
      body.push(
        el(
          'p',
          { class: 'muted' },
          tr(
            'This place is busy. Try again in a minute.',
            'Este lugar está ocupado. Inténtalo en un minuto.',
          ),
        ),
      );
      break;
    case 'unreachable':
      body.push(
        el(
          'p',
          { class: 'muted' },
          tr(
            'This place did not answer. It may be offline; try again later.',
            'Este lugar no respondió. Puede estar sin conexión; inténtalo más tarde.',
          ),
        ),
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
      el(
        'li',
        { class: 'muted' },
        tr(
          'No requests yet. When you leave one at a place, its code appears here.',
          'Aún no hay solicitudes. Cuando dejes una en un lugar, su código aparece aquí.',
        ),
      ),
    );
    return;
  }
  list.replaceChildren(...views.map(requestRow));
}

function requestRow(view: RequestView): HTMLElement {
  const forget = el(
    'button',
    { type: 'button', class: 'secondary' },
    tr('Remove from this list', 'Quitar de esta lista'),
  );
  forget.addEventListener('click', () => {
    App.desk.forget(view.request.shelterId, view.request.code);
  });
  const status = view.status;
  let state: HTMLElement;
  if (status === undefined) state = el('p', { class: 'muted' }, tr('Not checked yet.', 'Aún no revisada.'));
  else if (status.kind !== 'status') {
    state = el(
      'p',
      { class: 'muted' },
      status.kind === 'unknown_code'
        ? tr('The place does not know this code.', 'El lugar no conoce este código.')
        : status.kind === 'untrusted'
          ? tr(
              'Warning: the answer was not signed by this place.',
              'Cuidado: la respuesta no está firmada por este lugar.',
            )
          : tr('The place did not answer.', 'El lugar no respondió.'),
    );
  } else {
    const words = {
      waiting: tr(
        'Open: staff will look for the person and ask them.',
        'Abierta: el personal buscará a la persona y le preguntará.',
      ),
      reply: tr('The person chose to answer you:', 'La persona decidió responderte:'),
      safe: tr(
        'The person is safe. They chose not to share where they are.',
        'La persona está a salvo. Decidió no decir dónde está.',
      ),
      closed: tr(
        'Closed: the place could not put you in touch through this request.',
        'Cerrada: el lugar no pudo ponerte en contacto por esta solicitud.',
      ),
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
      tr(
        `At ${view.place?.name ?? view.request.shelterId} · code `,
        `En ${view.place?.name ?? view.request.shelterId} · código `,
      ),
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
    void App.desk
      .remember(
        shelterId,
        code,
        field(form, 'sought') ?? tr('Request added by hand', 'Solicitud agregada a mano'),
      )
      .then(() => {
        form.reset();
      });
  });
}

async function renderPlaces(): Promise<void> {
  const { places } = await App.desk.directory();
  byId('place-count').textContent = String(places.length);
  byId('ask-button').textContent = tr(`Ask ${places.length} places`, `Preguntar a ${places.length} lugares`);
  byId('places').replaceChildren(...places.map(placeRow));
  const select = byId('add-place');
  select.replaceChildren(...places.map((place) => el('option', { value: place.id }, place.name)));
}

function placeRow(place: PinnedPlace): HTMLElement {
  return el(
    'tr',
    {},
    el('td', {}, el('a', { href: `${place.origin}/` }, place.name)),
    el('td', {}, kindLabel(place.kind)),
    el('td', {}, place.locality),
    el('td', {}, el('code', {}, place.keyId)),
  );
}

App.desk.onChange(() => {
  renderResults();
  void renderRequests();
});
App.desk.listenForCodes();
startLang();
document.addEventListener('lazo:lang', () => {
  renderResults();
  void renderRequests();
  void renderPlaces();
});
wireSearch();
wireExamples();
wireRequests();
void renderPlaces();
void renderRequests();
