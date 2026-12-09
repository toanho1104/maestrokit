import { describe, expect, it } from 'vitest';
import { isInteractive, useColor } from '@maestrokit/core/lib/output.js';
import { createTestIo } from '../helpers/io.js';

describe('output (CX-03, BR12)', () => {
  it.each([
    [true, {}, true],
    [true, { NO_COLOR: '1' }, false],
    [true, { TERM: 'dumb' }, false],
    [false, {}, false],
  ])('TC-O1: useColor(stdout TTY=%s, env=%j) = %s', (stdoutTTY, env, expected) => {
    const { io } = createTestIo('/', { stdoutTTY, env: { NO_COLOR: undefined, TERM: 'xterm-256color', ...env } });
    expect(useColor(io)).toBe(expected);
  });

  it.each([
    [true, true, true],
    [true, false, false],
    [false, true, false],
    [false, false, false],
  ])('TC-O2: isInteractive(stdin TTY=%s, stdout TTY=%s) = %s', (stdinTTY, stdoutTTY, expected) => {
    const { io } = createTestIo('/', { stdinTTY, stdoutTTY });
    expect(isInteractive(io)).toBe(expected);
  });
});
