import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { Edition } from './edition.js';
import { MaestroError } from './errors.js';

export interface PackageInfo {
  readonly root: string;
  readonly version: string;
  readonly bugsUrl: string;
  readonly edition: Edition;
}

const OwnManifestSchema = z.looseObject({
  name: z.string(),
  version: z.string().min(1),
  bugs: z.union([z.string().min(1), z.looseObject({ url: z.string().min(1) })]),
});

async function readJsonOrNull(file: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return null;
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, '')) as unknown;
  } catch {
    // Not ours to judge: some other package.json on the way up may be broken.
    return null;
  }
}

function hasName(data: unknown, name: string): boolean {
  return typeof data === 'object' && data !== null && 'name' in data && data.name === name;
}

/**
 * Finds the root of the package named `edition.name` by walking up from `fromUrl` (a module URL), so the same code
 * works from dist/ after install and from src/ under vitest.
 */
export async function loadPackageInfo(fromUrl: string | URL, edition: Edition): Promise<PackageInfo> {
  let dir = path.dirname(fileURLToPath(fromUrl));
  for (;;) {
    const data = await readJsonOrNull(path.join(dir, 'package.json'));
    if (hasName(data, edition.name)) {
      const parsed = OwnManifestSchema.safeParse(data);
      if (!parsed.success) {
        throw new MaestroError(
          'PACKAGE_CONTENT_INVALID',
          `The ${edition.name} package is damaged: ${path.join(dir, 'package.json')} is invalid (${parsed.error.issues
            .map((issue) => issue.path.join('.') || issue.message)
            .join(', ')}). Reinstall it.`,
        );
      }
      const { version, bugs } = parsed.data;
      return { root: dir, version, bugsUrl: typeof bugs === 'string' ? bugs : bugs.url, edition };
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new MaestroError(
        'PACKAGE_CONTENT_INVALID',
        `The ${edition.name} package is damaged: its package.json was not found. Reinstall it.`,
      );
    }
    dir = parent;
  }
}
