import express from 'express';

/** The public agent files other sites' browsers read (spec 3.3): CORS for everyone. */
const PUBLIC_AGENT_FILE =
  /^\/(agent-manifest\.json|links\.json|agent-mcp\.json|directory\.json|[a-z][a-z0-9_]*\.network\.json|\.well-known\/nsdeploy(-agent)?\.json)$/;

/** Required by the reference runtime for its coded-tool sandbox (bundle_and_hosting.md). */
export const SANDBOX_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

export interface PagePolicy {
  /** Origins the page fetches from besides its own and https (partner sites in development). */
  readonly connect?: readonly string[];
  /** Origins the page frames: partner sites' action bridges. */
  readonly frames?: readonly string[];
}

/**
 * The page policy (spec 4, "Threat boundary"): no third-party scripts; models are reached over
 * https at the router the visitor picks, so connect-src allows https. Trusted Types use the
 * runtime's single policy.
 */
export function pageCsp(policy: PagePolicy = {}, frameAncestors = "'self'"): string {
  const connect = ["'self'", 'https:', ...(policy.connect ?? [])].join(' ');
  const frames = ["'self'", ...(policy.frames ?? [])].join(' ');
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    `connect-src ${connect}`,
    `frame-src ${frames}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "require-trusted-types-for 'script'",
    'trusted-types agentify-website',
    `frame-ancestors ${frameAncestors}`,
  ].join('; ');
}

export function serveSite(app: express.Express, siteDir: string, policy: PagePolicy = {}): void {
  const page = pageCsp(policy);
  const bridge = pageCsp(policy, '*');
  app.use(
    express.static(siteDir, {
      dotfiles: 'allow',
      extensions: ['html'],
      index: 'index.html',
      setHeaders(res, filePath) {
        const path = '/' + filePath.slice(siteDir.length).replace(/\\/g, '/').replace(/^\/+/, '');
        if (PUBLIC_AGENT_FILE.test(path)) res.setHeader('Access-Control-Allow-Origin', '*');
        if (path === '/runtime/sandbox-worker.js') {
          res.setHeader('Content-Security-Policy', SANDBOX_CSP);
        } else if (path.endsWith('.html')) {
          // The bridge is framed by other agentic sites; every other page only by itself.
          res.setHeader('Content-Security-Policy', path.startsWith('/bridge/') ? bridge : page);
        }
        if (path.endsWith('.html') || path.endsWith('.json')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
}
export * from './agentfacts.ts';
