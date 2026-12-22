import { matchPerson, rankCandidates, type PersonDescriptor } from '@lazo/match';
import {
  completeSplit,
  draftToPerson,
  INTAKE_LIMITS,
  type DraftRow,
  rowsFromTable,
} from '../domain/intake.ts';
import { imageType, speechWavSeconds, type ImageType } from '../domain/media.ts';
import { fail, ok, type Result } from '../domain/result.ts';
import type { ResidentRepository, TracingRequestRepository } from './ports.ts';

export type IntakeReading =
  { readonly kind: 'rows'; readonly rows: readonly DraftRow[] } | { readonly kind: 'not_a_list' };

/** Reads people from a photo of a list, or from text (typed, pasted or transcribed). */
export interface IntakeReader {
  readonly name: string;
  readonly readsImages: boolean;
  readImage(image: Uint8Array, type: ImageType): Promise<IntakeReading>;
  readText(text: string): Promise<IntakeReading>;
}

export interface SpeechToText {
  transcribe(wav: Uint8Array): Promise<string>;
}

/** A reader could not do its job: the provider failed or answered in the wrong shape. */
export class IntakeUnavailableError extends Error {}

/**
 * A second reader tried once when the first cannot do its job (ADR 0021): Muse spent or down, Otari
 * reads the photo. Only `IntakeUnavailableError` falls through; anything else is a bug and surfaces.
 */
export class FallbackIntakeReader implements IntakeReader {
  readonly readsImages: boolean;
  readonly name: string;

  constructor(
    private readonly primary: IntakeReader,
    private readonly secondary: IntakeReader,
  ) {
    this.readsImages = primary.readsImages || secondary.readsImages;
    this.name = `${primary.name}+${secondary.name}`;
  }

  readImage(image: Uint8Array, type: ImageType): Promise<IntakeReading> {
    return this.primary.readsImages
      ? orElse(
          () => this.primary.readImage(image, type),
          () => this.secondary.readImage(image, type),
        )
      : this.secondary.readImage(image, type);
  }

  readText(text: string): Promise<IntakeReading> {
    return orElse(
      () => this.primary.readText(text),
      () => this.secondary.readText(text),
    );
  }
}

export class FallbackSpeechToText implements SpeechToText {
  constructor(
    private readonly primary: SpeechToText,
    private readonly secondary: SpeechToText,
  ) {}

  transcribe(wav: Uint8Array): Promise<string> {
    return orElse(
      () => this.primary.transcribe(wav),
      () => this.secondary.transcribe(wav),
    );
  }
}

async function orElse<T>(first: () => Promise<T>, second: () => Promise<T>): Promise<T> {
  try {
    return await first();
  } catch (error) {
    if (!(error instanceof IntakeUnavailableError)) throw error;
    return second();
  }
}

export type IntakeSource =
  | { readonly kind: 'image'; readonly bytes: Uint8Array }
  | { readonly kind: 'voice'; readonly wav: Uint8Array }
  | { readonly kind: 'text'; readonly text: string };

export type IntakeError =
  | 'intake_off'
  | 'unsupported_image'
  | 'unsupported_audio'
  | 'too_large'
  | 'too_long'
  | 'empty'
  | 'not_a_list'
  | 'unreadable';

export interface Draft {
  readonly row: DraftRow;
  /** The person staff will register if they keep the row as it is. */
  readonly person?: PersonDescriptor | undefined;
  readonly problem?: 'no_name' | undefined;
  /** Someone already on the list who is very likely the same person. */
  readonly alreadyRegistered?: { readonly residentId: string; readonly name: string } | undefined;
  /** Open requests from families that look for someone like this person. */
  readonly lookingForThem: number;
}

export interface IntakeResult {
  readonly reader: string;
  readonly transcript?: string | undefined;
  readonly drafts: readonly Draft[];
}

/**
 * Staff photograph a paper list, record a voice note or paste text; this returns drafts for them
 * to review. Nothing is registered here: registering stays one confirmed row at a time (ADR 0010).
 */
export class ReadIntake {
  constructor(
    private readonly reader: IntakeReader,
    private readonly speech: SpeechToText | undefined,
    private readonly residents: ResidentRepository,
    private readonly requests: TracingRequestRepository,
  ) {}

  async execute(source: IntakeSource): Promise<Result<IntakeResult, IntakeError>> {
    let reading: IntakeReading;
    let transcript: string | undefined;
    let readerName = this.reader.name;
    let limit: number = INTAKE_LIMITS.rows;
    try {
      switch (source.kind) {
        case 'image': {
          if (!this.reader.readsImages) return fail('intake_off');
          if (source.bytes.length > INTAKE_LIMITS.imageBytes) return fail('too_large');
          const type = imageType(source.bytes);
          if (type === undefined) return fail('unsupported_image');
          reading = await this.reader.readImage(source.bytes, type);
          break;
        }
        case 'voice': {
          if (this.speech === undefined) return fail('intake_off');
          const seconds = speechWavSeconds(source.wav);
          if (seconds === undefined) return fail('unsupported_audio');
          if (seconds > INTAKE_LIMITS.voiceSeconds) return fail('too_long');
          transcript = (await this.speech.transcribe(source.wav)).trim();
          if (transcript.length === 0) return fail('empty');
          reading = await this.reader.readText(transcript);
          break;
        }
        case 'text': {
          const text = source.text.trim();
          if (text.length === 0) return fail('empty');
          if (text.length > INTAKE_LIMITS.tableChars) return fail('too_long');
          // A spreadsheet is read by rules, never sent to a model (ADR 0015).
          const table = rowsFromTable(text);
          if (table !== undefined) {
            reading = { kind: 'rows', rows: table };
            readerName = 'table';
            limit = INTAKE_LIMITS.tableRows;
            break;
          }
          if (text.length > INTAKE_LIMITS.textChars) return fail('too_long');
          reading = await this.reader.readText(text);
          break;
        }
      }
    } catch (error) {
      if (error instanceof IntakeUnavailableError) return fail('unreadable');
      throw error;
    }
    if (reading.kind === 'not_a_list' || reading.rows.length === 0) return fail('not_a_list');
    return ok({
      reader: readerName,
      transcript,
      drafts: reading.rows.slice(0, limit).map((row) => this.draft(completeSplit(row))),
    });
  }

  private draft(row: DraftRow): Draft {
    const made = draftToPerson(row);
    if (!made.ok) return { row, problem: made.reason, lookingForThem: 0 };
    const residents = this.residents.all().map((r) => ({ id: r.id, person: r.person }));
    const [same] = rankCandidates(made.person, residents, 1).filter((c) => c.band === 'strong');
    const sameResident = same === undefined ? undefined : this.residents.get(same.id);
    const lookingForThem = this.requests
      .open()
      .filter(
        (request) => request.state === 'waiting' && matchPerson(request.sought, made.person).band !== 'none',
      ).length;
    return {
      row,
      person: made.person,
      alreadyRegistered:
        sameResident === undefined
          ? undefined
          : {
              residentId: sameResident.id,
              name: [sameResident.person.givenNames, sameResident.person.firstSurname]
                .filter(Boolean)
                .join(' '),
            },
      lookingForThem,
    };
  }
}

/** Staff dictate a reply for the person, or the person dictates it themselves. */
export class TranscribeVoice {
  constructor(private readonly speech: SpeechToText | undefined) {}

  async execute(
    wav: Uint8Array,
  ): Promise<Result<string, 'intake_off' | 'unsupported_audio' | 'too_long' | 'unreadable'>> {
    if (this.speech === undefined) return fail('intake_off');
    const seconds = speechWavSeconds(wav);
    if (seconds === undefined) return fail('unsupported_audio');
    if (seconds > INTAKE_LIMITS.voiceSeconds) return fail('too_long');
    try {
      return ok((await this.speech.transcribe(wav)).trim());
    } catch (error) {
      if (error instanceof IntakeUnavailableError) return fail('unreadable');
      throw error;
    }
  }
}
