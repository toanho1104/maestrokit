import { readFile } from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';
import { RECORD_PATH } from './install-set.js';

/** The version a project was set up with (`.maestrokit/install.json`), or null when it cannot be read. */
async function recordedVersion(projectDir: string): Promise<string | null> {
  try {
    const data: unknown = JSON.parse(await readFile(path.join(projectDir, ...RECORD_PATH.split('/')), 'utf8'));
    const version = (data as { packageVersion?: unknown } | null)?.packageVersion;
    return typeof version === 'string' && version !== '' ? version : null;
  } catch {
    return null;
  }
}

/**
 * One warning line when the running edition is not the version the project was set up with
 * (`npx <name>` runs whatever copy it finds first: local, global or cached); null otherwise. Never throws.
 */
export async function versionMismatchLine(projectDir: string, cliVersion: string, name: string): Promise<string | null> {
  const recorded = await recordedVersion(projectDir);
  if (recorded === null || recorded === cliVersion) return null;
  if (semver.valid(recorded) !== null && semver.valid(cliVersion) !== null && semver.lt(cliVersion, recorded)) {
    return `⚠ ${name} ${cliVersion} runs here, older than this project (${recorded}) — probably a global or cached copy: run npx ${name}@${recorded} …, or update that copy`;
  }
  return `⚠ ${name} ${cliVersion} runs here; this project was set up with ${recorded} — run npx ${name}@${cliVersion} update`;
}
