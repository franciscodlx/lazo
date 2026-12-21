/**
 * The staff console: register people, see who families are looking for, ask the person and record
 * what they decided, and keep the public needs list current. Signed-in staff only (cookie).
 */
import type { MatchReason } from '@lazo/match';
import { ApiError, call, type ShelterInfo } from './lib/api.ts';
import { byId, el, explainReasons, field, formById } from '@lazo/web-kit';
import { wireIntake } from './lib/intake-ui.ts';
import { showToPerson } from './lib/resident-view.ts';

interface WireAge {
  years?: number;
  min?: number;
  max?: number;
}
interface Person {
  givenNames: string;
  firstSurname?: string;
  secondSurname?: string;
  age?: WireAge;
  sex?: string;
  hometown?: string;
}
interface ResidentDto {
  id: string;
  person: Person;
  findability: 'open' | 'ask_first' | 'hidden';
  presence: 'present' | 'transferred' | 'left';
  registeredAt: string;
}
interface SuggestionDto {
  residentId: string;
  band: string;
  reasons: MatchReason[];
  familyPick: boolean;
  person?: Person;
  findability?: string;
}
interface QueueDto {
  id: string;
  code: string;
  state: 'waiting' | 'asking';
  sought: Person;
  seeker: { contact: string; relationship: string; message: string };
  residentId?: string;
  createdAt: string;
  suggestions: SuggestionDto[];
}

const FINDABILITY = {
  open: 'Findable: searches may be told',
  ask_first: 'Ask me first',
  hidden: 'Hidden: do not relay',
} as const;

const announcer = () => byId('staff-announcer');
function announce(text: string): void {
  announcer().textContent = text;
}

function personText(person: Person): string {
  const name = [person.givenNames, person.firstSurname, person.secondSurname].filter(Boolean).join(' ');
  const age =
    person.age === undefined
      ? ''
      : person.age.years !== undefined
        ? `, ${person.age.years}`
        : `, ${person.age.min ?? '?'}–${person.age.max ?? '?'}`;
  return `${name}${age}${person.hometown ? `, from ${person.hometown}` : ''}`;
}

async function signedIn(): Promise<boolean> {
  try {
    return (await call<{ signedIn: boolean }>('GET', '/api/staff/session')).signedIn;
  } catch {
    return false;
  }
}

function showConsole(on: boolean): void {
  byId('signin').hidden = on;
  byId('console').hidden = !on;
}

function wireSignIn(): void {
  const form = formById('signin-form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      try {
        await call('POST', '/api/staff/session', { passcode: field(form, 'passcode') ?? '' });
        form.reset();
        showConsole(true);
        await startConsole();
        byId('console-heading').focus();
      } catch (error) {
        byId('signin-error').textContent =
          error instanceof ApiError && error.code === 'staff_disabled'
            ? 'The staff console is turned off on this server.'
            : 'That passcode is not right.';
      }
    })();
  });
  byId('signout').addEventListener('click', () => {
    void call('DELETE', '/api/staff/session').finally(() => {
      showConsole(false);
    });
  });
}

function wireRegister(): void {
  const form = formById('register-form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      const age = field(form, 'age');
      const body = {
        givenNames: field(form, 'givenNames') ?? '',
        firstSurname: field(form, 'firstSurname'),
        secondSurname: field(form, 'secondSurname'),
        age: age === undefined ? undefined : { years: Number(age) },
        sex: field(form, 'sex'),
        hometown: field(form, 'hometown'),
        findability: field(form, 'findability') ?? 'ask_first',
      };
      try {
        const made = await call<{ resident: ResidentDto; lookingForThem: unknown[] }>(
          'POST',
          '/api/staff/residents',
          body,
        );
        form.reset();
        const waiting = made.lookingForThem.length;
        announce(
          `Registered ${personText(made.resident.person)}.` +
            (waiting > 0 ? ` Someone is already looking for a person like them: see Requests waiting.` : ''),
        );
        await refresh();
      } catch {
        announce('Could not register: check the given name and the age.');
      }
    })();
  });
}

async function refresh(): Promise<void> {
  const [residents, queue] = await Promise.all([
    call<ResidentDto[]>('GET', '/api/staff/residents'),
    call<QueueDto[]>('GET', '/api/staff/requests'),
  ]);
  renderQueue(queue);
  renderResidents(residents);
}

function renderQueue(queue: QueueDto[]): void {
  const box = byId('queue');
  byId('queue-count').textContent = String(queue.length);
  const likely = queue.filter(
    (item) => item.state === 'waiting' && item.suggestions.some((s) => s.band === 'strong'),
  ).length;
  const asking = queue.filter((item) => item.state === 'asking').length;
  const banner = byId('alerts');
  banner.hidden = likely + asking === 0;
  banner.textContent =
    likely > 0
      ? `${likely} ${likely === 1 ? 'family is' : 'families are'} looking for someone who is very likely here. Go and ask them.`
      : `${asking} ${asking === 1 ? 'person is' : 'people are'} being asked. Record what they decide.`;
  if (queue.length === 0) {
    box.replaceChildren(el('p', { class: 'muted' }, 'No requests waiting.'));
    return;
  }
  box.replaceChildren(...queue.map(queueCard));
}

function queueCard(item: QueueDto): HTMLElement {
  const card = el(
    'article',
    { class: 'panel request', 'aria-labelledby': `req-${item.id}` },
    el('h3', { id: `req-${item.id}` }, `Looking for ${personText(item.sought)}`),
    el(
      'p',
      {},
      `${item.seeker.relationship || 'Someone'} left a message: “${item.seeker.message || '(no message)'}”`,
    ),
    el('p', { class: 'muted' }, `Code ${item.code} · since ${new Date(item.createdAt).toLocaleString()}`),
  );
  if (item.state === 'asking') {
    card.append(answerForm(item));
  } else if (item.suggestions.length === 0) {
    card.append(el('p', { class: 'muted' }, 'Nobody here matches yet. The request waits for new arrivals.'));
  } else {
    card.append(
      el(
        'ul',
        { class: 'suggestions' },
        ...item.suggestions.map((s) => {
          const ask = el('button', { type: 'button' }, 'Go and ask this person');
          ask.addEventListener('click', () => {
            void post(
              `/api/staff/requests/${item.id}/ask`,
              { residentId: s.residentId },
              'Marked as asking. Record their answer when you have it.',
            );
          });
          return el(
            'li',
            {},
            el('strong', {}, s.person ? personText(s.person) : 'Unknown record'),
            ` — ${s.band === 'strong' ? 'close match' : 'possible match'}: ${explainReasons(s.reasons)}.`,
            s.familyPick ? el('span', { class: 'badge' }, 'the family’s search found this person') : null,
            ' ',
            ask,
          );
        }),
      ),
    );
  }
  const close = el('button', { type: 'button', class: 'secondary' }, 'Close this request');
  close.addEventListener('click', () => {
    void post(`/api/staff/requests/${item.id}/close`, {}, 'Request closed.');
  });
  card.append(el('div', { class: 'actions' }, close));
  return card;
}

function answerForm(item: QueueDto): HTMLElement {
  const reply = el('textarea', { id: `reply-${item.id}`, rows: '2', maxlength: '280' });
  const buttons: [string, () => object][] = [
    ['They want to answer: share the reply', () => ({ kind: 'connect', reply: reply.value })],
    ['Only tell them I am safe', () => ({ kind: 'safe_only' })],
    ['They do not want contact', () => ({ kind: 'decline' })],
    ['It is not them', () => ({ kind: 'not_them' })],
  ];
  const show = el('button', { type: 'button' }, 'Show this to the person');
  show.addEventListener('click', () => {
    showToPerson(item, refresh);
  });
  return el(
    'div',
    { class: 'answer' },
    el('p', {}, 'Hand your device to the person, or read them the message and record what they decide.'),
    show,
    el('p', { class: 'muted' }, `Contact they left: ${item.seeker.contact}.`),
    el(
      'label',
      { for: `reply-${item.id}` },
      'Their reply, in their words (a phone, a message, where to meet)',
    ),
    reply,
    el(
      'div',
      { class: 'actions' },
      ...buttons.map(([label, body]) => {
        const button = el('button', { type: 'button' }, label);
        button.addEventListener('click', () => {
          void post(
            `/api/staff/requests/${item.id}/answer`,
            body(),
            'Answer recorded. The family sees it with their code.',
          );
        });
        return button;
      }),
    ),
  );
}

function renderResidents(residents: ResidentDto[]): void {
  byId('resident-count').textContent = String(residents.length);
  const body = byId('residents');
  body.replaceChildren(
    ...residents.map((r) => {
      const presence = el('select', { 'aria-label': `Presence of ${personText(r.person)}` });
      for (const value of ['present', 'transferred', 'left'] as const) {
        const option = el('option', { value }, value);
        option.selected = r.presence === value;
        presence.append(option);
      }
      presence.addEventListener('change', () => {
        void post(`/api/staff/residents/${r.id}/presence`, { presence: presence.value }, 'Presence updated.');
      });
      return el(
        'tr',
        {},
        el('td', {}, personText(r.person)),
        el('td', {}, FINDABILITY[r.findability]),
        el('td', {}, presence),
      );
    }),
  );
}

async function renderFactsEditor(): Promise<void> {
  const info = await call<ShelterInfo>('GET', '/api/info');
  const form = formById('facts-form');
  const set = (name: string, value: string) => {
    const control = form.elements.namedItem(name);
    if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) control.value = value;
  };
  set('address', info.address);
  set('hours', info.hours);
  set('services', info.services.join('\n'));
  set('needs', info.needs.join('\n'));
  set('doNotBring', info.doNotBring.join('\n'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const lines = (name: string) => (field(form, name) ?? '').split('\n');
    void put('/api/staff/facts', {
      address: field(form, 'address') ?? '',
      hours: field(form, 'hours') ?? '',
      services: lines('services'),
      needs: lines('needs'),
      doNotBring: lines('doNotBring'),
    });
  });
}

async function post(path: string, body: object, done: string): Promise<void> {
  try {
    await call('POST', path, body);
    announce(done);
  } catch (error) {
    announce(
      error instanceof ApiError ? `Could not do that (${error.code}).` : 'Could not reach the server.',
    );
  }
  await refresh();
}

async function put(path: string, body: object): Promise<void> {
  try {
    await call('PUT', path, body);
    announce('Public information updated.');
  } catch {
    announce('Could not save: keep each line short and the address filled in.');
  }
}

wireSignIn();
wireRegister();
let polling: ReturnType<typeof setInterval> | undefined;
void signedIn().then(async (on) => {
  showConsole(on);
  if (on) await startConsole();
});

/** Loads the console and keeps the queue fresh: families leave requests at any time. */
async function startConsole(): Promise<void> {
  wireIntake(announce, refresh);
  await refresh();
  polling ??= setInterval(() => {
    if (!document.hidden && !byId('console').hidden) void refresh();
  }, 30_000);
}
void renderFactsEditor();
