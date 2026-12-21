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
