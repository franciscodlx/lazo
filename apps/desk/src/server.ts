/**
 * Runs the family desk: `DIRECTORY=local PORT=7330 tsx src/server.ts`.
 *   DIRECTORY       directory source name (directory/<name>.json) or a path: origins and names
 *   DIRECTORY_FILE  the pinned directory (written by `pnpm pin`), served as /directory.json
 *   SITE_DIR        the built site (scripts/build-site.ts)
 */
import { join, resolve } from 'node:path';
import { fallbackFromEnv, llmRouter, voiceFallbackFromEnv, voiceRouter } from '@lazo/llm-proxy';
import { createDeskApp } from './app.ts';
import { loadSource, pinnedReader, productionProblems } from './config.ts';

const appRoot = resolve(import.meta.dirname, '..');
const name = process.env['DIRECTORY'] ?? 'local';
const sourceFile = name.endsWith('.json') ? resolve(name) : join(appRoot, 'directory', `${name}.json`);
const pinnedFile = resolve(process.env['DIRECTORY_FILE'] ?? sourceFile.replace(/\.json$/, '.pinned.json'));
const siteDir = resolve(process.env['SITE_DIR'] ?? join(appRoot, 'dist/site'));
const port = Number(process.env['PORT'] ?? 7330);
const source = loadSource(sourceFile);

const problems = productionProblems(process.env, source);
if (problems.length > 0) {
  console.error(`Refusing to start in production:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

const directory = pinnedReader(pinnedFile);
const app = createDeskApp({
  siteDir,
  placeOrigins: source.places.map((place) => new URL(place.origin).origin),
  directory,
  trustProxy: process.env['TRUST_PROXY'] === '1',
  voice: voiceRouter({
    upstream: process.env['MUSE_BASE_URL'] ?? 'https://api.meta.ai/v1',
    apiKey: process.env['MUSE_API_KEY'],
    model: process.env['MUSE_TRANSCRIBE_MODEL'] ?? 'muse-voice-transcribe-1.0',
    perDay: Number(process.env['VOICE_DAILY_CAP'] ?? 500),
    fallback: voiceFallbackFromEnv(process.env),
  }),
  llm: llmRouter({
    upstream: process.env['MUSE_BASE_URL'] ?? 'https://api.meta.ai/v1',
    apiKey: process.env['MUSE_API_KEY'],
    policy: { model: process.env['MUSE_MODEL'] ?? 'muse-spark-1.3' },
    perMinute: Number(process.env['LLM_RATE_PER_MINUTE'] ?? 20),
    perDay: Number(process.env['LLM_DAILY_REQUEST_CAP'] ?? 2000),
    fallback: fallbackFromEnv(process.env),
  }),
});
const server = app.listen(port, () => {
  console.log(
    `Lazo family desk on http://localhost:${port} (${source.places.length} places, "${source.name}")`,
  );
  console.log(`Pinned directory: ${directory() === undefined ? `not yet (${pinnedFile})` : 'yes'}`);
  console.log(
    `Site-funded AI router: ${process.env['MUSE_API_KEY'] ? 'on (Muse)' : 'off (visitors bring their own key)'}`,
  );
});
const stop = () => {
  server.close(() => process.exit(0));
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
