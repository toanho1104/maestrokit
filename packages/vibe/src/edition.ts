import type { Edition } from '@maestrokit/core/edition.js';

/** The `maestrokit-vibe` edition: Claude Code only; a chat flow, so no command to type. */
export const vibe: Edition = {
  name: 'maestrokit-vibe',
  startCommand: null,
  learnCommand: null,
  agents: ['claude'],
  flowTools: true,
  gitInit: true,
};
