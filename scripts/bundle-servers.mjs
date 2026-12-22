// Bundles the servers and their tools for the production image (one file each, Node ESM).
// better-sqlite3 is native: it stays outside the bundle and is installed in the image.
//   node scripts/bundle-servers.mjs <out-dir>
import { build } from 'esbuild';

const out = process.argv[2] ?? 'dist/server';
await build({
  entryPoints: {
    shelter: 'apps/shelter/src/main/server.ts',
    desk: 'apps/desk/src/server.ts',
    portal: 'apps/portal/src/server.ts',
    pin: 'apps/desk/scripts/pin.ts',
    seed: 'apps/shelter/scripts/seed.ts',
    'rotate-key': 'apps/shelter/scripts/rotate-key.ts',
    revoke: 'apps/desk/scripts/revoke.ts',
  },
  outdir: out,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  external: ['better-sqlite3'],
  // Express and friends are CommonJS: give the bundle a real require for Node built-ins.
  banner: {
    js: "import { createRequire as __lazoRequire } from 'node:module'; const require = __lazoRequire(import.meta.url);",
  },
  logLevel: 'warning',
});
console.log(`Bundled servers into ${out}`);
