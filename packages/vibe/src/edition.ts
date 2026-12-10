import type { Edition } from '@maestrokit/core/edition.js';

/** The `maestrokit-vibe` edition: Claude Code and Codex; a chat flow, so no command to type. */
export const vibe: Edition = {
  name: 'maestrokit-vibe',
  startCommand: null,
  learnCommand: null,
  agents: ['claude', 'codex'],
  flowTools: true,
  gitInit: true,
};
