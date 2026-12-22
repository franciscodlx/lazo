/**
 * Builds the Ayuda CDMX portal into dist/site/ (or $SITE_DIR) from a config (sites/<name>.json):
 * pages and scripts (esbuild), the runtime unchanged, the agent network with one partner tool per
 * approved place, the manifest with those origins in allowed_peers, and portal.json for the page;
 * then the challenge's build_network.mjs writes and checks the published agent files.
 *
 *   pnpm --filter @lazo/portal build:site [--portal local]
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { loadConfig } from '../src/config.ts';

const appRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(appRoot, '../..');
const skillDir = join(repoRoot, 'vendor/agentic-web/skills/agentify-website');
const siteDir = join(appRoot, 'site');
const args = process.argv.slice(2);
const name = args.includes('--portal') ? (args[args.indexOf('--portal') + 1] ?? 'local') : 'local';

const config = loadConfig(join(appRoot, 'sites', `${name}.json`));
const out = resolve(process.env['SITE_DIR'] ?? join(appRoot, 'dist/site'));
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'bridge'), { recursive: true });

for (const file of readdirSync(join(siteDir, 'static')))
  cpSync(join(siteDir, 'static', file), join(out, file));

await build({
  entryPoints: {
    page: join(siteDir, 'src/page.ts'),
    site: join(siteDir, 'src/site.ts'),
    'site-actions': join(siteDir, 'src/site-actions.ts'),
    'bridge/bridge-actions': join(siteDir, 'src/bridge/bridge-actions.ts'),
  },
  outdir: out,
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  chunkNames: 'chunks/[name]-[hash]',
  legalComments: 'none',
  minify: true,
  logLevel: 'warning',
});
cpSync(join(skillDir, 'runtime'), join(out, 'runtime'), { recursive: true });

const origin = (url: string) => new URL(url).origin;
const places = config.places.map((p) => ({ ...p, origin: origin(p.origin) }));
const networks = places.map((p) => `${p.origin}/${p.network}`);
const json = (value: unknown) => JSON.stringify(value);
const hocon = readFileSync(join(siteDir, 'network.hocon.tpl'), 'utf8')
  .replace('{{LINK_LABELS}}', json(Object.fromEntries(places.map((p, i) => [networks[i], p.name]))))
  .replace(
    '{{FRONT_TOOLS}}',
    json([
      'website_needs_board',
      'website_where_to_bring',
      'website_list_places',
      'giving_guide',
      ...networks,
    ]),
  )
  .replace('{{GUIDANCE}}', readFileSync(join(repoRoot, 'docs/guidance/giving-guide.txt'), 'utf8').trim())
  .replace('{{DESK_URL}}', `${origin(config.desk.origin)}/`)
  .replace('{{PARTNER_LINES}}', places.map((p) => `- To ask ${p.name} itself, ask ${p.network}.`).join('\n'));
writeFileSync(join(out, 'ayuda_cdmx.hocon'), hocon);
writeFileSync(
  join(out, 'agent-manifest.json'),
  readFileSync(join(siteDir, 'agent-manifest.tpl.json'), 'utf8').replace(
    '{{ALLOWED_PEERS}}',
    json(places.map((p) => p.origin)),
  ),
);
writeFileSync(
  join(out, 'links.json'),
  JSON.stringify({ version: 1, networks: { ayuda_cdmx: {} } }, null, 2) + '\n',
);
writeFileSync(
  join(out, 'portal.json'),
  JSON.stringify(
    { name: config.name, desk: { ...config.desk, origin: origin(config.desk.origin) }, places },
    null,
    2,
  ) + '\n',
);

execFileSync(
  process.execPath,
  [
    join(skillDir, 'scripts/build_network.mjs'),
    join(out, 'ayuda_cdmx.hocon'),
    '--manifest',
    join(out, 'agent-manifest.json'),
  ],
  { stdio: 'inherit' },
);
console.log(`Built ${config.name} (${places.length} approved places) → ${out}`);
