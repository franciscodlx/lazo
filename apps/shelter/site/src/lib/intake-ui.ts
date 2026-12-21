/**
 * Staff intake (ADR 0010): a photo of a paper list, a voice note or typed text becomes draft rows.
 * Staff check every row against the line it came from, choose each person's findability with them,
 * and register only the rows they keep. Nothing is registered by the reader.
 */
import { ApiError, call } from './api.ts';
import { byId, el } from '@lazo/web-kit';
import { photoToJpeg, startRecording, type Recording } from './media.ts';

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
  intake_off: 'Reading photos and voice is off on this server. Type or paste the list instead.',
  unsupported_image: 'That file is not a photo we can read (use JPEG, PNG or WebP).',
  unsupported_audio: 'That recording could not be used. Try again.',
  too_large: 'That photo is too large.',
  too_long: 'That is too long. Keep voice notes under two minutes and lists under 4,000 characters.',
  empty: 'Nothing was heard or written.',
  not_a_list: 'No people were found in it. Try a clearer photo, or type the names.',
  unreadable: 'The reader could not read it right now. Try again, or type the names.',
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
          ? (ERRORS[error.code] ?? `Could not read it (${error.code}).`)
          : 'Could not reach the server.';
    }
  };

  void call<{ reader: string; photo: boolean; voice: boolean }>('GET', '/api/staff/intake').then((caps) => {
    byId('intake-photo-box').hidden = !caps.photo;
    byId('intake-voice-box').hidden = !caps.voice;
    byId('intake-ai-note').textContent = caps.photo
      ? 'Photos and voice notes are read by an AI model (Meta Muse) on this shelter’s account. Images and audio are not stored.'
      : 'This server has no AI reader: type or paste the list. One person per line, for example: Lupe Hernandes, ~68, F, San Juan de Aragón';
  });

  const photo = byId('intake-photo') as HTMLInputElement;
  photo.addEventListener('change', () => {
    const file = photo.files?.[0];
    if (file === undefined) return;
    void show('Reading the photo… this takes about ten seconds.', async () => {
      const jpeg = await photoToJpeg(file);
      photo.value = '';
      return upload('/api/staff/intake/photo', jpeg, 'image/jpeg');
    });
  });

  const record = byId('intake-record') as HTMLButtonElement;
  let recording: Recording | undefined;
  const finish = () => {
    const current = recording;
    if (current === undefined) return;
    recording = undefined;
    record.textContent = 'Record a voice note';
    record.setAttribute('aria-pressed', 'false');
    void show('Listening to the note…', async () =>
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
        record.textContent = 'Stop and read';
        record.setAttribute('aria-pressed', 'true');
        status.textContent = 'Recording… say each person’s name, age and where they come from.';
      },
      () => {
        status.textContent = 'The microphone is not available. Allow it in the browser, or type the names.';
      },
    );
  });

  const form = byId('intake-text-form') as HTMLFormElement;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = (byId('intake-text') as HTMLTextAreaElement).value;
    void show('Reading the list…', () => call<IntakeDto>('POST', '/api/staff/intake/text', { text }));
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
  const register = el('button', { type: 'button' }, `Register the checked people`);
  register.addEventListener('click', () => {
    void (async () => {
      let done = 0;
      let waiting = 0;
      const failed: string[] = [];
      for (const row of rows) {
        if (!row.include.checked) continue;
        try {
          const made = await call<{ lookingForThem: unknown[] }>('POST', '/api/staff/residents', row.read());
          done++;
          waiting += made.lookingForThem.length;
          row.element.remove();
        } catch {
          failed.push(row.label());
        }
      }
      announce(
        `Registered ${done} ${done === 1 ? 'person' : 'people'}.` +
          (waiting > 0 ? ` Families are already looking for ${waiting} of them: see Requests waiting.` : '') +
          (failed.length > 0 ? ` Check and retry: ${failed.join(', ')}.` : ''),
      );
      if (failed.length === 0) box.replaceChildren();
      await refresh();
    })();
  });
  box.replaceChildren(
    el(
      'h4',
      { tabindex: '-1', id: 'drafts-heading' },
      `${result.drafts.length} ${result.drafts.length === 1 ? 'person' : 'people'} read — check each row`,
    ),
    result.transcript === undefined ? '' : el('p', { class: 'muted' }, `Heard: “${result.transcript}”`),
    el(
      'p',
      { class: 'help' },
      'Compare each row with the line it came from, fix names and ages, and ask each person how they want to be found. Children are always “ask me first”.',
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
  const given = input('givenNames', 'Given name(s)', draft.row.givenNames);
  const first = input('firstSurname', 'First surname', draft.row.firstSurname);
  const second = input('secondSurname', 'Second surname', draft.row.secondSurname);
  const age = input('ageText', 'Age', draft.row.ageText, 'short');
  const town = input('hometown', 'Hometown', draft.row.hometown);
  const sex = el(
    'select',
    { id: id('sex') },
    el('option', { value: '' }, 'Not recorded'),
    el('option', { value: 'female' }, 'Female'),
    el('option', { value: 'male' }, 'Male'),
  );
  sex.value = draft.row.sex;
  const include = el('input', { type: 'checkbox', id: id('include') });
  include.checked = draft.problem === undefined && draft.alreadyRegistered === undefined;
  const choice = el(
    'fieldset',
    { class: 'compact' },
    el('legend', {}, 'How do they want to be found?'),
    ...(['ask_first', 'open', 'hidden'] as const).map((value) => {
      const radio = el('input', { type: 'radio', name: id('findability'), value });
      radio.checked = value === 'ask_first';
      const words = { ask_first: 'Ask me first', open: 'Findable', hidden: 'Hidden' } as const;
      return el('label', {}, radio, words[value]);
    }),
  );

  const element = el(
    'article',
    { class: 'panel draft', 'aria-label': `Row ${index + 1}` },
    el('p', { class: 'raw' }, el('span', { class: 'muted' }, `Row ${index + 1}: `), `“${draft.row.raw}”`),
    draft.problem === 'no_name'
      ? el(
          'p',
          { class: 'field-error' },
          'No name on this line: write one, or a description such as “Unknown man”.',
        )
      : '',
    draft.alreadyRegistered === undefined
      ? ''
      : el(
          'p',
          { class: 'notice' },
          `Already registered as ${draft.alreadyRegistered.name}? Left unchecked.`,
        ),
    draft.lookingForThem > 0
      ? el('p', { class: 'badge' }, `A family is looking for someone like this person`)
      : '',
    draft.row.note.length > 0 ? el('p', { class: 'muted' }, `Note: ${draft.row.note}`) : '',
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
    el('label', { class: 'include' }, include, 'Register this person'),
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
