import type { Edition } from '@maestrokit/core/edition.js';

/** The `maestrokit` edition: the package users install with `npx maestrokit`. */
export const maestrokit: Edition = {
  name: 'maestrokit',
  startCommand: 'mk-feat',
  learnCommand: 'mk-learn',
  agents: ['claude', 'codex', 'antigravity', 'cursor'],
  flowTools: false,
  flows: { tester: ['mk-feat', 'mk-fix'], rules: ['mk-feat-fast', 'mk-fix-fast'] },
};
