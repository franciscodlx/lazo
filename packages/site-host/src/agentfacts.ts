import type express from 'express';

/**
 * AgentFacts for the NANDA Index (ADR 0018): each Lazo site describes itself in the AgentFacts v1
 * format (https://github.com/projnanda/agentfacts-format, schema id https://agentfacts.org/schema/v1),
 * served at /agentfacts (the convention of NANDA's own agents) and /.well-known/agentfacts.json.
 * Built from the site's real configuration on each request, so it never drifts from the site.
 */
export interface AgentFactsSkill {
  readonly id: string;
  readonly description: string;
  readonly inputModes: readonly string[];
  readonly outputModes: readonly string[];
  readonly supportedLanguages?: readonly string[];
  readonly latencyBudgetMs?: number;
}

export interface AgentFactsInput {
  /** Short machine id, e.g. "albergue-norte". */
  readonly id: string;
  /** The agent network's name, e.g. "albergue_norte". */
  readonly network: string;
  readonly label: string;
  readonly description: string;
  readonly version: string;
  readonly provider: { readonly name: string; readonly url?: string; readonly did?: string };
  readonly jurisdiction?: string;
  /** Paths on this origin that are entry points (the network first). */
  readonly endpoints: readonly string[];
  readonly skills: readonly AgentFactsSkill[];
  readonly retention?: string;
  /** Path of tamper-evident evidence, e.g. the signed change-log head. */
  readonly auditTrail?: string;
}

export function agentFacts(input: AgentFactsInput, origin: string): Record<string, unknown> {
  const at = (path: string) =>
    /^https?:\/\//.test(path) ? path : `${origin}${path.startsWith('/') ? '' : '/'}${path}`;
  return {
    id: `lazo:${input.id}`,
    agent_name: `urn:agent:lazo:${input.network}`,
    label: input.label,
    description: input.description,
    version: input.version,
    documentationUrl: `${origin}/`,
    ...(input.jurisdiction === undefined ? {} : { jurisdiction: input.jurisdiction }),
    provider: {
      name: input.provider.name,
      url: input.provider.url ?? `${origin}/`,
      ...(input.provider.did === undefined ? {} : { did: input.provider.did }),
    },
    endpoints: { static: input.endpoints.map(at) },
    capabilities: {
      modalities: ['text'],
      streaming: false,
      batch: false,
      // Public, privacy-preserving reads need no credentials; writes happen in the site's own window.
      authentication: { methods: ['none'] },
    },
    skills: input.skills.map((skill) => ({ ...skill })),
    ...(input.auditTrail === undefined ? {} : { evaluations: { auditTrail: at(input.auditTrail) } }),
    telemetry: { enabled: false, ...(input.retention === undefined ? {} : { retention: input.retention }) },
  };
}

/** "check_person" → "Check person". */
function skillName(id: string): string {
  const words = id.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The same facts as an A2A agent card (ADR 0018), for indexes that check that format, such as the
 * NANDA Index's: name, description, url, version, capabilities, default modes and skills with id,
 * name, description and tags. `url` is the site's agent network, its real entry point. Lazo sites
 * speak the open agentic web profile (and MCP at /mcp on places), not A2A: the card has no
 * `supportedInterfaces` (which would claim an A2A binding) and names the real ones as A2A
 * `capabilities.extensions` instead.
 */
export function agentCard(input: AgentFactsInput, origin: string): Record<string, unknown> {
  const at = (path: string) =>
    /^https?:\/\//.test(path) ? path : `${origin}${path.startsWith('/') ? '' : '/'}${path}`;
  const entry = at(input.endpoints[0] ?? '/');
  return {
    protocolVersion: '0.3.0',
    name: input.label,
    description: input.description,
    url: entry,
    version: input.version,
    documentationUrl: `${origin}/`,
    provider: { organization: input.provider.name, url: input.provider.url ?? `${origin}/` },
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: false,
      extensions: input.endpoints.map((path) =>
        path.endsWith('/mcp')
          ? {
              uri: 'https://modelcontextprotocol.io',
              description: `Read-only MCP server at ${at(path)}`,
              required: false,
            }
          : {
              uri: 'https://github.com/cognizant-ai-labs/agentic-web',
              description: `Open agentic web agent network at ${at(path)}`,
              required: false,
            },
      ),
    },
    defaultInputModes: ['text/plain', 'application/json'],
    defaultOutputModes: ['text/plain', 'application/json'],
    skills: input.skills.map((skill) => ({
      id: skill.id,
      name: skillName(skill.id),
      description: skill.description,
      tags: ['lazo', 'family-reunification', 'disaster-relief'],
      inputModes: [...skill.inputModes],
      outputModes: [...skill.outputModes],
    })),
  };
}

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58btc(bytes: Uint8Array): string {
  let value = 0n;
  for (const byte of bytes) value = value * 256n + BigInt(byte);
  let out = '';
  while (value > 0n) {
    out = (BASE58[Number(value % 58n)] ?? '') + out;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = `1${out}`;
  }
  return out;
}

/**
 * The W3C did:key of an Ed25519 public key (its JWK `x`): multicodec 0xed01, base58btc. Ties a
 * place's NANDA identity to the key that signs its answers.
 */
export function didKeyFromEd25519(x: string): string {
  const key = new Uint8Array(Buffer.from(x, 'base64url'));
  if (key.length !== 32) throw new Error('didKeyFromEd25519: not a 32-byte Ed25519 key');
  return `did:key:z${base58btc(new Uint8Array([0xed, 0x01, ...key]))}`;
}

/** The site's public origin as the client reached it (behind a proxy: trust proxy must be set). */
export function originOf(req: express.Request): string {
  return `${req.protocol}://${req.get('host') ?? 'localhost'}`;
}

/**
 * Serves the AgentFacts at /agentfacts and /.well-known/agentfacts.json, and the same facts as an
 * A2A agent card at /.well-known/agent-card.json (and the older /.well-known/agent.json), to any origin.
 */
export function serveAgentFacts(app: express.Express, input: AgentFactsInput): void {
  const handler = (req: express.Request, res: express.Response) => {
    res
      .set('Access-Control-Allow-Origin', '*')
      .set('Cache-Control', 'no-cache')
      .json(agentFacts(input, originOf(req)));
  };
  app.get('/agentfacts', handler);
  app.get('/.well-known/agentfacts.json', handler);
  const card = (req: express.Request, res: express.Response) => {
    res
      .set('Access-Control-Allow-Origin', '*')
      .set('Cache-Control', 'no-cache')
      .json(agentCard(input, originOf(req)));
  };
  app.get('/.well-known/agent-card.json', card);
  app.get('/.well-known/agent.json', card);
}
