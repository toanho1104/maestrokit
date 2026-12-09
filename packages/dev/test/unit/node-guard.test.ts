import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIN_NODE, nodeVersionError } from '@maestrokit/core/node-guard.js';
import { REPO_ROOT } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

describe('node-guard', () => {
  it('TC-G1: the floor is Node 22.12', () => {
    expect(MIN_NODE).toEqual({ major: 22, minor: 12 });
  });

  it.each([
    ['18.19.0'],
    ['20.19.5'],
    ['21.99.0'],
    ['22.11.9'],
    ['22.0.0'],
  ])('TC-G2: rejects Node %s with the BR12 message naming the found version', (version) => {
    expect(nodeVersionError(version, maestrokit.name)).toBe(`maestrokit needs Node.js 22.12 or newer (found v${version})`);
  });

  it.each([['22.12.0'], ['22.23.5'], ['23.0.0'], ['24.11.1'], ['26.0.0']])('TC-G3: accepts Node %s', (version) => {
    expect(nodeVersionError(version, maestrokit.name)).toBeNull();
  });

  it('TC-G4: package.json engines.node mirrors MIN_NODE', async () => {
    const pkg = JSON.parse(await readFile(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { engines?: { node?: string } };
    expect([`>=${MIN_NODE.major}.${MIN_NODE.minor}`, `>=${MIN_NODE.major}.${MIN_NODE.minor}.0`]).toContain(pkg.engines?.node);
  });
});
