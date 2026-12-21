/**
 * Runs the real Muse intake on the samples in samples/ (costs tokens; never in CI):
 *   pnpm --filter @lazo/shelter intake:sample
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ReadIntake } from '../src/application/intake.ts';
import { MemoryResidents, MemoryTracingRequests } from '../src/infrastructure/memory.ts';
import { MuseIntakeReader, MuseSpeechToText } from '../src/infrastructure/muse-intake.ts';

const apiKey = process.env['MUSE_API_KEY'];
if (!apiKey) throw new Error('Set MUSE_API_KEY (in .env)');
const options = {
  apiKey,
  baseUrl: process.env['MUSE_BASE_URL'] ?? 'https://api.meta.ai/v1',
  model: process.env['MUSE_MODEL'] ?? 'muse-spark-1.3',
  transcribeModel: process.env['MUSE_TRANSCRIBE_MODEL'] ?? 'muse-voice-transcribe-1.0',
};
const intake = new ReadIntake(
  new MuseIntakeReader(options),
  new MuseSpeechToText(options),
  new MemoryResidents(),
  new MemoryTracingRequests(),
);
const samples = resolve(import.meta.dirname, '../samples');

for (const [label, source] of [
  [
    'Photo of a paper list',
    { kind: 'image', bytes: new Uint8Array(readFileSync(join(samples, 'list-albergue-norte.jpg'))) },
  ],
  [
    'Voice note',
    { kind: 'voice', wav: new Uint8Array(readFileSync(join(samples, 'voice-arrivals-es.wav'))) },
  ],
] as const) {
  const started = Date.now();
  const result = await intake.execute(source);
  console.log(`\n▸ ${label} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  if (!result.ok) {
    console.log('  failed:', result.error);
    continue;
  }
  if (result.value.transcript) console.log(`  heard: "${result.value.transcript}"`);
  for (const d of result.value.drafts) {
    const p = d.person;
    console.log(
      `  ${d.row.raw}\n     → ${p ? `${p.givenNames} | ${p.firstSurname ?? '-'} | ${p.secondSurname ?? '-'} | age ${JSON.stringify(p.age)} | ${p.sex ?? '?'} | ${p.hometown ?? ''}` : d.problem}${d.row.note ? ` | note: ${d.row.note}` : ''}`,
    );
  }
}
