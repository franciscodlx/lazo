/** "Open your place" (ADR 0019): everything is made in this browser; nothing is sent. */
import { byId, el, formById, startLang, tr } from '@lazo/web-kit';
import {
  kit,
  passcodeFrom,
  validate,
  type FieldError,
  type PlaceForm,
  type PlaceKind,
} from './lib/new-place.ts';

const LABELS: Record<keyof PlaceForm, [string, string]> = {
  name: ['Name', 'Nombre'],
  kind: ['Kind', 'Tipo'],
  locality: ['Area', 'Zona'],
  operator: ['Who runs it', 'Quién lo opera'],
  origin: ['Https address', 'Dirección https'],
  address: ['Public address', 'Dirección pública'],
  hours: ['Hours', 'Horario'],
  services: ['Services', 'Servicios'],
  needs: ['What you need', 'Lo que necesitan'],
  doNotBring: ['Please do not bring', 'Por favor no traer'],
  desks: ['Family desks', 'Escritorios de familias'],
  theme: ['Colour', 'Color'],
};

const PROBLEMS: Record<FieldError, [string, string]> = {
  required: ['is needed', 'es obligatorio'],
  too_long: ['is too long', 'es demasiado largo'],
  too_many: ['has more than 12 lines', 'tiene más de 12 renglones'],
  item_too_long: ['has a line over 60 characters', 'tiene un renglón de más de 60 caracteres'],
  not_https: ['must be an https:// address', 'debe ser una dirección https://'],
  not_a_color: ['is not a colour', 'no es un color'],
  name_too_short: ['needs at least 3 letters or digits', 'necesita al menos 3 letras o números'],
};

function readForm(form: HTMLFormElement): PlaceForm {
  const value = (name: string) => {
    const control = form.elements.namedItem(name);
    return control instanceof HTMLInputElement ||
      control instanceof HTMLTextAreaElement ||
      control instanceof HTMLSelectElement
      ? control.value
      : '';
  };
  return {
    name: value('name'),
    kind: value('kind') as PlaceKind,
    locality: value('locality'),
    operator: value('operator'),
    origin: value('origin'),
    address: value('address'),
    hours: value('hours'),
    services: value('services'),
    needs: value('needs'),
    doNotBring: value('doNotBring'),
    desks: value('desks'),
    theme: value('theme'),
  };
}

function download(name: string, text: string, label: string): HTMLElement {
  const link = el('a', { class: 'button-like', download: name }, label);
  link.setAttribute('href', URL.createObjectURL(new Blob([text], { type: 'application/json' })));
  return link;
}

function copyButton(text: string): HTMLButtonElement {
  const button = el('button', { type: 'button', class: 'secondary' }, tr('Copy', 'Copiar'));
  button.addEventListener('click', () => {
    void navigator.clipboard.writeText(text).then(() => {
      button.textContent = tr('Copied', 'Copiado');
    });
  });
  return button;
}

const block = (text: string) => el('pre', { class: 'kit-code', tabindex: '0' }, el('code', {}, text));

function render(form: PlaceForm): void {
  const passcode = passcodeFrom(crypto.getRandomValues(new Uint8Array(18)));
  const made = kit(form, passcode);
  const steps = made.commands.join('\n');
  const entry = JSON.stringify(made.directoryEntry, null, 2);
  byId('kit-body').replaceChildren(
    el('h3', {}, tr('1. Your place on the open agentic web', '1. Tu lugar en la web agéntica abierta')),
    el(
      'ul',
      {},
      el('li', {}, tr('Id: ', 'Identificador: '), el('code', {}, made.config.id)),
      el(
        'li',
        {},
        tr('Agent network: ', 'Red de agentes: '),
        el('code', {}, `${made.origin}/${made.config.network}`),
      ),
      el(
        'li',
        {},
        tr('For the NANDA Index: ', 'Para el índice NANDA: '),
        el('code', {}, `${made.origin}/agentfacts`),
      ),
    ),
    el('h3', {}, tr('2. The staff passcode (shown once)', '2. El código del personal (se muestra una vez)')),
    el(
      'p',
      {},
      tr(
        'Keep it like a key: whoever has it can see the list. Save it now; reload the page for a new one.',
        'Guárdalo como una llave: quien lo tenga puede ver la lista. Guárdalo ya; recarga la página para otro.',
      ),
    ),
    block(passcode),
    el(
      'p',
      {},
      download('passcode.env', made.passcodeFile, tr('Download passcode.env', 'Descargar passcode.env')),
    ),
    el('h3', {}, tr('3. The configuration', '3. La configuración')),
    el('p', {}, tr('Save it as ', 'Guárdala como '), el('code', {}, made.configFile), '.'),
    block(made.configJson),
    el(
      'p',
      {},
      download(
        `${made.config.id}.json`,
        made.configJson,
        tr('Download the configuration', 'Descargar la configuración'),
      ),
      ' ',
      copyButton(made.configJson),
    ),
    el('h3', {}, tr('4. Run it', '4. Ponlo a andar')),
    el(
      'p',
      {},
      tr(
        'On any server with Docker. The place makes its own signing key on first start; it never leaves the server.',
        'En cualquier servidor con Docker. El lugar crea su propia llave de firma al arrancar; nunca sale del servidor.',
      ),
    ),
    block(steps),
    el('p', {}, copyButton(steps)),
    el('h3', {}, tr('5. Join a family desk', '5. Súmate a un escritorio de familias')),
    el(
      'p',
      {},
      tr(
        'Send this, and your key id (from /.well-known/lazo-shelter.json once it runs), to the desk’s operator. They add you to the directory and pin your key; families then reach you.',
        'Manda esto, y tu identificador de llave (de /.well-known/lazo-shelter.json cuando ya corra), a quien opera el escritorio. Te agrega al directorio y fija tu llave; entonces las familias te encuentran.',
      ),
    ),
    block(entry),
    el('p', {}, copyButton(entry)),
    el('h3', {}, tr('Before families rely on it', 'Antes de que las familias dependan de él')),
    el(
      'ul',
      {},
      el(
        'li',
        {},
        tr(
          'Served over https, with one proxy in front (TRUST_PROXY=1).',
          'Servido por https, con un solo proxy delante (TRUST_PROXY=1).',
        ),
      ),
      el(
        'li',
        {},
        tr(
          'The official Stage 1 check passes on your address.',
          'La revisión oficial de la Etapa 1 pasa en tu dirección.',
        ),
      ),
      el(
        'li',
        {},
        tr(
          'Staff tried the console: register, ask a person, close a request.',
          'El personal probó la consola: registrar, preguntar a una persona, cerrar una solicitud.',
        ),
      ),
      el(
        'li',
        {},
        tr(
          'Someone outside your team knows how to close the emergency, so the list is deleted.',
          'Alguien fuera de tu equipo sabe cerrar la emergencia, para que la lista se borre.',
        ),
      ),
    ),
  );
  const section = byId('kit');
  section.hidden = false;
  byId('kit-heading').focus();
}

startLang();
const form = formById('place-form');
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const values = readForm(form);
  const errors = validate(values);
  const problems = Object.entries(errors).map(([key, error]) => {
    const [en, es] = LABELS[key as keyof PlaceForm];
    const [pen, pes] = PROBLEMS[error];
    return tr(`${en} ${pen}.`, `${es} ${pes}.`);
  });
  byId('form-errors').textContent = problems.join(' ');
  for (const control of form.querySelectorAll<HTMLElement>('[name]')) {
    const name = control.getAttribute('name') as keyof PlaceForm;
    if (errors[name] === undefined) control.removeAttribute('aria-invalid');
    else control.setAttribute('aria-invalid', 'true');
  }
  if (problems.length > 0) return;
  render(values);
});
