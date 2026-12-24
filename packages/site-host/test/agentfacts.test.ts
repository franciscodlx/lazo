import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  agentCard,
  agentFacts,
  base58btc,
  didKeyFromEd25519,
  serveAgentFacts,
  type AgentFactsInput,
} from '../src/index.ts';
import { AgentFactsV1 } from './agentfacts-v1.ts';

const INPUT: AgentFactsInput = {
  id: 'albergue-norte',
  network: 'albergue_norte',
  label: 'Albergue Deportivo Norte',
  description: 'A shelter on Lazo.',
  version: '1.0.0',
  provider: { name: 'Demo operator', did: 'did:key:z6Mkexample' },
  jurisdiction: 'MX',
  endpoints: ['/albergue_norte', '/mcp'],
  skills: [
    {
      id: 'check_person',
      description: 'May this person be here?',
      inputModes: ['application/json'],
      outputModes: ['application/json'],
      supportedLanguages: ['es', 'en'],
    },
  ],
  retention: '90 days',
  auditTrail: '/api/audit/head',
};

function decode58(text: string): number[] {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let value = 0n;
  for (const c of text) value = value * 58n + BigInt(alphabet.indexOf(c));
  const out: number[] = [];
  while (value > 0n) {
    out.unshift(Number(value % 256n));
    value /= 256n;
  }
  for (const c of text) {
    if (c !== '1') break;
    out.unshift(0);
  }
  return out;
}

describe('AgentFacts (ADR 0018)', () => {
  it('meets the AgentFacts v1 requirements, with absolute endpoints on the site origin', () => {
    const facts = agentFacts(INPUT, 'https://lazo-albergue-norte.franciscodlx.dev');
    expect(AgentFactsV1.safeParse(facts).success).toBe(true);
    expect(facts).toMatchObject({
      id: 'lazo:albergue-norte',
      agent_name: 'urn:agent:lazo:albergue_norte',
      provider: { url: 'https://lazo-albergue-norte.franciscodlx.dev/', did: 'did:key:z6Mkexample' },
      endpoints: {
        static: [
          'https://lazo-albergue-norte.franciscodlx.dev/albergue_norte',
          'https://lazo-albergue-norte.franciscodlx.dev/mcp',
        ],
      },
      evaluations: { auditTrail: 'https://lazo-albergue-norte.franciscodlx.dev/api/audit/head' },
      telemetry: { enabled: false, retention: '90 days' },
    });
  });

  it('serves the same facts at /agentfacts and /.well-known/agentfacts.json, to any origin', async () => {
    const app = express();
    serveAgentFacts(app, INPUT);
    const a = await request(app).get('/agentfacts').set('Host', 'place.example').expect(200);
    const b = await request(app).get('/.well-known/agentfacts.json').set('Host', 'place.example').expect(200);
    expect(a.headers['access-control-allow-origin']).toBe('*');
    expect(a.body).toEqual(b.body);
    expect((a.body as { endpoints: { static: string[] } }).endpoints.static[0]).toBe(
      'http://place.example/albergue_norte',
    );
  });

  it('is also an A2A agent card with every field the NANDA Index checks, and nothing more', async () => {
    const app = express();
    serveAgentFacts(app, INPUT);
    const a = await request(app).get('/.well-known/agent-card.json').set('Host', 'place.example').expect(200);
    const b = await request(app).get('/.well-known/agent.json').set('Host', 'place.example').expect(200);
    expect(a.headers['access-control-allow-origin']).toBe('*');
    expect(a.body).toEqual(b.body);
    const card = a.body as Record<string, unknown> & {
      skills: { id: string; name: string; description: string; tags: string[] }[];
    };
    // NANDA: "name, url, defaultInputModes, defaultOutputModes, skills (each requires id, name, description, and tags)".
    for (const key of ['name', 'description', 'url', 'version', 'capabilities']) {
      expect(card[key], key).toBeDefined();
    }
    expect(card['url']).toBe('http://place.example/albergue_norte');
    expect(card['defaultInputModes']).toContain('text/plain');
    expect(card['defaultOutputModes']).toContain('application/json');
    expect(card.skills).toEqual([
      expect.objectContaining({
        id: 'check_person',
        name: 'Check person',
        description: 'May this person be here?',
        tags: expect.arrayContaining(['lazo']) as unknown,
      }),
    ]);
    // No A2A binding is claimed (NANDA would mark a custom one "not checked"); the real ones are extensions.
    expect(card['supportedInterfaces']).toBeUndefined();
    expect(
      (card['capabilities'] as { extensions: { description: string }[] }).extensions.map(
        (e) => e.description,
      ),
    ).toEqual([
      'Open agentic web agent network at http://place.example/albergue_norte',
      'Read-only MCP server at http://place.example/mcp',
    ]);
    // Built only from the site's public description: the same input as the AgentFacts.
    expect(agentCard(INPUT, 'http://place.example')).toEqual(card);
  });

  it('derives a W3C did:key from an Ed25519 key, and base58 round-trips', () => {
    const x = Buffer.from(Uint8Array.from({ length: 32 }, (_v, i) => i)).toString('base64url');
    const did = didKeyFromEd25519(x);
    expect(did.startsWith('did:key:z6Mk')).toBe(true);
    expect(decode58(did.slice('did:key:z'.length))).toEqual([
      0xed,
      0x01,
      ...Array.from({ length: 32 }, (_v, i) => i),
    ]);
    expect(base58btc(new Uint8Array([0, 0, 1]))).toBe('112');
    expect(() => didKeyFromEd25519('AAAA')).toThrow();
    // The did:key method's published Ed25519 test vector.
    expect(didKeyFromEd25519('O2onvM62pC1io6jQKm8Nc2UyFXcd4kOmOsBIoYtZ2ik')).toBe(
      'did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp',
    );
  });
});
