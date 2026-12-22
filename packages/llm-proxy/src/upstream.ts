/**
 * What a provider's refusal means (ADR 0017). A provider says 429 both when one site sends too
 * fast and when the account's spend limit is reached: the first passes in a minute, the second
 * lasts until someone raises the limit. Visitors and operators must be told which.
 */
export type UpstreamState = 'ok' | 'quota' | 'busy' | 'down';

export async function classifyFailure(response: Response): Promise<Exclude<UpstreamState, 'ok'>> {
  if (response.status === 402) return 'quota';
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
    // An exhausted account lasts: say it in the log, once every ten minutes, not once per visitor.
    if (state === 'quota' && this.now() - this.warnedAt > 10 * 60_000) {
      this.warnedAt = this.now();
      this.log(
        `${this.name}: the provider refused for quota (spend limit reached). Raise the limit or set another key.`,
      );
    }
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
