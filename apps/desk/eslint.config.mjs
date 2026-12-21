// @ts-check
import { base } from '../../eslint.base.mjs';

export default [
  ...base(import.meta.dirname),
  { files: ['src/server.ts', 'scripts/**/*.ts'], rules: { 'no-console': 'off' } },
];
