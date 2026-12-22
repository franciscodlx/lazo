import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EVALS_DIR,
  baselineOf,
  loadDataset,
  readBaseline,
  readIntakeFor,
  runCases,
} from '../../evals/run.ts';
import { ageMatches, align, gates, scoreCase, similarity, summarize } from '../../evals/score.ts';

describe('the eval scorer (ADR 0016)', () => {
  it('pairs rows by name, counts fields, and names what was missed or invented', () => {
    const score = scoreCase(
      [
        { givenNames: 'Lupe', firstSurname: 'Hernandes', age: { years: 68 }, sex: 'female', asWritten: true },
        { givenNames: 'José', firstSurname: 'Ruiz' },
      ],
      [
        {
          givenNames: 'Lupe',
          firstSurname: 'Hernández',
          age: { kind: 'range', min: 65, max: 70 },
          sex: 'female',
        },
        { givenNames: 'Nadie', firstSurname: 'Inventado' },
      ],
    );
    expect(score).toMatchObject({
      expected: 2,
      predicted: 2,
      matched: 1,
      keptSpelling: { kept: 0, total: 1 },
    });
    expect(score.fields.age).toEqual({ correct: 1, total: 1 });
    expect(score.fields.firstSurname).toEqual({ correct: 0, total: 1 });
    expect(score.misses).toEqual([
      'Lupe Hernandes: firstSurname "Hernández"',
      'missed José Ruiz',
      'invented Nadie Inventado',
    ]);
  });

  it('an age is right when it overlaps what was written and is not absurdly wide', () => {
    expect(ageMatches({ years: 68 }, { kind: 'exact', years: 68 })).toBe(true);
    expect(ageMatches({ min: 65, max: 71 }, { kind: 'exact', years: 68 })).toBe(true);
    expect(ageMatches({ years: 68 }, { kind: 'range', min: 0, max: 99 })).toBe(false);
    expect(ageMatches({ years: 68 }, undefined)).toBe(false);
    expect(ageMatches(undefined, undefined)).toBe(true);
  });

  it('a case with nothing to find is right only when nothing is drafted', () => {
    expect(scoreCase([], []).notAList).toBe(true);
    expect(scoreCase([], [{ givenNames: 'Hoy' }]).notAList).toBe(false);
  });

  it('a metric with nothing to measure is absent, and its gate is skipped, never passed', () => {
    const summary = summarize([scoreCase([], [])]);
    expect(summary.rowRecall).toBeUndefined();
    expect(gates(summary, { rowRecall: 0.9, notAList: 1 }, undefined, 0)).toEqual([
      { gate: 'rowRecall', status: 'skipped', detail: 'nothing to measure' },
      { gate: 'notAList', status: 'pass', detail: '1 ≥ 1' },
    ]);
  });

  it('fails below the floor, or below the baseline beyond the tolerance', () => {
    const now = { fields: {}, field: 0.9 };
    expect(gates(now, { field: 0.95 }, undefined, 0)[0]?.status).toBe('fail');
    expect(gates(now, { field: 0.8 }, { fields: {}, field: 0.97 }, 0.05)[0]?.status).toBe('fail');
    expect(gates(now, { field: 0.8 }, { fields: {}, field: 0.93 }, 0.05)[0]?.status).toBe('pass');
  });

  it('aligns by similarity, never one row twice', () => {
    expect(similarity('Jimena Vaes', 'jimena vaes')).toBe(1);
    expect(align([{ givenNames: 'Ana' }], [{ givenNames: 'Ana' }, { givenNames: 'Ana' }])).toHaveLength(1);
  });
});

describe('the intake dataset', () => {
  it('has an input file for every photo and voice case, and a baseline for each reader', () => {
    const dataset = loadDataset();
    for (const c of dataset.cases)
      if (c.kind !== 'text') expect(existsSync(join(EVALS_DIR, 'inputs', c.file ?? '')), c.id).toBe(true);
    expect(readBaseline('rules')).toBeDefined();
    expect(readBaseline('muse')?.model).toBe('muse-spark-1.3');
  });
});

describe('the rules reader, gated against its baseline (CI)', () => {
  it('meets every floor and does not regress', async () => {
    const dataset = loadDataset();
    const runs = await runCases(dataset, 'rules', readIntakeFor('rules'));
    const current = baselineOf('rules', runs);
    const outcomes = gates(
      current.summary,
      dataset.gates.rules,
      readBaseline('rules')?.summary,
      dataset.regressionTolerance.rules,
    );
    expect(outcomes.filter((o) => o.status === 'fail')).toEqual([]);
    expect(runs.filter((r) => r.status === 'skipped').every((r) => r.kind !== 'text')).toBe(true);
  });

  it('never calls a model: muse needs a key', () => {
    expect(() => readIntakeFor('muse', {})).toThrow(/MUSE_API_KEY/);
  });
});
