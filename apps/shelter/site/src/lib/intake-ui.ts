/**
 * Staff intake (ADR 0010): a photo of a paper list, a voice note or typed text becomes draft rows.
 * Staff check every row against the line it came from, choose each person's findability with them,
 * and register only the rows they keep. Nothing is registered by the reader.
 */
import { ApiError, call } from './api.ts';
import { byId, el, tr } from '@lazo/web-kit';
import { photoToJpeg, startRecording, type Recording } from './media.ts';
import { registerOrQueue } from './outbox.ts';
import { INTAKE_LIMITS, rowsFromText } from '../../../src/domain/intake.ts';

interface WirePerson {
  givenNames?: string;
  firstSurname?: string;
  secondSurname?: string;
  sex?: string;
  hometown?: string;
}

interface DraftDto {
  row: {
    raw: string;
    givenNames: string;
    firstSurname: string;
    secondSurname: string;
    ageText: string;
    sex: string;
    hometown: string;
    note: string;
  };
  person?: WirePerson;
  problem?: 'no_name';
  alreadyRegistered?: { residentId: string; name: string };
  lookingForThem: number;
}

interface IntakeDto {
  reader: string;
  transcript?: string;
  drafts: DraftDto[];
}

const ERRORS: Record<string, string> = {
  intake_off: tr(
    'Reading photos and voice is off on this server. Type or paste the list instead.',
    'Leer fotos y voz está apagado en este servidor. Escribe o pega la lista.',
  ),
  unsupported_image: tr(
    'That file is not a photo we can read (use JPEG, PNG or WebP).',
    'Ese archivo no es una foto que podamos leer (usa JPEG, PNG o WebP).',
  ),
  unsupported_audio: tr(
    'That recording could not be used. Try again.',
    'No se pudo usar esa grabación. Inténtalo de nuevo.',
  ),
  too_large: tr('That photo is too large.', 'Esa foto es demasiado grande.'),
  too_long: tr(
    'That is too long. Keep voice notes under two minutes and lists under 4,000 characters.',
    'Es demasiado largo. Notas de voz de menos de dos minutos y listas de menos de 4,000 caracteres.',
  ),
  empty: tr('Nothing was heard or written.', 'No se oyó ni se escribió nada.'),
  not_a_list: tr(
    'No people were found in it. Try a clearer photo, or type the names.',
    'No se encontraron personas. Prueba con una foto más clara, o escribe los nombres.',
  ),
  unreadable: tr(
    'The reader could not read it right now. Try again, or type the names.',
    'No se pudo leer en este momento. Inténtalo de nuevo, o escribe los nombres.',
  ),
};

export function wireIntake(announce: (text: string) => void, refresh: () => Promise<void>): void {
  const status = byId('intake-status');
  const show = async (pending: string, request: () => Promise<IntakeDto>) => {
    status.textContent = pending;
    try {
      const result = await request();
      status.textContent = '';
      renderDrafts(result, announce, refresh);
    } catch (error) {
      status.textContent =
        error instanceof ApiError
          ? (ERRORS[error.code] ??
            tr(`Could not read it (${error.code}).`, `No se pudo leer (${error.code}).`))
          : tr('Could not reach the server.', 'No se pudo contactar al servidor.');
    }
  };

  void call<{ reader: string; photo: boolean; voice: boolean }>('GET', '/api/staff/intake').then((caps) => {
    byId('intake-photo-box').hidden = !caps.photo;
    byId('intake-voice-box').hidden = !caps.voice;
    byId('intake-ai-note').textContent = caps.photo
      ? tr(
          'Photos and voice notes are read by an AI model (Meta Muse) on this shelter’s account. Images and audio are not stored.',
          'Las fotos y notas de voz las lee un modelo de IA (Meta Muse) con la cuenta de este albergue. No se guardan imágenes ni audio.',
        )
      : tr(
          'This server has no AI reader: type or paste the list. One person per line, for example: Lupe Hernandes, ~68, F, San Juan de Aragón',
          'Este servidor no tiene lector de IA: escribe o pega la lista. Una persona por renglón, por ejemplo: Lupe Hernandes, ~68, F, San Juan de Aragón',
        );
  });

  const photo = byId('intake-photo') as HTMLInputElement;
  photo.addEventListener('change', () => {
    const file = photo.files?.[0];
    if (file === undefined) return;
    void show(
      tr('Reading the photo… this takes about ten seconds.', 'Leyendo la foto… tarda unos diez segundos.'),
      async () => {
        const jpeg = await photoToJpeg(file);
        photo.value = '';
        return upload('/api/staff/intake/photo', jpeg, 'image/jpeg');
      },
    );
  });

  const record = byId('intake-record') as HTMLButtonElement;
  let recording: Recording | undefined;
  const finish = () => {
    const current = recording;
    if (current === undefined) return;
    recording = undefined;
    record.textContent = tr('Record a voice note', 'Grabar una nota de voz');
    record.setAttribute('aria-pressed', 'false');
    void show(tr('Listening to the note…', 'Escuchando la nota…'), async () =>
      upload(
        '/api/staff/intake/voice',
        new Blob([new Uint8Array(await current.stop())], { type: 'audio/wav' }),
        'audio/wav',
      ),
    );
  };
  record.addEventListener('click', () => {
    if (recording !== undefined) {
      finish();
      return;
    }
    void startRecording(finish).then(
      (started) => {
        recording = started;
        record.textContent = tr('Stop and read', 'Detener y leer');
        record.setAttribute('aria-pressed', 'true');
        status.textContent = tr(
          'Recording… say each person’s name, age and where they come from.',
          'Grabando… di el nombre, la edad y de dónde viene cada persona.',
        );
      },
      () => {
        status.textContent = tr(
          'The microphone is not available. Allow it in the browser, or type the names.',
          'El micrófono no está disponible. Permítelo en el navegador, o escribe los nombres.',
        );
      },
    );
  });

  const form = byId('intake-text-form') as HTMLFormElement;
  // A spreadsheet saved as CSV goes through the same text path: rules read it, no model (ADR 0015).
  const file = byId('intake-file') as HTMLInputElement;
  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (chosen === undefined) return;
    const status = byId('intake-status');
    if (/\.xlsx?$/i.test(chosen.name)) {
      status.textContent = tr(
        'That is an Excel file. In Excel choose File → Save as → CSV, then open the .csv here, or copy the cells and paste them in the box.',
        'Ese es un archivo de Excel. En Excel elige Archivo → Guardar como → CSV y abre aquí el .csv, o copia las celdas y pégalas en el cuadro.',
      );
      return;
    }
    if (chosen.size > INTAKE_LIMITS.tableChars * 2) {
      status.textContent = tr(
        `That file is too big: up to ${INTAKE_LIMITS.tableRows} people at a time. Split it in parts.`,
        `Ese archivo es demasiado grande: hasta ${INTAKE_LIMITS.tableRows} personas a la vez. Divídelo en partes.`,
      );
      return;
    }
    void chosen.text().then((text) => {
      (byId('intake-text') as HTMLTextAreaElement).value = text;
      form.requestSubmit();
    });
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = (byId('intake-text') as HTMLTextAreaElement).value;
    void show(tr('Reading the list…', 'Leyendo la lista…'), () =>
      // No connection: the same rules the server uses, on this device (no duplicate checks).
      navigator.onLine
        ? call<IntakeDto>('POST', '/api/staff/intake/text', { text })
        : Promise.resolve(readOffline(text)),
    );
  });
}

async function upload(path: string, body: Blob, type: string): Promise<IntakeDto> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': type },
    body,
    credentials: 'same-origin',
  });
  if (!response.ok) {
    const error =
      ((await response.json().catch(() => ({}))) as { error?: string }).error ?? String(response.status);
    throw new ApiError(response.status, error);
  }
  return (await response.json()) as IntakeDto;
}

function renderDrafts(
  result: IntakeDto,
  announce: (text: string) => void,
  refresh: () => Promise<void>,
): void {
  const box = byId('intake-drafts');
  const rows = result.drafts.map((draft, i) => draftRow(draft, i));
  const register = el(
    'button',
    { type: 'button' },
    tr(`Register the checked people`, `Registrar a las personas marcadas`),
  );
  register.addEventListener('click', () => {
    void (async () => {
      let done = 0;
      let waiting = 0;
      let queued = 0;
      const failed: string[] = [];
      for (const row of rows) {
        if (!row.include.checked) continue;
        try {
          const made = await registerOrQueue(row.read());
          done++;
          if (made.queued) queued++;
          else waiting += made.lookingForThem;
          row.element.remove();
        } catch {
          failed.push(row.label());
        }
      }
      announce(
        tr(
          `Registered ${done} ${done === 1 ? 'person' : 'people'}.`,
          `Se ${done === 1 ? 'registró' : 'registraron'} ${done} ${done === 1 ? 'persona' : 'personas'}.`,
        ) +
          (waiting > 0
            ? tr(
                ` Families are already looking for ${waiting} of them: see Requests waiting.`,
                ` Ya hay familias buscando a ${waiting} de ellas: mira Solicitudes en espera.`,
              )
            : '') +
          (queued > 0
            ? tr(
                ` ${queued} saved on this device: they will be sent when the connection returns.`,
                ` ${queued} guardado(s) en este dispositivo: se enviarán al volver la conexión.`,
              )
            : '') +
          (failed.length > 0
            ? tr(` Check and retry: ${failed.join(', ')}.`, ` Revisa y reintenta: ${failed.join(', ')}.`)
            : ''),
      );
      if (failed.length === 0) box.replaceChildren();
      await refresh();
    })();
  });
  box.replaceChildren(
    el(
      'h4',
      { tabindex: '-1', id: 'drafts-heading' },
      tr(
        `${result.drafts.length} ${result.drafts.length === 1 ? 'person' : 'people'} read — check each row`,
        `Se ${result.drafts.length === 1 ? 'leyó' : 'leyeron'} ${result.drafts.length} ${result.drafts.length === 1 ? 'persona' : 'personas'}: revisa cada renglón`,
      ),
    ),
    result.transcript === undefined
      ? ''
      : el('p', { class: 'muted' }, tr(`Heard: “${result.transcript}”`, `Se oyó: «${result.transcript}»`)),
    el(
      'p',
      { class: 'help' },
      tr(
        'Compare each row with the line it came from, fix names and ages, and ask each person how they want to be found. Children are always “ask me first”.',
        'Compara cada renglón con la línea original, corrige nombres y edades, y pregúntale a cada persona cómo quiere que la encuentren. Los niños siempre son «pregúntenme primero».',
      ),
    ),
    ...rows.map((r) => r.element),
    register,
  );
  byId('drafts-heading').focus();
}

function draftRow(draft: DraftDto, index: number) {
  const id = (name: string) => `draft-${index}-${name}`;
  const input = (name: string, label: string, value: string, size = 'normal') => {
    const control = el('input', {
      id: id(name),
      name,
      value,
      autocomplete: 'off',
      maxlength: '60',
      class: size,
    });
    return { control, wrap: el('div', { class: 'field' }, el('label', { for: id(name) }, label), control) };
  };
  const given = input('givenNames', tr('Given name(s)', 'Nombre(s)'), draft.row.givenNames);
  const first = input('firstSurname', tr('First surname', 'Primer apellido'), draft.row.firstSurname);
  const second = input('secondSurname', tr('Second surname', 'Segundo apellido'), draft.row.secondSurname);
  const age = input('ageText', 'Age', draft.row.ageText, 'short');
  const town = input('hometown', tr('Hometown', 'Lugar de origen'), draft.row.hometown);
  const sex = el(
    'select',
    { id: id('sex') },
    el('option', { value: '' }, tr('Not recorded', 'Sin anotar')),
    el('option', { value: 'female' }, tr('Female', 'Mujer')),
    el('option', { value: 'male' }, tr('Male', 'Hombre')),
  );
  sex.value = draft.row.sex;
  const include = el('input', { type: 'checkbox', id: id('include') });
  include.checked = draft.problem === undefined && draft.alreadyRegistered === undefined;
  const choice = el(
    'fieldset',
    { class: 'compact' },
    el('legend', {}, tr('How do they want to be found?', '¿Cómo quiere que la encuentren?')),
    ...(['ask_first', 'open', 'hidden'] as const).map((value) => {
      const radio = el('input', { type: 'radio', name: id('findability'), value });
      radio.checked = value === 'ask_first';
      const words = {
        ask_first: tr('Ask me first', 'Pregúntenme primero'),
        open: tr('Findable', 'Se le puede encontrar'),
        hidden: tr('Hidden', 'Oculto'),
      } as const;
      return el('label', {}, radio, words[value]);
    }),
  );

  const element = el(
    'article',
    { class: 'panel draft', 'aria-label': tr(`Row ${index + 1}`, `Renglón ${index + 1}`) },
    el(
      'p',
      { class: 'raw' },
      el('span', { class: 'muted' }, tr(`Row ${index + 1}: `, `Renglón ${index + 1}: `)),
      `“${draft.row.raw}”`,
    ),
    draft.problem === 'no_name'
      ? el(
          'p',
          { class: 'field-error' },
          tr(
            'No name on this line: write one, or a description such as “Unknown man”.',
            'Este renglón no tiene nombre: escribe uno, o una descripción como «Hombre desconocido».',
          ),
        )
      : '',
    draft.alreadyRegistered === undefined
      ? ''
      : el(
          'p',
          { class: 'notice' },
          tr(
            `Already registered as ${draft.alreadyRegistered.name}? Left unchecked.`,
            `¿Ya registrada como ${draft.alreadyRegistered.name}? Se dejó sin marcar.`,
          ),
        ),
    draft.lookingForThem > 0
      ? el(
          'p',
          { class: 'badge' },
          tr(`A family is looking for someone like this person`, `Una familia busca a alguien así`),
        )
      : '',
    draft.row.note.length > 0
      ? el('p', { class: 'muted' }, tr(`Note: ${draft.row.note}`, `Nota: ${draft.row.note}`))
      : '',
    el(
      'div',
      { class: 'grid' },
      given.wrap,
      first.wrap,
      second.wrap,
      age.wrap,
      el('div', { class: 'field' }, el('label', { for: id('sex') }, 'Sex'), sex),
      town.wrap,
    ),
    choice,
    el('label', { class: 'include' }, include, tr('Register this person', 'Registrar a esta persona')),
  );
  return {
    element,
    include,
    label: () => `${given.control.value} ${first.control.value}`.trim() || `row ${index + 1}`,
    read: () => ({
      givenNames: given.control.value,
      firstSurname: first.control.value,
      secondSurname: second.control.value,
      ageText: age.control.value,
      sex: sex.value === '' ? undefined : sex.value,
      hometown: town.control.value,
      findability:
        element.querySelector<HTMLInputElement>(`input[name="${id('findability')}"]:checked`)?.value ??
        'ask_first',
    }),
  };
}

function readOffline(text: string): IntakeDto {
  const rows = rowsFromText(text);
  if (rows.length === 0) throw new ApiError(400, 'not_a_list');
  return {
    reader: 'rules (offline)',
    drafts: rows.map((row) => ({
      row,
      problem: row.givenNames.trim().length === 0 ? 'no_name' : undefined,
      lookingForThem: 0,
    })),
  };
}
