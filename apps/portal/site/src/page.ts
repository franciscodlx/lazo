/**
 * The Ayuda CDMX page. Works with no AI model: the needs board, "check before you go" and the
 * places found through Lazo's directory are all code.
 */
import { byId, el, field, formById, startLang, tr } from '@lazo/web-kit';
import type { NeedRow } from './lib/needs.ts';
import { App, type Board } from './lib/portal.ts';

const kindLabel = (kind: string) =>
  ({
    shelter: tr('Shelter', 'Albergue'),
    hospital: tr('Hospital', 'Hospital'),
    field_post: tr('Field post', 'Puesto de socorro'),
  })[kind] ?? kind;

const label = (row: NeedRow) => tr(row.en, row.es);

function pageOf(board: Board, name: string): string | undefined {
  return board.report.places.find((p) => p.name === name)?.page;
}

function placeLink(board: Board, name: string, words: string): HTMLElement {
  const href = pageOf(board, name);
  return el('li', {}, href === undefined ? name : el('a', { href }, name), ` — “${words}”`);
}

function notes(board: Board): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (board.report.unreachable.length > 0)
    out.push(
      el(
        'p',
        { class: 'notice warning', role: 'status' },
        tr('Could not reach right now: ', 'No se pudo consultar ahora: '),
        board.report.unreachable.map((p) => p.name).join(', '),
        tr('. Their needs are not on this board.', '. Sus necesidades no aparecen aquí.'),
      ),
    );
  if (board.stale.length > 0)
    out.push(
      el(
        'p',
        { class: 'notice' },
        tr(
          'Updated more than a day ago, may be out of date: ',
          'Actualizado hace más de un día, puede no estar al día: ',
        ),
        board.stale.join(', '),
        '.',
      ),
    );
  return out;
}

function renderBoard(board: Board): void {
  const body = byId('needs');
  body.replaceChildren(
    ...board.rows.map((row) =>
      el(
        'tr',
        {},
        el('th', { scope: 'row' }, label(row)),
        el('td', {}, String(row.places.length)),
        el(
          'td',
          {},
          el('ul', { class: 'plain' }, ...row.places.map((p) => placeLink(board, p.name, p.asked))),
        ),
      ),
    ),
  );
  if (board.rows.length === 0)
    body.replaceChildren(
      el(
        'tr',
        {},
        el(
          'td',
          { colspan: '3' },
          tr('No place has listed needs yet.', 'Ningún lugar ha publicado necesidades aún.'),
        ),
      ),
    );
  byId('board-notes').replaceChildren(...notes(board));
  byId('read-at').textContent = board.readAt.toLocaleTimeString(tr('en', 'es-MX'), {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderPlaces(board: Board): void {
  byId('place-count').textContent = String(board.discovery.places.length);
  byId('places').replaceChildren(
    ...board.discovery.places.map((p) =>
      el(
        'tr',
        {},
        el('td', {}, el('a', { href: `${p.origin}/` }, p.name)),
        el('td', {}, kindLabel(p.kind)),
        el('td', {}, p.locality),
        el('td', {}, el('code', {}, `${p.origin}/${p.network}`)),
      ),
    ),
  );
  const source = byId('source');
  const desk = board.settings.desk.origin;
  source.replaceChildren(
    board.discovery.source === 'desk'
      ? el(
          'span',
          {},
          tr('Found through the Lazo directory at ', 'Encontrados en el directorio de Lazo en '),
          el('a', { href: `${desk}/directory.json` }, `${new URL(desk).host}/directory.json`),
          '.',
        )
      : tr(
          'The Lazo directory could not be reached: showing the places this portal approved.',
          'No se pudo leer el directorio de Lazo: se muestran los lugares que aprobó este portal.',
        ),
  );
  const pending = board.discovery.notApproved;
  byId('not-approved').replaceChildren(
    ...(pending.length === 0
      ? []
      : [
          el(
            'p',
            { class: 'muted' },
            tr(
              'Listed by Lazo, not yet reviewed by this portal (never contacted): ',
              'Listados por Lazo y aún no revisados por este portal (no se les consulta): ',
            ),
            pending.map((p) => p.name).join(', '),
            '.',
          ),
        ]),
  );
  byId('desk-link').setAttribute('href', `${desk}/`);
}

function wireCheck(): void {
  const form = formById('check-form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const item = field(form, 'item');
    const box = byId('check-result');
    if (item === undefined || item.length < 2) {
      box.replaceChildren(
        el('p', { class: 'field-error' }, tr('Say what you want to bring.', 'Escribe qué quieres llevar.')),
      );
      return;
    }
    void (async () => {
      box.replaceChildren(el('p', { class: 'muted' }, tr('Checking…', 'Revisando…')));
      const { board, advice } = await App.portal.advise(item);
      const parts: HTMLElement[] = [];
      parts.push(
        el(
          'h3',
          {},
          advice.wanted.length > 0
            ? tr(`“${item}” is needed at:`, `«${item}» se necesita en:`)
            : tr(`Nobody listed “${item}” today.`, `Nadie pidió «${item}» hoy.`),
        ),
      );
      if (advice.wanted.length > 0)
        parts.push(el('ul', {}, ...advice.wanted.map((p) => placeLink(board, p.name, p.asked))));
      if (advice.refused.length > 0) {
        parts.push(
          el('p', { class: 'notice warning' }, tr('Please do not bring it to:', 'Por favor no lo lleves a:')),
          el('ul', {}, ...advice.refused.map((p) => placeLink(board, p.name, p.asked))),
        );
      }
      if (advice.wanted.length === 0)
        parts.push(
          el(
            'p',
            { class: 'muted' },
            tr(
              'See the board below for what is needed, or ask a place directly.',
              'Mira abajo lo que sí se necesita, o pregunta directamente a un lugar.',
            ),
          ),
        );
      box.replaceChildren(...parts, ...notes(board));
    })();
  });
}

async function render(fresh = false): Promise<void> {
  try {
    const board = await App.portal.load(fresh);
    renderBoard(board);
    renderPlaces(board);
  } catch {
    byId('board-notes').replaceChildren(
      el(
        'p',
        { class: 'notice warning' },
        tr(
          'The board could not load. Try again in a moment.',
          'El tablero no pudo cargar. Intenta de nuevo en un momento.',
        ),
      ),
    );
  }
}

startLang();
document.addEventListener('lazo:lang', () => {
  void render();
});
byId('refresh').addEventListener('click', () => {
  void render(true);
});
wireCheck();
void render();
