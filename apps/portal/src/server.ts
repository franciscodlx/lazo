/**
 * Runs the Ayuda CDMX portal: `PORTAL=local PORT=7334 tsx src/server.ts`.
 *   PORTAL    config name (sites/<name>.json) or a path
 *   SITE_DIR  the built site (scripts/build-site.ts)
 */
import { join, resolve } from 'node:path';
import { fallbackFromEnv, llmRouter, voiceFallbackFromEnv, voiceRouter } from '@lazo/llm-proxy';
import { createPortalApp } from './app.ts';
import { connectOrigins, loadConfig, productionProblems } from './config.ts';

const appRoot = resolve(import.meta.dirname, '..');
const name = process.env['PORTAL'] ?? 'local';
const config = loadConfig(name.endsWith('.json') ? resolve(name) : join(appRoot, 'sites', `${name}.json`));
const siteDir = resolve(process.env['SITE_DIR'] ?? join(appRoot, 'dist/site'));
const port = Number(process.env['PORT'] ?? 7334);

const problems = productionProblems(process.env, config);
if (problems.length > 0) {
  console.error(`Refusing to start in production:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

const app = createPortalApp({
  siteDir,
  origins: connectOrigins(config),
  trustProxy: process.env['TRUST_PROXY'] === '1',
  voice: voiceRouter({
    upstream: process.env['MUSE_BASE_URL'] ?? 'https://api.meta.ai/v1',
    apiKey: process.env['MUSE_API_KEY'],
    model: process.env['MUSE_TRANSCRIBE_MODEL'] ?? 'muse-voice-transcribe-1.0',
    perDay: Number(process.env['VOICE_DAILY_CAP'] ?? 300),
    fallback: voiceFallbackFromEnv(process.env),
  }),
  llm: llmRouter({
    upstream: process.env['MUSE_BASE_URL'] ?? 'https://api.meta.ai/v1',
    apiKey: process.env['MUSE_API_KEY'],
    policy: { model: process.env['MUSE_MODEL'] ?? 'muse-spark-1.3' },
    perMinute: Number(process.env['LLM_RATE_PER_MINUTE'] ?? 20),
    perDay: Number(process.env['LLM_DAILY_REQUEST_CAP'] ?? 1000),
    fallback: fallbackFromEnv(process.env),
  }),
});
const server = app.listen(port, () => {
  console.log(
    `${config.name} on http://localhost:${port} (desk ${config.desk.origin}, ${config.places.length} places)`,
  );
  console.log(
    `Site-funded AI router: ${process.env['MUSE_API_KEY'] ? 'on (Muse)' : 'off (visitors bring their own key)'}`,
  );
});
const stop = () => {
  server.close(() => process.exit(0));
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
