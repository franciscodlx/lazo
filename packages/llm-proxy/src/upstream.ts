/**
 * What a provider's refusal means (ADR 0017). A provider says 429 both when one site sends too
 * fast and when the account's spend limit is reached: the first passes in a minute, the second
 * lasts until someone raises the limit. Visitors and operators must be told which.
 */
export type UpstreamState = 'ok' | 'quota' | 'key' | 'busy' | 'down';

/**
 * How long a provider that refused for a reason that lasts (a spent account, a rejected key) is
 * skipped when there is a fallback (ADR 0021): visitors go straight to the second provider instead
 * of waiting for a refusal on every message. After that, one message tries the first again.
 */
export const REST_MS = 10 * 60_000;

export async function classifyFailure(response: Response): Promise<Exclude<UpstreamState, 'ok'>> {
  if (response.status === 402) return 'quota';
  // The site's key was refused: it will not fix itself, and the operator must hear it.
  if (response.status === 401 || response.status === 403) return 'key';
  if (response.status !== 429) return 'down';
  try {
    const body = (await response.json()) as { error?: { type?: unknown; code?: unknown } };
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    const words = `${text(body.error?.type)} ${text(body.error?.code)}`;
    return /quota|spend_limit|billing|credit|payment/i.test(words) ? 'quota' : 'busy';
  } catch {
    return 'busy';
  }
}

/** The last thing the provider said, for /status and the server log. Never the provider's body. */
export class UpstreamHealth {
  private state: UpstreamState | 'unknown' = 'unknown';
  private at: Date | undefined;
  private warnedAt = 0;

  constructor(
    private readonly name: string,
    private readonly log: (line: string) => void,
    private readonly now: () => number = Date.now,
  ) {}

  record(state: UpstreamState): void {
    this.state = state;
    this.at = new Date(this.now());
    // An exhausted account or a refused key lasts: say it in the log once every ten minutes, not once per visitor.
    if ((state === 'quota' || state === 'key') && this.now() - this.warnedAt > 10 * 60_000) {
      this.warnedAt = this.now();
      this.log(
        state === 'quota'
          ? `${this.name}: the provider refused for quota (spend limit reached). Raise the limit or set another key.`
          : `${this.name}: the provider refused the site's key (401/403). Check the key in the server's environment.`,
      );
    }
  }

  /** Whether the last refusal lasts (quota, key) and is recent: then a fallback goes first. */
  resting(): boolean {
    return (
      (this.state === 'quota' || this.state === 'key') &&
      this.at !== undefined &&
      this.now() - this.at.getTime() < REST_MS
    );
  }

  /** When the first provider will be tried again, while it rests. */
  restingUntil(): string | undefined {
    return this.resting() && this.at !== undefined
      ? new Date(this.at.getTime() + REST_MS).toISOString()
      : undefined;
  }

  snapshot(): { upstream: UpstreamState | 'unknown'; at?: string } {
    return this.at === undefined
      ? { upstream: this.state }
      : { upstream: this.state, at: this.at.toISOString() };
  }
}

/**
 * The fallback provider from the environment (ADR 0017): LLM_FALLBACK_BASE_URL, LLM_FALLBACK_API_KEY
 * and LLM_FALLBACK_MODEL, all three or none.
 */
export function fallbackFromEnv(
  env: NodeJS.ProcessEnv,
): { readonly upstream: string; readonly apiKey: string; readonly model: string } | undefined {
  const upstream = env['LLM_FALLBACK_BASE_URL'];
  const apiKey = env['LLM_FALLBACK_API_KEY'];
  const model = env['LLM_FALLBACK_MODEL'];
  return upstream && apiKey && model ? { upstream, apiKey, model } : undefined;
}

/**
 * The second provider's speech model for visitor voice (ADR 0021): LLM_FALLBACK_TRANSCRIBE_MODEL,
 * or Otari's qwen3-asr-1.7b when the fallback router is Otari's. Undefined otherwise.
 */
export function voiceFallbackFromEnv(
  env: NodeJS.ProcessEnv,
): { readonly upstream: string; readonly apiKey: string; readonly model: string } | undefined {
  const upstream = env['LLM_FALLBACK_BASE_URL'];
  const apiKey = env['LLM_FALLBACK_API_KEY'];
  if (!upstream || !apiKey) return undefined;
  const otari = /(^|\.)otari\.ai$/.test(new URL(upstream).hostname);
  const model = env['LLM_FALLBACK_TRANSCRIBE_MODEL'] ?? (otari ? 'alibaba/qwen3-asr-1.7b' : undefined);
  return model === undefined ? undefined : { upstream, apiKey, model };
}
