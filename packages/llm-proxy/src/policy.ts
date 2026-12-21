/**
 * What the site agrees to pay for. The browser runtime sends an OpenAI Chat Completions body; the
 * proxy keeps only the fields a chat needs and imposes the site's model, effort and token cap, so
 * a visitor (or a script) cannot pick an expensive model or ask for a novel.
 */
export interface Policy {
  /** The one model the site pays for, whatever the request names. */
  readonly model: string;
  /** Hard cap on output tokens per call (reasoning included). */
  readonly maxCompletionTokens: number;
  /** For reasoning models such as Muse: "low" keeps tool-calling turns fast and cheap. */
  readonly reasoningEffort?: 'low' | 'medium' | 'high' | undefined;
  readonly maxMessages: number;
  readonly maxTools: number;
}

export const DEFAULT_POLICY: Omit<Policy, 'model'> = {
  maxCompletionTokens: 2048,
  reasoningEffort: 'low',
  maxMessages: 80,
  maxTools: 40,
};

const KEPT_FIELDS = [
  'messages',
  'tools',
  'tool_choice',
  'stream',
  'stream_options',
  'temperature',
  'top_p',
  'parallel_tool_calls',
];

export type Prepared =
  | { readonly ok: true; readonly body: Record<string, unknown> }
  | { readonly ok: false; readonly reason: string };

export function prepareCompletion(input: unknown, policy: Policy): Prepared {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, reason: 'The request is not a chat completion.' };
  }
  const request = input as Record<string, unknown>;
  const messages = request['messages'];
  if (!Array.isArray(messages) || messages.length === 0)
    return { ok: false, reason: 'The request has no messages.' };
  if (messages.length > policy.maxMessages) {
    return { ok: false, reason: 'This conversation is too long for the free allowance. Start a new chat.' };
  }
  const tools = request['tools'];
  if (tools !== undefined && (!Array.isArray(tools) || tools.length > policy.maxTools)) {
    return { ok: false, reason: 'Too many tools in one request.' };
  }

  const body: Record<string, unknown> = {};
  for (const field of KEPT_FIELDS) if (request[field] !== undefined) body[field] = request[field];
  body['model'] = policy.model;
  const asked = [request['max_completion_tokens'], request['max_tokens']].find((v) => typeof v === 'number');
  body['max_completion_tokens'] = Math.min(
    typeof asked === 'number' && asked > 0 ? asked : policy.maxCompletionTokens,
    policy.maxCompletionTokens,
  );
  if (policy.reasoningEffort !== undefined) body['reasoning_effort'] = policy.reasoningEffort;
  return { ok: true, body };
}
