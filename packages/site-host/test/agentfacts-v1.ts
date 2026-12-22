import { z } from 'zod';

/**
 * Our reading of the AgentFacts v1 requirements (https://github.com/projnanda/agentfacts-format,
 * schema id https://agentfacts.org/schema/v1): the required fields and their shapes. Written for
 * these tests, not copied: that repository has no licence.
 */
export const AgentFactsV1 = z.looseObject({
  id: z.string().min(1),
  agent_name: z.string().min(1),
  label: z.string().min(1),
  description: z.string().min(1),
  version: z.string().min(1),
  documentationUrl: z.url().optional(),
  jurisdiction: z.string().optional(),
  provider: z.looseObject({ name: z.string(), url: z.url(), did: z.string().optional() }),
  endpoints: z.looseObject({ static: z.array(z.url()) }),
  capabilities: z.looseObject({
    modalities: z.array(z.string()),
    streaming: z.boolean().optional(),
    batch: z.boolean().optional(),
    authentication: z.looseObject({ methods: z.array(z.string()) }),
  }),
  skills: z
    .array(
      z.looseObject({
        id: z.string(),
        description: z.string(),
        inputModes: z.array(z.string()),
        outputModes: z.array(z.string()),
        supportedLanguages: z.array(z.string()).optional(),
        latencyBudgetMs: z.int().min(0).optional(),
      }),
    )
    .min(1),
  evaluations: z.looseObject({ auditTrail: z.string().optional() }).optional(),
  telemetry: z.looseObject({ enabled: z.boolean().optional(), retention: z.string().optional() }).optional(),
});
