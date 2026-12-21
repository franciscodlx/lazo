/** Runs the family desk: `PORT=7330 tsx src/server.ts` (after `pnpm pin` and `pnpm build:site`). */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { llmRouter } from '@lazo/llm-proxy';
import { createDeskApp } from './app.ts';
import { PinnedDirectorySchema } from './directory.ts';

const appRoot = resolve(import.meta.dirname, '..');
const siteDir = resolve(process.env['SITE_DIR'] ?? join(appRoot, 'dist/site'));
const port = Number(process.env['PORT'] ?? 7330);
const directory = PinnedDirectorySchema.parse(
  JSON.parse(readFileSync(join(siteDir, 'directory.json'), 'utf8')),
);

const app = createDeskApp({
  siteDir,
  placeOrigins: directory.places.map((place) => place.origin).filter((origin) => origin.startsWith('http:')),
  trustProxy: process.env['NODE_ENV'] === 'production',
  llm: llmRouter({
    upstream: process.env['MUSE_BASE_URL'] ?? 'https://api.meta.ai/v1',
    apiKey: process.env['MUSE_API_KEY'],
    policy: { model: process.env['MUSE_MODEL'] ?? 'muse-spark-1.3' },
    perMinute: Number(process.env['LLM_RATE_PER_MINUTE'] ?? 20),
    perDay: Number(process.env['LLM_DAILY_REQUEST_CAP'] ?? 2000),
  }),
});
const server = app.listen(port, () => {
  console.log(
    `Lazo family desk on http://localhost:${port} (${directory.places.length} places, directory "${directory.name}")`,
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
