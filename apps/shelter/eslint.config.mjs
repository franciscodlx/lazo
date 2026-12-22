// @ts-check
import { base, layerRule } from '../../eslint.base.mjs';

/**
 * Clean Architecture boundaries. Dependencies point inwards only:
 *   main → presentation → application → domain
 *   main → infrastructure → application/domain
 */
export default [
  ...base(import.meta.dirname),
  {
    files: ['src/domain/**/*.ts'],
    rules: layerRule(
      ['application', 'infrastructure', 'presentation', 'main'],
      'domain depends on no other layer.',
    ),
  },
  {
    files: ['src/application/**/*.ts'],
    rules: layerRule(
      ['infrastructure', 'presentation', 'main'],
      'application depends only on domain and its ports.',
    ),
  },
  {
    files: ['src/presentation/**/*.ts'],
    rules: layerRule(['infrastructure', 'main'], 'presentation talks to application, not to infrastructure.'),
  },
  {
    files: ['src/infrastructure/**/*.ts'],
    rules: layerRule(
      ['presentation', 'main'],
      'infrastructure implements ports; it does not know about HTTP.',
    ),
  },
  { files: ['src/main/**/*.ts', 'scripts/**/*.ts', 'evals/**/*.ts'], rules: { 'no-console': 'off' } },
];
