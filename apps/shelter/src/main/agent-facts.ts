import { didKeyFromEd25519, type AgentFactsInput } from '@lazo/site-host';
import type { PublicKey } from '@lazo/protocol';
import type { ShelterProfile } from '../application/ports.ts';
import type { RetentionPolicy } from '../domain/retention.ts';

const JSON_IO = { inputModes: ['application/json'], outputModes: ['application/json'] } as const;
const LANGUAGES = ['es', 'en'];

/** What this place tells the NANDA Index about itself (ADR 0018), from its real configuration. */
export function shelterAgentFacts(
  profile: ShelterProfile,
  network: string,
  publicKey: PublicKey,
  retention: RetentionPolicy,
): AgentFactsInput {
  const kind = { shelter: 'shelter', hospital: 'hospital', field_post: 'field post' }[profile.kind];
  return {
    id: profile.id,
    network,
    label: `${profile.name} (Lazo)`,
    description: `A ${kind} in ${profile.locality} on Lazo, the open family-tracing network for disasters. Anyone may ask whether a person they describe may be here: every answer is signed and never names anyone, and the person found decides whether to answer. Its agent network runs in the caller's browser; a read-only MCP server is at /mcp.`,
    version: '1.0.0',
    provider: { name: profile.operator, did: didKeyFromEd25519(publicKey.x) },
    jurisdiction: 'MX',
    endpoints: [`/${network}`, '/mcp', '/api/check', '/api/info', '/.well-known/lazo-shelter.json'],
    skills: [
      {
        id: 'check_person',
        description:
          'May the person described (full given name and surname; age, sex, hometown optional) be here? Returns an Ed25519-signed answer: possible match with reasons and short-lived references, or no confirmed match. Never a name; people who chose to be asked first and children look like nobody.',
        ...JSON_IO,
        supportedLanguages: LANGUAGES,
        latencyBudgetMs: 8000,
      },
      {
        id: 'get_shelter_info',
        description: 'Public facts: address, hours, services, what is needed today and what not to bring.',
        ...JSON_IO,
        supportedLanguages: LANGUAGES,
        latencyBudgetMs: 2000,
      },
      {
        id: 'request_status',
        description:
          "A family's request, by its private tracing code: waiting, reply, safe or closed, signed. The person's words only if they chose to answer.",
        ...JSON_IO,
        supportedLanguages: LANGUAGES,
        latencyBudgetMs: 2000,
      },
      {
        id: 'leave_request',
        description:
          "Leave a request for someone (partner tool of the agent network, trusted family desks only): the family types its contact in this place's own window, never through an agent.",
        inputModes: ['text/plain'],
        outputModes: ['application/json'],
        supportedLanguages: LANGUAGES,
      },
    ],
    retention: `People who left and finished requests are deleted ${retention.keepDays} days after their last change; everything is deleted ${retention.graceDays} days after staff close the emergency. Searches are not logged.`,
    auditTrail: '/api/audit/head',
  };
}
