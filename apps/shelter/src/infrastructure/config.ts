import { DEFAULT_RETENTION, type RetentionPolicy } from '../domain/retention.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { ShelterKindSchema } from '@lazo/protocol';

/** One shelter's static settings: `apps/shelter/shelters/<id>.json`. Public by design. */
export const ShelterConfigSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{3,40}$/),
    name: z.string().min(1).max(80),
    kind: ShelterKindSchema,
    locality: z.string().min(1).max(80),
    operator: z.string().min(1).max(120),
    /** The agent network's name: letters, digits and underscores (spec: safe in URLs). */
    network: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/),
    theme: z.string().regex(/^#[0-9a-f]{6}$/i),
    facts: z
      .object({
        address: z.string(),
        hours: z.string(),
        services: z.array(z.string()),
        needs: z.array(z.string()),
        doNotBring: z.array(z.string()),
      })
      .strict(),
  })
  .strict();

export type ShelterConfig = z.infer<typeof ShelterConfigSchema>;

export function loadShelterConfig(file: string): ShelterConfig {
  return ShelterConfigSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

/** The shelters configured in a folder: its `*.json` files only (sub-folders such as `seed/` are not shelters). */
export function listShelterIds(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => entry.name.replace(/\.json$/, ''))
    .sort();
}

/** What a shelter refuses to start without in production (checked by `server.ts`, tested). */
export function productionProblems(env: NodeJS.ProcessEnv): string[] {
  if (env['NODE_ENV'] !== 'production') return [];
  const problems: string[] = [];
  if ((env['STAFF_PASSCODE'] ?? '').length < 16)
    problems.push('STAFF_PASSCODE must have at least 16 characters');
  const demo = env['STAFF_DEMO_PASSCODE'] ?? '';
  if (demo.length > 0 && demo.length < 12)
    problems.push('STAFF_DEMO_PASSCODE, when set, must have at least 12 characters');
  if (demo.length > 0 && demo === env['STAFF_PASSCODE'])
    problems.push('STAFF_DEMO_PASSCODE must differ from STAFF_PASSCODE');
  if (env['TRUST_PROXY'] !== '1')
    problems.push('set TRUST_PROXY=1 behind the Cloudflare tunnel (per-visitor limits need the real IP)');
  for (const origin of (env['LAZO_DESK_ORIGINS'] ?? '').split(',').filter((o) => o.trim().length > 0)) {
    if (!origin.trim().startsWith('https://')) problems.push(`desk origin ${origin.trim()} must use https`);
  }
  return problems;
}

/**
 * Per-connection limits (ADR 0015): searches and status reads per minute, requests per 10 minutes.
 * The defaults protect a place in production; a load test may raise them on its own copy.
 */
export function requestLimits(env: NodeJS.ProcessEnv): { check: number; status: number; requests: number } {
  const limit = (name: string, fallback: number) => {
    const value = Number(env[name] ?? fallback);
    return Number.isInteger(value) && value >= 1 && value <= 100_000 ? value : fallback;
  };
  return {
    check: limit('LIMIT_CHECKS_PER_MINUTE', 30),
    status: limit('LIMIT_STATUS_PER_MINUTE', 30),
    requests: limit('LIMIT_REQUESTS_PER_10_MINUTES', 5),
  };
}

/** RETENTION_DAYS (people who left, finished requests) and CLOSE_GRACE_DAYS (after closing). ADR 0014. */
export function retentionPolicy(env: NodeJS.ProcessEnv): RetentionPolicy {
  const days = (name: string, fallback: number, min: number, max: number) => {
    const value = Number(env[name] ?? fallback);
    return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
  };
  return {
    keepDays: days('RETENTION_DAYS', DEFAULT_RETENTION.keepDays, 1, 365),
    graceDays: days('CLOSE_GRACE_DAYS', DEFAULT_RETENTION.graceDays, 1, 90),
  };
}

/**
 * The second provider for staff intake (ADR 0021): the same OpenAI-compatible router the sites'
 * chat falls back to (`LLM_FALLBACK_*`). Photos need a vision model and voice a speech model; on
 * Otari the defaults are the ones the evals measured. Undefined when no fallback is configured.
 */
export function fallbackIntakeFrom(env: NodeJS.ProcessEnv):
  | {
      apiKey: string;
      baseUrl: string;
      visionModel: string;
      textModel: string;
      transcribeModel?: string | undefined;
    }
  | undefined {
  const apiKey = env['LLM_FALLBACK_API_KEY'];
  const baseUrl = env['LLM_FALLBACK_BASE_URL'];
  if (!apiKey || !baseUrl) return undefined;
  const otari = /(^|\.)otari\.ai(\/|$)/.test(new URL(baseUrl).host + '/');
  const chat = env['LLM_FALLBACK_MODEL'];
  const visionModel =
    env['LLM_FALLBACK_VISION_MODEL'] ?? (otari ? 'alibaba/qwen3-vl-30b-a3b-instruct' : chat);
  const textModel =
    env['LLM_FALLBACK_TEXT_MODEL'] ?? (otari ? 'alibaba/qwen3-235b-a22b-instruct-2507' : chat);
  if (!visionModel || !textModel) return undefined;
  return {
    apiKey,
    baseUrl,
    visionModel,
    textModel,
    transcribeModel: env['LLM_FALLBACK_TRANSCRIBE_MODEL'] ?? (otari ? 'alibaba/qwen3-asr-1.7b' : undefined),
  };
}
