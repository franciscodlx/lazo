/**
 * Staff intake evals (ADR 0016):
 *   pnpm --filter @lazo/shelter evals:intake [--reader rules|muse|otari] [--case <id>] [--promote]
 * rules: free and deterministic, text cases only (runs in CI through test/unit/intake-evals.test.ts).
 * muse: real Meta Muse on every case, photos and voice included: costs tokens, run by hand.
 * otari: the same prompt and schema through Otari (LLM_FALLBACK_*, ADR 0021), with Otari's speech model.
 * Exit 1 when a gate fails. --promote writes the baseline and regenerates docs/EVALS.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { PersonDescriptor } from '@lazo/match';
import { ReadIntake, type IntakeSource } from '../src/application/intake.ts';
import { MemoryResidents, MemoryTracingRequests } from '../src/infrastructure/memory.ts';
import {
  MuseIntakeReader,
  MuseSpeechToText,
  OpenAiSpeechToText,
  type Usage,
} from '../src/infrastructure/muse-intake.ts';
import { RulesIntakeReader } from '../src/infrastructure/rules-intake.ts';
import { fallbackIntakeFrom } from '../src/infrastructure/config.ts';
import {
  gates,
  scoreCase,
  summarize,
  type CaseScore,
  type ExpectedRow,
  type GateName,
  type Summary,
} from './score.ts';

export type ReaderName = 'rules' | 'muse' | 'otari';
export const READERS: readonly ReaderName[] = ['rules', 'muse', 'otari'];

interface EvalCase {
  readonly id: string;
  readonly kind: 'text' | 'image' | 'voice';
  readonly text?: string;
  readonly file?: string;
  readonly expected: readonly ExpectedRow[];
}

export interface Dataset {
  readonly cases: readonly EvalCase[];
  readonly gates: Record<ReaderName, Partial<Record<GateName, number>>>;
  readonly regressionTolerance: Record<ReaderName, number>;
}

export interface CaseRun {
  readonly id: string;
  readonly kind: EvalCase['kind'];
  readonly status: 'scored' | 'skipped';
  readonly seconds?: number;
  readonly error?: string;
  readonly score?: CaseScore;
}

export interface Baseline {
  readonly reader: ReaderName;
  readonly model?: string | undefined;
  readonly at: string;
  readonly summary: Summary;
  readonly cases: readonly {
    id: string;
    matched: number;
    expected: number;
    predicted: number;
    misses: readonly string[];
  }[];
}

export const EVALS_DIR = resolve(import.meta.dirname, 'intake');

export function loadDataset(dir = EVALS_DIR): Dataset {
  return JSON.parse(readFileSync(join(dir, 'cases.json'), 'utf8')) as Dataset;
}

export function readIntakeFor(reader: ReaderName, env: NodeJS.ProcessEnv = process.env): ReadIntake {
  if (reader === 'rules')
    return new ReadIntake(
      new RulesIntakeReader(),
      undefined,
      new MemoryResidents(),
      new MemoryTracingRequests(),
    );
  if (reader === 'otari') {
    const { apiKey, baseUrl, visionModel, textModel, transcribeModel } = otariFrom(env);
    return new ReadIntake(
      new MuseIntakeReader({
        provider: 'otari',
        apiKey,
        baseUrl,
        model: visionModel,
        textModel,
        transcribeModel,
        onUsage,
      }),
      new OpenAiSpeechToText({ apiKey, baseUrl, model: transcribeModel }),
      new MemoryResidents(),
      new MemoryTracingRequests(),
    );
  }
  const apiKey = env['MUSE_API_KEY'];
  if (!apiKey) throw new Error('The muse evals need MUSE_API_KEY (in .env): they call the real model.');
  const options = {
    apiKey,
    baseUrl: env['MUSE_BASE_URL'] ?? 'https://api.meta.ai/v1',
    model: env['MUSE_MODEL'] ?? 'muse-spark-1.3',
    transcribeModel: env['MUSE_TRANSCRIBE_MODEL'] ?? 'muse-voice-transcribe-1.0',
  };
  return new ReadIntake(
    new MuseIntakeReader(options),
    new MuseSpeechToText(options),
    new MemoryResidents(),
    new MemoryTracingRequests(),
  );
}

/** Otari through the fallback settings, exactly as the server builds it (ADR 0021). */
export function otariFrom(env: NodeJS.ProcessEnv) {
  const found = fallbackIntakeFrom(env);
  if (found?.transcribeModel === undefined)
    throw new Error(
      'The otari evals need LLM_FALLBACK_BASE_URL and LLM_FALLBACK_API_KEY for Otari (in .env).',
    );
  return { ...found, transcribeModel: found.transcribeModel };
}

/** What the provider says the run cost (Otari reports `usage.cost_usd` per call). */
export const spent = { calls: 0, usd: 0, priced: 0 };
function onUsage(usage: Usage): void {
  spent.calls++;
  if (usage.costUsd !== undefined) {
    spent.usd += usage.costUsd;
    spent.priced++;
  }
}

function sourceOf(c: EvalCase, dir: string): IntakeSource {
  if (c.kind === 'text') return { kind: 'text', text: c.text ?? '' };
  const bytes = new Uint8Array(readFileSync(join(dir, 'inputs', c.file ?? '')));
  return c.kind === 'image' ? { kind: 'image', bytes } : { kind: 'voice', wav: bytes };
}

export async function runCases(
  dataset: Dataset,
  reader: ReaderName,
  intake: ReadIntake,
  only?: string,
  dir = EVALS_DIR,
): Promise<CaseRun[]> {
  const runs: CaseRun[] = [];
  for (const c of dataset.cases) {
    if (only !== undefined && c.id !== only) continue;
    if (reader === 'rules' && c.kind !== 'text') {
      runs.push({ id: c.id, kind: c.kind, status: 'skipped', error: 'rules read typed text only' });
      continue;
    }
    const started = Date.now();
    const result = await intake.execute(sourceOf(c, dir));
    const seconds = Math.round((Date.now() - started) / 100) / 10;
    const predicted: PersonDescriptor[] = result.ok
      ? result.value.drafts.flatMap((d) => (d.person === undefined ? [] : [d.person]))
      : [];
    const error = result.ok || result.error === 'not_a_list' ? undefined : result.error;
    runs.push({
      id: c.id,
      kind: c.kind,
      status: 'scored',
      seconds,
      ...(error ? { error } : {}),
      score: scoreCase(c.expected, predicted),
    });
  }
  return runs;
}

export function baselineOf(reader: ReaderName, runs: readonly CaseRun[], model?: string): Baseline {
  const scored = runs.flatMap((r) => (r.score === undefined ? [] : [{ id: r.id, score: r.score }]));
  return {
    reader,
    model,
    at: new Date().toISOString(),
    summary: summarize(scored.map((s) => s.score)),
    cases: scored.map(({ id, score }) => ({
      id,
      matched: score.matched,
      expected: score.expected,
      predicted: score.predicted,
      misses: score.misses,
    })),
  };
}

export function readBaseline(reader: ReaderName, dir = EVALS_DIR): Baseline | undefined {
  try {
    return JSON.parse(readFileSync(join(dir, 'baselines', `${reader}.json`), 'utf8')) as Baseline;
  } catch {
    return undefined;
  }
}

const pct = (v: number | undefined) => (v === undefined ? '—' : `${Math.round(v * 1000) / 10} %`);

/** docs/EVALS.md, from the committed baselines. */
export function report(baselines: readonly Baseline[]): string {
  const rows = (b: Baseline) => {
    const s = b.summary;
    const rowsScored = b.cases.reduce((t, c) => t + c.expected, 0);
    return `| ${b.reader}${b.model ? ` (${b.model})` : ''} | ${b.cases.length} cases, ${rowsScored} rows | ${pct(s.rowRecall)} | ${pct(s.rowPrecision)} | ${pct(s.field)} | ${pct(s.fields.givenNames)} | ${pct(s.fields.firstSurname)} | ${pct(s.fields.age)} | ${pct(s.fields.sex)} | ${pct(s.fields.hometown)} | ${pct(s.keptSpelling)} | ${pct(s.notAList)} | ${b.at.slice(0, 10)} |`;
  };
  const misses = baselines
    .flatMap((b) =>
      b.cases
        .filter((c) => c.misses.length > 0)
        .map((c) => `- **${b.reader} · ${c.id}**: ${c.misses.join('; ')}`),
    )
    .join('\n');
  return `# Intake evals

How well each reader turns a list into the rows staff check (ADR 0016). Regenerated by
\`pnpm --filter @lazo/shelter evals:intake --reader <rules|muse|otari> --promote\`; the dataset is
[apps/shelter/evals/intake/cases.json](../apps/shelter/evals/intake/cases.json). Images and voices are
synthetic (rendered with handwriting fonts, spoken by the Mac's Spanish voices): real lists may read
worse. The rules reader only reads typed text, so it is scored on the text cases only: the two rows
are not comparable. The set is small on purpose (cheap to run on every model or prompt change): it
shows a reader still does what Lazo needs, not a general accuracy figure.

The first run found three defects in the rules reader, fixed with tests: a lone "M" ended up as the
hometown, "Rosa Ma. Luna" lost the "Ma." from her name, and a notice was read as a person. It also
corrected two expectations of ours: a voice note that never says someone's sex expects none, since
readers must not guess sex from a name.

**Otari (ADR 0021)** is the second provider: it reads photos and voice when Muse is spent or down.
Choosing its models took six runs, and they found four things. Otari's \`qwen3.8-flash\` lists
images as an input but fails on every photo (502), so photos go to \`qwen3-vl-30b-a3b-instruct\`.
Reasoning models took 14–90 s on a transcript and the small instruct ones read dictation as "not a
list", so typed lists and transcripts go to \`qwen3-235b-a22b-instruct-2507\`. One model escaped
accents twice ("L\\u00f3pez"); the reader now undoes it. Vision models left whole names in "given
names"; every reader now gets the rules' split when it leaves the surname empty. Otari's runs vary
more than Muse's: the same voice note was read right, read as "not a list", and heard as "Sal
nagres" across runs. The recorded run is the first after those fixes, not the best of several. A
full run costs about US$0.002, as Otari reports it per call (\`usage.cost_usd\`).

| Reader | Measured on | Rows found | Rows not invented | All fields | Given name | First surname | Age | Sex | Hometown | Spelling kept | "Not a list" right | Measured |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${baselines.map(rows).join('\n')}

- **Rows found**: rows on the list that the reader drafted. **Rows not invented**: drafted rows that
  are on the list. **Spelling kept**: surnames written by ear ("Hernandes") kept as written, not
  "corrected": matching handles the spelling, a wrong correction would not be caught.
- An age is right when it overlaps what the list says and is no wider than 12 years.

## What each reader got wrong

${misses.length > 0 ? misses : 'Nothing.'}
`;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const option = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const asked = option('--reader') ?? 'rules';
  if (args.includes('--report')) {
    // Regenerates docs/EVALS.md from the committed baselines, with no model call.
    const all = READERS.map((r) => readBaseline(r)).filter((b): b is Baseline => b !== undefined);
    writeFileSync(resolve(import.meta.dirname, '../../../docs/EVALS.md'), report(all));
    console.log('Regenerated docs/EVALS.md (run pnpm format).');
    return;
  }
  const reader = READERS.find((r) => r === asked);
  if (reader === undefined) throw new Error('--reader rules|muse|otari');
  const dataset = loadDataset();
  const runs = await runCases(dataset, reader, readIntakeFor(reader), option('--case'));
  for (const run of runs) {
    if (run.status === 'skipped' || run.score === undefined) {
      console.log(`– ${run.id}: skipped (${run.error ?? ''})`);
      continue;
    }
    const s = run.score;
    console.log(
      `${s.misses.length === 0 ? '✓' : '·'} ${run.id} (${run.kind}, ${run.seconds ?? 0} s): ${s.matched}/${s.expected} rows, ${s.predicted} drafted${run.error ? `, error ${run.error}` : ''}`,
    );
    for (const miss of s.misses) console.log(`    ${miss}`);
  }
  const model =
    reader === 'muse'
      ? (process.env['MUSE_MODEL'] ?? 'muse-spark-1.3')
      : reader === 'otari'
        ? [
            otariFrom(process.env).visionModel,
            otariFrom(process.env).textModel,
            otariFrom(process.env).transcribeModel,
          ]
            .map((m) => m.replace(/^alibaba\//, ''))
            .join(' + ')
        : undefined;
  const current = baselineOf(reader, runs, model);
  const before = readBaseline(reader);
  const outcomes = gates(
    current.summary,
    dataset.gates[reader],
    before?.summary,
    dataset.regressionTolerance[reader],
  );
  console.log('\nSummary', JSON.stringify(current.summary));
  if (spent.calls > 0)
    console.log(
      `Cost: US$${spent.usd.toFixed(6)} for ${spent.priced} of ${spent.calls} model calls (as the provider reported)`,
    );
  for (const o of outcomes)
    console.log(`${o.status === 'pass' ? '✓' : o.status === 'skipped' ? '–' : '✗'} ${o.gate}: ${o.detail}`);
  mkdirSync(join(EVALS_DIR, 'runs'), { recursive: true });
  writeFileSync(
    join(EVALS_DIR, 'runs', `${reader}-${current.at.replace(/[:.]/g, '-')}.json`),
    JSON.stringify(current, null, 2) + '\n',
  );
  if (args.includes('--promote')) {
    mkdirSync(join(EVALS_DIR, 'baselines'), { recursive: true });
    writeFileSync(join(EVALS_DIR, 'baselines', `${reader}.json`), JSON.stringify(current, null, 2) + '\n');
    const all = READERS.map((r) => readBaseline(r)).filter((b): b is Baseline => b !== undefined);
    writeFileSync(resolve(import.meta.dirname, '../../../docs/EVALS.md'), report(all));
    console.log(`Promoted the ${reader} baseline and regenerated docs/EVALS.md (run pnpm format).`);
  }
  if (outcomes.some((o) => o.status === 'fail')) process.exit(1);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(import.meta.filename)) await main();
