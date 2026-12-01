// Conventional Commits per RL-03. Scopes warn instead of fail: the history already uses `dev`,
// and a new area should not block a commit before the list is updated.
const SCOPES = [
  'cli',
  'analyzer',
  'knowledge',
  'checks',
  'adapters',
  'rules',
  'commands',
  'agents',
  'skills',
  'tech',
  'docs',
  'deps',
  'release',
  'dev',
];

export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'header-max-length': [2, 'always', 72],
    'scope-enum': [1, 'always', SCOPES],
  },
};
