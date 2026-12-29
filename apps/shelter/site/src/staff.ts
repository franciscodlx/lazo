/**
 * The staff console: register people, see who families are looking for, ask the person and record
 * what they decided, and keep the public needs list current. Signed-in staff only (cookie).
 */
import type { MatchReason } from '@lazo/match';
import { ApiError, call, type ShelterInfo } from './lib/api.ts';
import { byId, el, explainReasons, field, formById, startLang, tr } from '@lazo/web-kit';
import { wireIntake } from './lib/intake-ui.ts';
import { flushOutbox, Outbox, registerOrQueue } from './lib/outbox.ts';
import { showToPerson } from './lib/resident-view.ts';
import type { AuditAction } from '../../src/domain/audit.ts';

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

const findabilityLabel = (value: 'open' | 'ask_first' | 'hidden') =>
  ({
    open: tr('Findable: searches may be told', 'Se le puede encontrar'),
    ask_first: tr('Ask me first', 'Pregúntenme primero'),
    hidden: tr('Hidden: do not relay', 'Oculto: no pasar mensajes'),
  })[value];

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

const SIGNED_IN = 'lazo:staff-signed-in';

/**
 * Online, the server says. Offline, this device remembers that someone signed in here: the console
 * opens so registrations can be queued, and the server still checks the session when they are sent.
 */
/** The published judges' access (ADR 0022): the server refuses the rest, the console hides it. */
let demo = false;

function applyDemo(): void {
  byId('demo-banner').hidden = !demo;
  byId('intake-panel').hidden = demo;
  byId('facts-panel').hidden = demo;
  byId('close-start').hidden = demo;
}

async function signedIn(): Promise<boolean> {
  try {
    const session = await call<{ signedIn: boolean; demo?: boolean }>('GET', '/api/staff/session');
    remember(session.signedIn);
    demo = session.demo === true;
    applyDemo();
    return session.signedIn;
  } catch (error) {
    return !(error instanceof ApiError) && localStorage.getItem(SIGNED_IN) === '1';
  }
}

function remember(on: boolean): void {
  if (on) localStorage.setItem(SIGNED_IN, '1');
  else localStorage.removeItem(SIGNED_IN);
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
        await signedIn();
        form.reset();
        showConsole(true);
        await startConsole();
        byId('console-heading').focus();
      } catch (error) {
        byId('signin-error').textContent =
          error instanceof ApiError && error.code === 'staff_disabled'
            ? tr(
                'The staff console is turned off on this server.',
                'La consola del personal está apagada en este servidor.',
              )
            : tr('That passcode is not right.', 'Ese código no es correcto.');
      }
    })();
  });
  byId('signout').addEventListener('click', () => {
    remember(false);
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
        findability:
          form.querySelector<HTMLInputElement>('input[name="findability"]:checked')?.value ?? 'ask_first',
      };
      try {
        const made = await registerOrQueue(body);
        form.reset();
        if (made.queued) {
          announce(
            tr(
              `No connection: ${body.givenNames} is saved on this device and will be sent when the connection returns.`,
              `Sin conexión: ${body.givenNames} quedó guardado en este dispositivo y se enviará al volver la conexión.`,
            ),
          );
          await showOffline();
          return;
        }
        announce(
          tr(`Registered ${body.givenNames}.`, `Se registró a ${body.givenNames}.`) +
            (made.lookingForThem > 0
              ? tr(
                  ' Someone is already looking for a person like them: see Requests waiting.',
                  ' Alguien ya busca a una persona así: mira Solicitudes en espera.',
                )
              : ''),
        );
        await refresh();
      } catch {
        announce(
          tr(
            'Could not register: check the given name and the age.',
            'No se pudo registrar: revisa el nombre y la edad.',
          ),
        );
      }
    })();
  });
}

/** The offline banner: what waits on this device. Sends it as soon as the connection is back. */
async function showOffline(): Promise<void> {
  const banner = byId('offline-banner');
  const waiting = (await Outbox.pending()).length;
  banner.hidden = navigator.onLine && waiting === 0;
  banner.textContent = navigator.onLine
    ? tr(
        `${waiting} registration(s) from this device are being sent…`,
        `Enviando ${waiting} registro(s) de este dispositivo…`,
      )
    : tr(
        `No connection. You can keep registering people: ${waiting} saved on this device will be sent when the connection returns.`,
        `Sin conexión. Puedes seguir registrando personas: ${waiting} guardado(s) en este dispositivo se enviarán al volver la conexión.`,
      );
}

async function sendWaiting(): Promise<void> {
  if (!navigator.onLine || (await Outbox.pending()).length === 0) {
    await showOffline();
    return;
  }
  const { sent, waiting } = await flushOutbox();
  if (sent > 0) {
    announce(
      tr(
        `Connection back: ${sent} registration(s) from this device were sent.`,
        `Volvió la conexión: se enviaron ${sent} registro(s) de este dispositivo.`,
      ),
    );
  }
  await showOffline();
  if (waiting === 0) await refresh();
}

async function refresh(): Promise<void> {
  let residents: ResidentDto[];
  let queue: QueueDto[];
  try {
    [residents, queue] = await Promise.all([
      call<ResidentDto[]>('GET', '/api/staff/residents'),
      call<QueueDto[]>('GET', '/api/staff/requests'),
    ]);
  } catch {
    await showOffline();
    return;
  }
  renderQueue(queue);
  renderResidents(residents);
  await renderRecords();
}

// --- Change log and closing (ADR 0014) --------------------------------------------------------
interface AuditReportDto {
  readonly length: number;
  readonly intact: boolean;
  readonly brokenAt?: number;
  readonly recent: readonly { seq: number; at: string; action: string; subject?: string; actor?: string }[];
}

// Every audit action needs its words here: the type makes a missing one a compile error.
const ACTIONS: Record<AuditAction, [string, string]> = {
  'staff.signed_in': ['Staff signed in', 'Entró alguien del personal'],
  'staff.sign_in_failed': ['Wrong passcode', 'Código de acceso equivocado'],
  'staff.signed_out': ['Staff signed out', 'Salió alguien del personal'],
  'resident.registered': ['Person registered', 'Persona registrada'],
  'resident.corrected': ['Person corrected', 'Persona corregida'],
  'resident.presence_changed': ['Presence changed', 'Cambió su presencia'],
  'request.asked': ['Person asked about a request', 'Se le preguntó a la persona'],
  'request.answered': ['Person’s answer recorded', 'Se anotó la respuesta de la persona'],
  'request.closed': ['Request closed', 'Solicitud cerrada'],
  'facts.updated': ['Public information updated', 'Información pública actualizada'],
  'intake.read': ['A list was read', 'Se leyó una lista'],
  'emergency.closed': ['Emergency closed', 'Emergencia cerrada'],
  'data.purged': ['Old records deleted', 'Se borraron registros viejos'],
  'key.rotated': ['Signing key replaced', 'Se cambió la llave de firma'],
  'sms.answered': ['A text message was answered', 'Se respondió un SMS'],
  'sms.sent': ['A family was texted that there is news', 'Se avisó por SMS a una familia que hay novedades'],
  'sms.failed': ['A text message could not be sent', 'No se pudo enviar un SMS'],
};

async function renderRecords(): Promise<void> {
  let report: AuditReportDto;
  let info: ShelterInfo;
  try {
    [report, info] = await Promise.all([
      call<AuditReportDto>('GET', '/api/staff/audit'),
      call<ShelterInfo>('GET', '/api/info'),
    ]);
  } catch {
    return;
  }
  const state = byId('audit-state');
  state.className = report.intact ? '' : 'notice warning';
  state.textContent = report.intact
    ? tr(
        `${report.length} ${report.length === 1 ? 'change' : 'changes'} recorded; the chain is intact.`,
        `${report.length} ${report.length === 1 ? 'cambio anotado' : 'cambios anotados'}; la cadena está intacta.`,
      )
    : tr(
        `The change log was altered at entry ${report.brokenAt ?? '?'}. Tell the coordinator.`,
        `El registro de cambios fue alterado en la anotación ${report.brokenAt ?? '?'}. Avisa a la coordinación.`,
      );
  byId('audit-recent').replaceChildren(
    ...report.recent.map((r) => {
      const [en, es] = (ACTIONS as Partial<Record<string, [string, string]>>)[r.action] ?? [
        r.action,
        r.action,
      ];
      const when = new Date(r.at).toLocaleString(tr('en', 'es-MX'));
      return el(
        'li',
        { value: String(r.seq) },
        `${when} · ${tr(en, es)}`,
        r.actor ? ` · ` : '',
        r.actor ? el('code', {}, r.actor) : '',
      );
    }),
  );
  const closed = info.closing !== undefined;
  byId('close-start').hidden = closed || demo;
  byId('closing-state').textContent = closed
    ? tr(
        `Closed. No new requests; the list is deleted on ${new Date(info.closing?.deleteAfter ?? '').toLocaleDateString()}.`,
        `Cerrado. Sin solicitudes nuevas; la lista se borra el ${new Date(info.closing?.deleteAfter ?? '').toLocaleDateString('es-MX')}.`,
      )
    : tr('Open: taking requests.', 'Abierto: recibe solicitudes.');
}

function wireClosing(): void {
  const confirmBox = byId('close-confirm');
  byId('close-start').addEventListener('click', () => {
    confirmBox.hidden = false;
    byId('close-no').focus();
  });
  byId('close-no').addEventListener('click', () => {
    confirmBox.hidden = true;
    byId('close-start').focus();
  });
  byId('close-yes').addEventListener('click', () => {
    confirmBox.hidden = true;
    void post(
      '/api/staff/emergency/close',
      { confirm: true },
      tr('This emergency is closed.', 'Esta emergencia quedó cerrada.'),
    );
  });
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
      ? tr(
          `${likely} ${likely === 1 ? 'family is' : 'families are'} looking for someone who is very likely here. Go and ask them.`,
          `${likely} ${likely === 1 ? 'familia busca' : 'familias buscan'} a alguien que muy probablemente está aquí. Ve a preguntarle.`,
        )
      : tr(
          `${asking} ${asking === 1 ? 'person is' : 'people are'} being asked. Record what they decide.`,
          `Se le está preguntando a ${asking} ${asking === 1 ? 'persona' : 'personas'}. Anota lo que decidan.`,
        );
  if (queue.length === 0) {
    box.replaceChildren(
      el('p', { class: 'muted' }, tr('No requests waiting.', 'No hay solicitudes en espera.')),
    );
    return;
  }
  box.replaceChildren(...queue.map(queueCard));
}

function queueCard(item: QueueDto): HTMLElement {
  const card = el(
    'article',
    { class: 'panel request', 'aria-labelledby': `req-${item.id}` },
    el(
      'h3',
      { id: `req-${item.id}` },
      tr(`Looking for ${personText(item.sought)}`, `Buscan a ${personText(item.sought)}`),
    ),
    el(
      'p',
      {},
      tr(
        `${item.seeker.relationship || 'Someone'} left a message: “${item.seeker.message || '(no message)'}”`,
        `${item.seeker.relationship || 'Alguien'} dejó un mensaje: «${item.seeker.message || '(sin mensaje)'}»`,
      ),
    ),
    el(
      'p',
      { class: 'muted' },
      tr(
        `Code ${item.code} · since ${new Date(item.createdAt).toLocaleString()}`,
        `Código ${item.code} · desde ${new Date(item.createdAt).toLocaleString('es-MX')}`,
      ),
    ),
  );
  if (item.state === 'asking') {
    card.append(answerForm(item));
  } else if (item.suggestions.length === 0) {
    card.append(
      el(
        'p',
        { class: 'muted' },
        tr(
          'Nobody here matches yet. The request waits for new arrivals.',
          'Nadie aquí coincide todavía. La solicitud espera a quienes lleguen.',
        ),
      ),
    );
  } else {
    card.append(
      el(
        'ul',
        { class: 'suggestions' },
        ...item.suggestions.map((s) => {
          const ask = el(
            'button',
            { type: 'button' },
            tr('Go and ask this person', 'Ir a preguntarle a esta persona'),
          );
          ask.addEventListener('click', () => {
            void post(
              `/api/staff/requests/${item.id}/ask`,
              { residentId: s.residentId },
              tr(
                'Marked as asking. Record their answer when you have it.',
                'Marcado como «preguntando». Anota su respuesta cuando la tengas.',
              ),
            );
          });
          return el(
            'li',
            {},
            el('strong', {}, s.person ? personText(s.person) : tr('Unknown record', 'Registro desconocido')),
            ` — ${s.band === 'strong' ? tr('close match', 'coincidencia cercana') : tr('possible match', 'posible coincidencia')}: ${explainReasons(s.reasons)}.`,
            s.familyPick
              ? el(
                  'span',
                  { class: 'badge' },
                  tr('the family’s search found this person', 'la búsqueda de la familia la encontró'),
                )
              : null,
            ' ',
            ask,
          );
        }),
      ),
    );
  }
  const close = el(
    'button',
    { type: 'button', class: 'secondary' },
    tr('Close this request', 'Cerrar esta solicitud'),
  );
  close.addEventListener('click', () => {
    void post(`/api/staff/requests/${item.id}/close`, {}, tr('Request closed.', 'Solicitud cerrada.'));
  });
  card.append(el('div', { class: 'actions' }, close));
  return card;
}

function answerForm(item: QueueDto): HTMLElement {
  const reply = el('textarea', { id: `reply-${item.id}`, rows: '2', maxlength: '280' });
  const buttons: [string, () => object][] = [
    [
      tr('They want to answer: share the reply', 'Quiere responder: compartir la respuesta'),
      () => ({ kind: 'connect', reply: reply.value }),
    ],
    [tr('Only tell them I am safe', 'Solo decir que está a salvo'), () => ({ kind: 'safe_only' })],
    [tr('They do not want contact', 'No quiere contacto'), () => ({ kind: 'decline' })],
    [tr('It is not them', 'No es la persona'), () => ({ kind: 'not_them' })],
  ];
  const show = el('button', { type: 'button' }, tr('Show this to the person', 'Mostrárselo a la persona'));
  show.addEventListener('click', () => {
    showToPerson(item, refresh);
  });
  return el(
    'div',
    { class: 'answer' },
    el(
      'p',
      {},
      tr(
        'Hand your device to the person, or read them the message and record what they decide.',
        'Dale tu dispositivo a la persona, o léele el mensaje y anota lo que decida.',
      ),
    ),
    show,
    el(
      'p',
      { class: 'muted' },
      tr(`Contact they left: ${item.seeker.contact}.`, `Contacto que dejaron: ${item.seeker.contact}.`),
    ),
    el(
      'label',
      { for: `reply-${item.id}` },
      tr(
        'Their reply, in their words (a phone, a message, where to meet)',
        'Su respuesta, en sus palabras (un teléfono, un mensaje, dónde verse)',
      ),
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
            tr(
              'Answer recorded. The family sees it with their code.',
              'Respuesta guardada. La familia la ve con su código.',
            ),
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
      const presence = el('select', {
        'aria-label': tr(`Presence of ${personText(r.person)}`, `Presencia de ${personText(r.person)}`),
      });
      presence.disabled = demo;
      for (const value of ['present', 'transferred', 'left'] as const) {
        const option = el('option', { value }, value);
        option.selected = r.presence === value;
        presence.append(option);
      }
      presence.addEventListener('change', () => {
        void post(
          `/api/staff/residents/${r.id}/presence`,
          { presence: presence.value },
          tr('Presence updated.', 'Presencia actualizada.'),
        );
      });
      return el(
        'tr',
        {},
        el('td', {}, personText(r.person)),
        el('td', {}, findabilityLabel(r.findability)),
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
      error instanceof ApiError && error.code === 'not_in_demo'
        ? tr('That is turned off in the demo access.', 'Eso está apagado en el acceso de demostración.')
        : error instanceof ApiError
          ? tr(`Could not do that (${error.code}).`, `No se pudo hacer (${error.code}).`)
          : tr('Could not reach the server.', 'No se pudo contactar al servidor.'),
    );
  }
  await refresh();
}

async function put(path: string, body: object): Promise<void> {
  try {
    await call('PUT', path, body);
    announce(tr('Public information updated.', 'Información pública actualizada.'));
  } catch {
    announce(
      tr(
        'Could not save: keep each line short and the address filled in.',
        'No se pudo guardar: renglones cortos y la dirección llena.',
      ),
    );
  }
}

/**
 * The console keeps working without a connection (ADR 0012). Under Trusted Types the worker's URL
 * must come from the runtime's one allowed policy, imported by the same URL the runtime uses.
 */
async function registerWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const policyUrl = new URL('runtime/trusted-types.js', document.baseURI).href;
  const { trustedScriptUrl } = (await import(/* @vite-ignore */ policyUrl)) as {
    trustedScriptUrl: (url: string) => unknown;
  };
  await navigator.serviceWorker.register(trustedScriptUrl('sw.js') as string);
}
registerWorker().catch(() => undefined);

startLang();
document.addEventListener('lazo:lang', () => {
  if (!byId('console').hidden) void refresh();
});
wireSignIn();
wireRegister();
wireClosing();
let polling: ReturnType<typeof setInterval> | undefined;
void signedIn().then(async (on) => {
  showConsole(on);
  if (on) await startConsole();
});

/** Loads the console and keeps the queue fresh: families leave requests at any time. */
async function startConsole(): Promise<void> {
  wireIntake(announce, refresh);
  window.addEventListener('online', () => void sendWaiting());
  window.addEventListener('offline', () => void showOffline());
  await sendWaiting();
  await refresh();
  polling ??= setInterval(() => {
    if (!document.hidden && !byId('console').hidden) void refresh();
  }, 30_000);
}
void renderFactsEditor();
