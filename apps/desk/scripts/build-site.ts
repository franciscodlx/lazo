/**
 * Builds the family desk into dist/site/ (or $SITE_DIR) from a directory source
 * (directory/<name>.json: origins, networks, names): pages and scripts (esbuild), the runtime
 * unchanged, the agent network with one partner tool per place, and the manifest with those
 * origins in allowed_peers; then the challenge's build_network.mjs writes and checks the published
 * agent files. Keys are not needed here: the server publishes the pinned directory (ADR 0011).
 *
 *   pnpm --filter @lazo/desk build:site [--directory local]
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { DirectorySourceSchema } from '../src/directory.ts';

const appRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(appRoot, '../..');
const skillDir = join(repoRoot, 'vendor/agentic-web/skills/agentify-website');
const siteDir = join(appRoot, 'site');
const args = process.argv.slice(2);
const name = args.includes('--directory') ? (args[args.indexOf('--directory') + 1] ?? 'local') : 'local';

const directory = DirectorySourceSchema.parse(
  JSON.parse(readFileSync(join(appRoot, 'directory', `${name}.json`), 'utf8')),
);
const out = resolve(process.env['SITE_DIR'] ?? join(appRoot, 'dist/site'));
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'bridge'), { recursive: true });

for (const file of readdirSync(join(siteDir, 'static')))
  cpSync(join(siteDir, 'static', file), join(out, file));

await build({
  entryPoints: {
    page: join(siteDir, 'src/page.ts'),
    open: join(siteDir, 'src/open.ts'),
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

const networks = directory.places.map((place) => `${place.origin}/${place.network}`);
const json = (value: unknown) => JSON.stringify(value);
const guidance = readFileSync(join(repoRoot, 'docs/guidance/family-guide.txt'), 'utf8').trim();
const hocon = readFileSync(join(siteDir, 'network.hocon.tpl'), 'utf8')
  .replace('{{LINK_LABELS}}', json(Object.fromEntries(directory.places.map((p, i) => [networks[i], p.name]))))
  .replace(
    '{{FRONT_TOOLS}}',
    json([
      'website_list_places',
      'website_search_places',
      'website_remember_request',
      'website_my_requests',
      'lazo_guide',
      ...networks,
    ]),
  )
  .replace('{{GUIDANCE}}', guidance)
  .replace(
    '{{PARTNER_LINES}}',
    directory.places
      .map(
        (p) => `- To leave a request at ${p.name}, or to ask it about its needs and hours, ask ${p.network}.`,
      )
      .join('\n'),
  );
writeFileSync(join(out, 'lazo_desk.hocon'), hocon);
writeFileSync(
  join(out, 'agent-manifest.json'),
  readFileSync(join(siteDir, 'agent-manifest.tpl.json'), 'utf8').replace(
    '{{ALLOWED_PEERS}}',
    json(directory.places.map((p) => p.origin)),
  ),
);
writeFileSync(
  join(out, 'links.json'),
  JSON.stringify({ version: 1, networks: { lazo_desk: {} } }, null, 2) + '\n',
);

execFileSync(
  process.execPath,
  [
    join(skillDir, 'scripts/build_network.mjs'),
    join(out, 'lazo_desk.hocon'),
    '--manifest',
    join(out, 'agent-manifest.json'),
  ],
  {
    stdio: 'inherit',
  },
);
console.log(
  `Built the family desk (directory "${directory.name}", ${directory.places.length} places) → ${out}`,
);
