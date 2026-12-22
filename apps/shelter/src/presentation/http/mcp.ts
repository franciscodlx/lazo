import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { CheckPerson } from '../../application/check-person.ts';
import type { GetShelterInfo } from '../../application/shelter-info.ts';
import type { GetTracingStatus } from '../../application/tracing.ts';

export interface McpUseCases {
  readonly shelterInfo: GetShelterInfo;
  readonly checkPerson: CheckPerson;
  readonly tracingStatus: GetTracingStatus;
}

const json = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });
const refusal = (error: string) => ({ ...json({ error }), isError: true });

/**
 * A read-only MCP server for agents outside the browser (ADR 0018): the same three public reads as
 * the web API, through the same use cases, so the same privacy rules and signatures. Writing (a
 * family's request) stays in the place's own window, never here.
 */
export function mcpServer(name: string, uc: McpUseCases): McpServer {
  const server = new McpServer({ name: `lazo-${name}`, version: '1.0.0' });
  server.registerTool(
    'check_person',
    {
      title: 'May this person be here?',
      description:
        'Ask this place whether the person described may be here. Needs a full given name and surname. Returns an Ed25519-signed answer (verify it against the key at /.well-known/lazo-shelter.json): "possible_match" with reasons and short-lived references, or "no_confirmed_match". It never names anyone and never says someone is here: staff ask the person first. Children and people who chose to be asked first look like nobody.',
      inputSchema: {
        givenNames: z.string().min(1).max(60),
        firstSurname: z.string().min(1).max(40).optional(),
        secondSurname: z.string().min(1).max(40).optional(),
        ageYears: z.int().min(0).max(120).optional(),
        sex: z.enum(['female', 'male']).optional(),
        hometown: z.string().min(1).max(60).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      const query = {
        givenNames: args.givenNames,
        firstSurname: args.firstSurname,
        secondSurname: args.secondSurname,
        age: args.ageYears === undefined ? undefined : { years: args.ageYears },
        sex: args.sex,
        hometown: args.hometown,
      };
      const answer = await uc.checkPerson.execute(query);
      return answer.ok ? json(answer.value) : refusal(answer.error);
    },
  );
  server.registerTool(
    'get_shelter_info',
    {
      title: 'Public facts',
      description:
        "This place's public facts: address, hours, services, what it needs today and what not to bring.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => json(uc.shelterInfo.execute()),
  );
  server.registerTool(
    'request_status',
    {
      title: 'A request, by its code',
      description:
        "The state of a family's request, by the private tracing code the family was given (LZ-XXXX-XXXX): waiting, reply, safe or closed, signed. Only someone who holds the code can ask.",
      inputSchema: { code: z.string().min(8).max(20) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      const status = await uc.tracingStatus.execute(args.code);
      return status.ok ? json(status.value) : refusal(status.error);
    },
  );
  return server;
}

/** Stateless Streamable HTTP: a new server per request, JSON answers, no sessions to keep. */
export function mcpHandler(name: string, uc: McpUseCases) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const server = mcpServer(name, uc);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      next(error);
    }
  };
}
