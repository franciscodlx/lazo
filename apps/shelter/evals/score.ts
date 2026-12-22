/**
 * Scores what an intake reader drafted against what the list really says (ADR 0016). Pure: no
 * model, no files. Compares what staff would register (`draftToPerson`), field by field.
 */
import type { Age, PersonDescriptor } from '@lazo/match';

export interface ExpectedRow {
  readonly givenNames: string;
  readonly firstSurname?: string;
  readonly secondSurname?: string;
  readonly age?: { readonly years: number } | { readonly min: number; readonly max: number };
  readonly sex?: 'female' | 'male';
  readonly hometown?: string;
  /** The surname is written by ear ("Hernandes"): the reader must keep it, not correct it. */
  readonly asWritten?: boolean;
}

export const FIELDS = ['givenNames', 'firstSurname', 'secondSurname', 'age', 'sex', 'hometown'] as const;
export type Field = (typeof FIELDS)[number];

export interface CaseScore {
  readonly expected: number;
  readonly predicted: number;
  readonly matched: number;
  /** Per field: correct out of matched rows. */
  readonly fields: Readonly<Record<Field, { readonly correct: number; readonly total: number }>>;
  readonly keptSpelling: { readonly kept: number; readonly total: number };
  /** A case with nothing to find: right when the reader found nothing. */
  readonly notAList?: boolean;
  readonly misses: readonly string[];
}

export const fold = (text: string | undefined): string =>
  (text ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_v, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = row[j] ?? 0;
      row[j] = Math.min((row[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = temp;
    }
  }
  return row[b.length] ?? 0;
}

/** 0–1: how alike two names are once folded. */
export function similarity(a: string, b: string): number {
  const fa = fold(a);
  const fb = fold(b);
  if (fa.length === 0 && fb.length === 0) return 1;
  return 1 - distance(fa, fb) / Math.max(fa.length, fb.length);
}

const fullName = (p: {
  givenNames: string;
  firstSurname?: string | undefined;
  secondSurname?: string | undefined;
}) => [p.givenNames, p.firstSurname, p.secondSurname].filter(Boolean).join(' ');

const interval = (age: Age | ExpectedRow['age']): [number, number] | undefined => {
  if (age === undefined) return undefined;
  if ('years' in age) return [age.years, age.years];
  return [age.min, age.max];
};

/**
 * An age is right when it says what the list says: the same number, or a range that overlaps the
 * written one and is no wider than 12 years. "~68" may be read as 65–71 or as 68.
 */
export function ageMatches(expected: ExpectedRow['age'], got: Age | undefined): boolean {
  const want = interval(expected);
  const have = interval(got);
  if (want === undefined || have === undefined) return want === have;
  if (have[1] - have[0] > 12) return false;
  return have[0] <= want[1] && want[0] <= have[1];
}

function fieldRight(field: Field, want: ExpectedRow, got: PersonDescriptor): boolean {
  switch (field) {
    case 'age':
      return ageMatches(want.age, got.age);
    case 'sex':
      return (want.sex ?? '') === (got.sex ?? '');
    case 'hometown': {
      const w = fold(want.hometown);
      const g = fold(got.hometown);
      return w === g || (w.length > 0 && g.length > 0 && (w.includes(g) || g.includes(w)));
    }
    case 'givenNames':
    case 'firstSurname':
    case 'secondSurname':
      return fold(want[field]) === fold(got[field]);
  }
}

/** Pairs each expected row with the most alike drafted one (≥ 0.6), greedily, best pairs first. */
export function align(
  expected: readonly ExpectedRow[],
  predicted: readonly PersonDescriptor[],
): [ExpectedRow, PersonDescriptor][] {
  const pairs = expected
    .flatMap((e, i) => predicted.map((p, j) => ({ i, j, s: similarity(fullName(e), fullName(p)) })))
    .filter((pair) => pair.s >= 0.6)
    .sort((a, b) => b.s - a.s);
  const usedE = new Set<number>();
  const usedP = new Set<number>();
  const out: [ExpectedRow, PersonDescriptor][] = [];
  for (const { i, j } of pairs) {
    if (usedE.has(i) || usedP.has(j)) continue;
    usedE.add(i);
    usedP.add(j);
    const e = expected[i];
    const p = predicted[j];
    if (e !== undefined && p !== undefined) out.push([e, p]);
  }
  return out;
}

export function scoreCase(
  expected: readonly ExpectedRow[],
  predicted: readonly PersonDescriptor[],
): CaseScore {
  const pairs = align(expected, predicted);
  const fields = Object.fromEntries(FIELDS.map((f) => [f, { correct: 0, total: 0 }])) as Record<
    Field,
    { correct: number; total: number }
  >;
  const misses: string[] = [];
  let kept = 0;
  let spelled = 0;
  for (const [want, got] of pairs) {
    for (const field of FIELDS) {
      fields[field].total++;
      if (fieldRight(field, want, got)) fields[field].correct++;
      else
        misses.push(
          `${want.givenNames} ${want.firstSurname ?? ''}: ${field} ${JSON.stringify(field === 'age' ? got.age : got[field])}`,
        );
    }
    if (want.asWritten === true) {
      spelled++;
      if (fold(want.firstSurname) === fold(got.firstSurname)) kept++;
    }
  }
  const found = new Set(pairs.map(([e]) => e));
  for (const e of expected) if (!found.has(e)) misses.push(`missed ${fullName(e)}`);
  const pairedP = new Set(pairs.map(([, p]) => p));
  for (const p of predicted) if (!pairedP.has(p)) misses.push(`invented ${fullName(p)}`);
  return {
    expected: expected.length,
    predicted: predicted.length,
    matched: pairs.length,
    fields,
    keptSpelling: { kept, total: spelled },
    ...(expected.length === 0 ? { notAList: predicted.length === 0 } : {}),
    misses,
  };
}

export interface Summary {
  readonly rowRecall?: number;
  readonly rowPrecision?: number;
  readonly field?: number;
  readonly fields: Partial<Record<Field, number>>;
  readonly keptSpelling?: number;
  readonly notAList?: number;
}

const ratio = (n: number, d: number) => (d === 0 ? undefined : Math.round((n / d) * 1000) / 1000);

/** Totals over cases; a metric with nothing to measure is absent, never 1. */
export function summarize(scores: readonly CaseScore[]): Summary {
  const sum = (pick: (s: CaseScore) => number) => scores.reduce((t, s) => t + pick(s), 0);
  const listCases = scores.filter((s) => s.notAList === undefined);
  const nonLists = scores.filter((s) => s.notAList !== undefined);
  const fieldTotals = FIELDS.map(
    (f) => [f, sum((s) => s.fields[f].correct), sum((s) => s.fields[f].total)] as const,
  );
  const fields: Partial<Record<Field, number>> = {};
  for (const [f, c, t] of fieldTotals) {
    const r = ratio(c, t);
    if (r !== undefined) fields[f] = r;
  }
  const out: Record<string, unknown> = { fields };
  const set = (key: string, value: number | undefined) => {
    if (value !== undefined) out[key] = value;
  };
  set(
    'rowRecall',
    ratio(
      listCases.reduce((t, s) => t + s.matched, 0),
      listCases.reduce((t, s) => t + s.expected, 0),
    ),
  );
  set(
    'rowPrecision',
    ratio(
      sum((s) => s.matched),
      sum((s) => s.predicted),
    ),
  );
  set(
    'field',
    ratio(
      fieldTotals.reduce((t, [, c]) => t + c, 0),
      fieldTotals.reduce((t, [, , n]) => t + n, 0),
    ),
  );
  set(
    'keptSpelling',
    ratio(
      sum((s) => s.keptSpelling.kept),
      sum((s) => s.keptSpelling.total),
    ),
  );
  set('notAList', ratio(nonLists.filter((s) => s.notAList === true).length, nonLists.length));
  return out as unknown as Summary;
}

export type GateName = 'rowRecall' | 'rowPrecision' | 'field' | 'keptSpelling' | 'notAList';
export interface GateOutcome {
  readonly gate: GateName;
  readonly status: 'pass' | 'fail' | 'skipped';
  readonly detail: string;
}

/**
 * Absolute floors, then no drop beyond `tolerance` against the baseline. A metric that could not
 * be measured is skipped, never passed.
 */
export function gates(
  summary: Summary,
  floors: Partial<Record<GateName, number>>,
  baseline: Summary | undefined,
  tolerance: number,
): GateOutcome[] {
  return (Object.keys(floors) as GateName[]).map((gate) => {
    const value = summary[gate];
    const floor = floors[gate] ?? 0;
    if (value === undefined) return { gate, status: 'skipped', detail: 'nothing to measure' };
    if (value < floor) return { gate, status: 'fail', detail: `${value} < floor ${floor}` };
    const before = baseline?.[gate];
    if (before !== undefined && value < before - tolerance)
      return { gate, status: 'fail', detail: `${value} < baseline ${before} − ${tolerance}` };
    return {
      gate,
      status: 'pass',
      detail: before === undefined ? `${value} ≥ ${floor}` : `${value} (baseline ${before})`,
    };
  });
}
