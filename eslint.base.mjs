// @ts-check
import eslint from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

/** Shared lint rules. Each package adds its own layer boundaries on top. */
export const base = (/** @type {string} */ tsconfigRootDir) =>
  tseslint.config(
    { ignores: ['dist/**', 'coverage/**', 'node_modules/**', '.data/**'] },
    eslint.configs.recommended,
    ...tseslint.configs.strictTypeChecked,
    ...tseslint.configs.stylisticTypeChecked,
    {
      languageOptions: { parserOptions: { project: ['./tsconfig.json'], tsconfigRootDir } },
      rules: {
        '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
        '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
        '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
        '@typescript-eslint/switch-exhaustiveness-check': 'error',
        'no-console': 'error',
        eqeqeq: ['error', 'always'],
      },
    },
    {
      files: ['test/**/*.ts'],
      rules: {
        '@typescript-eslint/no-non-null-assertion': 'off',
        '@typescript-eslint/no-unsafe-member-access': 'off',
        '@typescript-eslint/no-unsafe-assignment': 'off',
        '@typescript-eslint/no-unsafe-argument': 'off',
      },
    },
    { files: ['**/*.mjs'], ...tseslint.configs.disableTypeChecked },
    prettier,
  );

/** Forbids imports from the given layers (Clean Architecture: dependencies point inwards). */
export const layerRule = (/** @type {string[]} */ forbidden, /** @type {string} */ message) => ({
  'no-restricted-imports': [
    'error',
    { patterns: forbidden.map((layer) => ({ group: [`**/${layer}/**`, `../${layer}/*`], message })) },
  ],
});
