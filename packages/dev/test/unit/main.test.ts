import { PassThrough } from 'node:stream';
import { CommanderError } from 'commander';
import { describe, expect, it } from 'vitest';
import { MaestroError } from '@maestrokit/core/errors.js';
import type { Io } from '@maestrokit/core/lib/output.js';
import { reportError } from '@maestrokit/core/main.js';
import { main } from '../../src/main.js';

function testIo(): { io: Io; out: () => string; err: () => string } {
  const collect = (stream: PassThrough): (() => string) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    return () => Buffer.concat(chunks).toString('utf8');
  };
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const io: Io = { stdout, stderr, stdin: new PassThrough(), env: {}, cwd: process.cwd() };
  return { io, out: collect(stdout), err: collect(stderr) };
}

const signal = new AbortController().signal;

describe('main', () => {
  it('prints help on stderr only and exits 2 when no command is given', async () => {
    const t = testIo();
    expect(await main([], t.io, signal)).toBe(2);
    expect(t.out()).toBe('');
    expect(t.err()).toMatch(/Usage: maestrokit/);
  });

  it('prints help on stdout and exits 0 for --help', async () => {
    const t = testIo();
    expect(await main(['--help'], t.io, signal)).toBe(0);
    expect(t.out()).toMatch(/Usage: maestrokit/);
    expect(t.err()).toBe('');
  });

  it('exits 2 and points to --help for an unknown option', async () => {
    const t = testIo();
    expect(await main(['--bogus'], t.io, signal)).toBe(2);
    expect(t.err()).toContain('--bogus');
    expect(t.err()).toContain('See maestrokit --help');
  });
});

describe('reportError', () => {
  it('maps commander help and version exits to 0 and other commander errors to 2', () => {
    const t = testIo();
    expect(reportError(new CommanderError(0, 'commander.helpDisplayed', ''), t.io, null, 'maestrokit')).toBe(0);
    expect(reportError(new CommanderError(0, 'commander.version', ''), t.io, null, 'maestrokit')).toBe(0);
    expect(reportError(new CommanderError(1, 'commander.unknownCommand', ''), t.io, null, 'maestrokit')).toBe(2);
    expect(reportError(new CommanderError(1, 'commander.help', ''), t.io, null, 'maestrokit')).toBe(2);
    expect(t.err()).toBe('');
  });

  it('prints a MaestroError as message, indented paths and hint, without a stack, exit 1', () => {
    const t = testIo();
    const error = new MaestroError('PATH_COLLISION', 'These paths already exist:', {
      paths: ['.claude/skills/zustand/'],
      hint: 'Rename or remove them.',
    });
    expect(reportError(error, t.io, 'https://bugs', 'maestrokit')).toBe(1);
    expect(t.err()).toBe('✖ These paths already exist:\n  .claude/skills/zustand/\n  Rename or remove them.\n');
  });

  it('prints the stack and the bug report url for an unexpected error, exit 1', () => {
    const t = testIo();
    expect(reportError(new TypeError('boom'), t.io, 'https://bugs', 'maestrokit')).toBe(1);
    expect(t.err()).toContain('TypeError: boom');
    expect(t.err()).toContain('This is a bug in maestrokit. Please report it at https://bugs.');
  });
});
