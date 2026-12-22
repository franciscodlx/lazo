import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  DirectorySourceSchema,
  PinnedDirectorySchema,
  type DirectorySource,
  type PinnedDirectory,
} from './directory.ts';

export function loadSource(file: string): DirectorySource {
  return DirectorySourceSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

/**
 * Reads the pinned directory when it changes on disk, so `pnpm pin` on a running server takes
 * effect without a restart. An unreadable or invalid file counts as not pinned.
 */
export function pinnedReader(file: string): () => PinnedDirectory | undefined {
  let cached: { mtime: number; directory: PinnedDirectory | undefined } | undefined;
  return () => {
    if (!existsSync(file)) return undefined;
    const mtime = statSync(file).mtimeMs;
    if (cached?.mtime !== mtime) {
      const parsed = PinnedDirectorySchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
      cached = { mtime, directory: parsed.success ? parsed.data : undefined };
    }
    return cached.directory;
  };
}

/** What production refuses to start without (checked by `server.ts`, tested). */
export function productionProblems(env: NodeJS.ProcessEnv, source: DirectorySource): string[] {
  if (env['NODE_ENV'] !== 'production') return [];
  const problems: string[] = [];
  if (source.places.some((place) => !place.origin.startsWith('https://')))
    problems.push('every place must use https in production');
  if (env['TRUST_PROXY'] !== '1')
    problems.push('set TRUST_PROXY=1 behind the Cloudflare tunnel (per-visitor limits need the real IP)');
  return problems;
}
