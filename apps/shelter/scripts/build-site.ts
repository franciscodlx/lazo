/**
 * Builds one shelter's published site into dist/sites/<id>/:
 *   static pages and styles (filled in from shelters/<id>.json)
 *   page, actions, bridge and staff scripts (esbuild, shared chunks so page and actions share state)
 *   runtime/ copied unchanged from the challenge's agentify-website skill
 *   <network>.hocon + agent-manifest.json, then the skill's build_network.mjs writes the network
 *   file, the bridge page and the discovery files, and checks them.
 *
 *   pnpm --filter @lazo/shelter build:site [--shelter albergue-norte | --all]
 *   LAZO_DESK_ORIGINS=https://lazo.example  → origins allowed to open leave_request's window.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build, type Metafile } from 'esbuild';
import { listShelterIds, loadShelterConfig, type ShelterConfig } from '../src/infrastructure/config.ts';

const appRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(appRoot, '../..');
const skillDir = join(repoRoot, 'vendor/agentic-web/skills/agentify-website');
const siteDir = join(appRoot, 'site');

const KIND_WORD = { shelter: 'shelter', hospital: 'hospital', field_post: 'field post' } as const;
const KIND_LABEL = { shelter: 'Shelter', hospital: 'Hospital', field_post: 'Field post' } as const;

export function deskOrigins(): string[] {
  return (process.env['LAZO_DESK_ORIGINS'] ?? 'http://localhost:7330')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0)
    .map((origin) => new URL(origin).origin);
}

function render(template: string, config: ShelterConfig): string {
  const values: Record<string, string> = {
    NAME: config.name,
    NETWORK: config.network,
    LOCALITY: config.locality,
    OPERATOR: config.operator,
    THEME: config.theme,
    KIND: KIND_LABEL[config.kind],
    KIND_WORD: KIND_WORD[config.kind],
    GUIDANCE: readFileSync(join(repoRoot, 'docs/guidance/family-guide.txt'), 'utf8').trim(),
  };
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (match, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`Unknown placeholder ${match}`);
    return escapeFor(template, value);
  });
}

/** Names go into HTML, JSON and HOCON: none of them may break out of their string. */
function escapeFor(_template: string, value: string): string {
  if (/["\\<>{}]/.test(value))
    throw new Error(`Refusing a value with markup or quotes: ${value.slice(0, 60)}`);
  return value;
}

/** staff.js and every chunk it imports, transitively, as paths relative to the site root. */
function consoleFiles(metafile: Metafile, out: string): string[] {
  const relative = (path: string) =>
    path.slice(path.indexOf(out.split('/').pop() ?? '') + (out.split('/').pop() ?? '').length + 1);
  const seen = new Set<string>();
  const visit = (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    for (const imported of metafile.outputs[path]?.imports ?? [])
      if (imported.kind === 'import-statement') visit(imported.path);
  };
  const entry = Object.keys(metafile.outputs).find((path) => path.endsWith('/staff.js'));
  if (entry !== undefined) visit(entry);
  return [...seen].map(relative);
}

export async function buildSite(id: string): Promise<string> {
  const config = loadShelterConfig(join(appRoot, 'shelters', `${id}.json`));
  const out = join(resolve(process.env['SITES_DIR'] ?? join(appRoot, 'dist/sites')), id);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'bridge'), { recursive: true });

  for (const file of readdirSync(join(siteDir, 'static'))) {
    const text = readFileSync(join(siteDir, 'static', file), 'utf8');
    writeFileSync(join(out, file), /\.(html|css|webmanifest)$/.test(file) ? render(text, config) : text);
  }

  const pages = await build({
    metafile: true,
    entryPoints: {
      page: join(siteDir, 'src/page.ts'),
      site: join(siteDir, 'src/site.ts'),
      'site-actions': join(siteDir, 'src/site-actions.ts'),
      staff: join(siteDir, 'src/staff.ts'),
      'bridge/bridge-actions': join(siteDir, 'src/bridge/bridge-actions.ts'),
    },
    outdir: out,
    bundle: true,
    splitting: true,
    format: 'esm',
    target: 'es2022',
    chunkNames: 'chunks/[name]-[hash]',
    define: { __LAZO_DESK_ORIGINS__: JSON.stringify(deskOrigins()) },
    legalComments: 'none',
    minify: true,
    logLevel: 'warning',
  });

  await build({
    entryPoints: { sw: join(siteDir, 'src/sw.ts') },
    outdir: out,
    bundle: true,
    format: 'iife',
    target: 'es2022',
    define: {
      __LAZO_BUILD__: JSON.stringify(String(Date.now())),
      // Everything the console needs to open offline: its page, script and the chunks it imports.
      __LAZO_SHELL__: JSON.stringify([
        'staff',
        'staff.webmanifest',
        'styles.css',
        'favicon.svg',
        ...consoleFiles(pages.metafile, out),
      ]),
    },
    legalComments: 'none',
    minify: true,
    logLevel: 'warning',
  });
  cpSync(join(skillDir, 'runtime'), join(out, 'runtime'), { recursive: true });
  writeFileSync(
    join(out, `${config.network}.hocon`),
    render(readFileSync(join(siteDir, 'network.hocon.tpl'), 'utf8'), config),
  );
  writeFileSync(
    join(out, 'agent-manifest.json'),
    render(readFileSync(join(siteDir, 'agent-manifest.tpl.json'), 'utf8'), config),
  );
  writeFileSync(
    join(out, 'links.json'),
    JSON.stringify({ version: 1, networks: { [config.network]: {} } }, null, 2) + '\n',
  );

  execFileSync(
    process.execPath,
    [
      join(skillDir, 'scripts/build_network.mjs'),
      join(out, `${config.network}.hocon`),
      '--manifest',
      join(out, 'agent-manifest.json'),
    ],
    { stdio: 'inherit' },
  );
  return out;
}

const args = process.argv.slice(2);
const all = args.includes('--all');
const shelterArg = args[args.indexOf('--shelter') + 1];
const ids = all
  ? listShelterIds(join(appRoot, 'shelters'))
  : [args.includes('--shelter') && shelterArg !== undefined ? shelterArg : 'albergue-norte'];
for (const id of ids) {
  const out = await buildSite(id);
  console.log(`Built ${id} → ${out}`);
}
