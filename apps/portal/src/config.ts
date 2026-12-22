import { readFileSync } from 'node:fs';
import { z } from 'zod';

/**
 * What this portal's operator approved (ADR 0013): the Lazo desk whose public directory it reads,
 * and the places it may contact. The page shows every place the desk lists, but only contacts the
 * ones approved here: a directory can grow faster than a portal's review.
 */
export const PortalConfigSchema = z
  .object({
    name: z.string().min(1).max(80),
    desk: z.object({ origin: z.url(), network: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/) }).strict(),
    places: z
      .array(
        z
          .object({
            origin: z.url(),
            network: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/),
            name: z.string().min(1).max(80),
          })
          .strict(),
      )
      .min(1)
      .max(4),
  })
  .strict();
export type PortalConfig = z.infer<typeof PortalConfigSchema>;

export function loadConfig(file: string): PortalConfig {
  return PortalConfigSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

/** The origins the page may fetch from (the desk's directory, the places' public facts). */
export function connectOrigins(config: PortalConfig): string[] {
  return [config.desk.origin, ...config.places.map((place) => place.origin)].map((o) => new URL(o).origin);
}

/** What production refuses to start without (checked by `server.ts`, tested). */
export function productionProblems(env: NodeJS.ProcessEnv, config: PortalConfig): string[] {
  if (env['NODE_ENV'] !== 'production') return [];
  const problems: string[] = [];
  if (connectOrigins(config).some((origin) => !origin.startsWith('https://')))
    problems.push('the desk and every place must use https in production');
  if (env['TRUST_PROXY'] !== '1')
    problems.push('set TRUST_PROXY=1 behind the Cloudflare tunnel (per-visitor limits need the real IP)');
  return problems;
}
