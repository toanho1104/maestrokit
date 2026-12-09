import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { versionMismatchLine } from '@maestrokit/core/version-check.js';
import { makeTempDir, removeDir, writeText } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

// The version check run before the helper commands: compares `.maestrokit/install.json` `packageVersion`
// with the running CLI's version and returns the warning line, or null. Never throws.

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

async function projectDir(): Promise<string> {
  const dir = await makeTempDir('mk-vcheck-');
  cleanup.push(dir);
  return dir;
}

const recordPath = (dir: string): string => path.join(dir, '.maestrokit', 'install.json');

async function projectWithRecordText(text: string): Promise<string> {
  const dir = await projectDir();
  await writeText(recordPath(dir), text);
  return dir;
}

/** A valid install record with `packageVersion`. */
function recordJson(packageVersion: string): string {
  return `${JSON.stringify(
    {
      recordVersion: 1,
      packageVersion,
      installedAt: '2026-01-02T03:04:05.000Z',
      stack: null,
      files: [],
      excludeEntries: null,
      agents: ['claude'],
    },
    null,
    2,
  )}\n`;
}

const newerCliLine = (cli: string, rec: string): string =>
  `⚠ maestrokit ${cli} runs here; this project was set up with ${rec} — run npx maestrokit@${cli} update`;
const olderCliLine = (cli: string, rec: string): string =>
  `⚠ maestrokit ${cli} runs here, older than this project (${rec}) — probably a global or cached copy: run npx maestrokit@${rec} …, or update that copy`;

describe('versionMismatchLine', () => {
  it('AC2: CLI newer than the recorded version → the update line', async () => {
    const dir = await projectWithRecordText(recordJson('0.1.0-beta.1'));
    await expect(versionMismatchLine(dir, '0.1.0-beta.2', maestrokit.name)).resolves.toBe(newerCliLine('0.1.0-beta.2', '0.1.0-beta.1'));
  });

  it('AC2: a recorded version that is not semver counts as different and gets the update line', async () => {
    const dir = await projectWithRecordText(recordJson('not-a-version'));
    await expect(versionMismatchLine(dir, '0.1.0-beta.2', maestrokit.name)).resolves.toBe(newerCliLine('0.1.0-beta.2', 'not-a-version'));
  });

  it('AC3: CLI older than the recorded version → the "older than this project" line', async () => {
    const dir = await projectWithRecordText(recordJson('0.2.0'));
    await expect(versionMismatchLine(dir, '0.1.0-beta.2', maestrokit.name)).resolves.toBe(olderCliLine('0.1.0-beta.2', '0.2.0'));
  });

  it('AC3: compares prereleases by semver (beta.2 runs, project set up with beta.10)', async () => {
    const dir = await projectWithRecordText(recordJson('0.1.0-beta.10'));
    await expect(versionMismatchLine(dir, '0.1.0-beta.2', maestrokit.name)).resolves.toBe(olderCliLine('0.1.0-beta.2', '0.1.0-beta.10'));
  });

  it.each([
    ['the same version', async (): Promise<string> => projectWithRecordText(recordJson('0.1.0-beta.2'))],
    ['no .maestrokit/install.json', async (): Promise<string> => projectDir()],
    ['install.json that is not JSON', async (): Promise<string> => projectWithRecordText('{ not json')],
    ['install.json without a string packageVersion', async (): Promise<string> => projectWithRecordText('{ "recordVersion": 1, "packageVersion": 3 }\n')],
    [
      'an unreadable install.json (a folder)',
      async (): Promise<string> => {
        const dir = await projectDir();
        await mkdir(recordPath(dir), { recursive: true });
        return dir;
      },
    ],
  ])('AC4: %s → null, no throw', async (_label, arrange) => {
    const dir = await arrange();
    await expect(versionMismatchLine(dir, '0.1.0-beta.2', maestrokit.name)).resolves.toBeNull();
  });
});
