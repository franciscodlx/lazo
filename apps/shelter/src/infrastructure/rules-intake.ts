import { IntakeUnavailableError, type IntakeReader, type IntakeReading } from '../application/intake.ts';
import { rowsFromText } from '../domain/intake.ts';

/** The no-model reader: typed or pasted lists only (rules in domain/intake.ts). */
export class RulesIntakeReader implements IntakeReader {
  readonly name = 'rules';
  readonly readsImages = false;

  readImage(): Promise<IntakeReading> {
    return Promise.reject(new IntakeUnavailableError('rules cannot read images'));
  }

  readText(text: string): Promise<IntakeReading> {
    const rows = rowsFromText(text);
    return Promise.resolve(rows.length === 0 ? { kind: 'not_a_list' } : { kind: 'rows', rows });
  }
}
