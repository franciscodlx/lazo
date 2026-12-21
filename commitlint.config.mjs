// Conventional Commits, in English (submission materials must be in English).
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      1,
      'always',
      ['match', 'protocol', 'shelter', 'desk', 'site', 'agent', 'muse', 'e2e', 'infra', 'docs', 'ci', 'deps'],
    ],
    'header-max-length': [2, 'always', 100],
  },
};
