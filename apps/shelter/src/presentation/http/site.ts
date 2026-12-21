import express from 'express';

/** The public agent files other sites' browsers read (spec 3.3): CORS for everyone. */
const PUBLIC_AGENT_FILE =
  /^\/(agent-manifest\.json|links\.json|agent-mcp\.json|[a-z][a-z0-9_]*\.network\.json|\.well-known\/nsdeploy(-agent)?\.json)$/;

/** Required by the reference runtime for its coded-tool sandbox (bundle_and_hosting.md). */
const SANDBOX_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

/**
 * The page policy (spec 4, "Threat boundary"): no third-party scripts; models are reached over
 * https at the router the visitor picks, so connect-src allows https. Trusted Types use the
 * runtime's single policy.
 */
export const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self' https:",
  "frame-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "require-trusted-types-for 'script'",
  'trusted-types agentify-website',
].join('; ');

export function serveSite(app: express.Express, siteDir: string): void {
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
          const ancestors = path.startsWith('/bridge/') ? '*' : "'self'";
          res.setHeader('Content-Security-Policy', `${PAGE_CSP}; frame-ancestors ${ancestors}`);
        }
        if (path.endsWith('.html') || path.endsWith('.json')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
}
