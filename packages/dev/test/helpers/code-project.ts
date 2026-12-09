import { cp, mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';
import { repoPath } from './repo-root.js';
import { makeTempDir, REPO_ROOT, writeText } from './temp.js';

/** fixtures/code/: a small Expo-style tree with the `@/` alias and a barrel (code map). */
export const CODE_FIXTURE = path.join(REPO_ROOT, 'fixtures', 'code');

/** Every source file of fixtures/code/ (BR2 default glob), sorted. */
export const CODE_FIXTURE_SOURCES: readonly string[] = [
  'app.config.ts',
  'babel.config.js',
  'src/app/_layout.tsx',
  'src/components/Button.tsx',
  'src/components/card.tsx',
  'src/features/auth/auth-types.ts',
  'src/features/auth/index.ts',
  'src/features/auth/screens/login-screen.tsx',
  'src/features/auth/use-auth.ts',
  'src/features/profile/screens/profile-screen.tsx',
  'src/features/settings/settings-screen.tsx',
  'src/lib/api.ts',
  'src/lib/storage.js',
  'src/utils/format.ts',
];

export interface CodeProject {
  /** temp root (remove in afterEach) */
  readonly root: string;
  /** project folder (cwd) */
  readonly dir: string;
  abs(rel: string): string;
  write(rel: string, text: string): Promise<void>;
}

/**
 * Copies fixtures/code/ into a new temp dir. `typescript: true` links this repo's
 * node_modules/typescript into the project, so the `typescript` reader is used (BR1);
 * otherwise the project has no typescript and the `regex` reader is used.
 */
export async function setupCodeProject(o: { typescript?: boolean } = {}): Promise<CodeProject> {
  const root = await makeTempDir('mk-code-');
  const dir = path.join(root, 'project');
  await mkdir(dir, { recursive: true });
  await cp(CODE_FIXTURE, dir, { recursive: true });
  if (o.typescript === true) {
    await mkdir(path.join(dir, 'node_modules'), { recursive: true });
    await symlink(repoPath('node_modules/typescript'), path.join(dir, 'node_modules', 'typescript'), 'junction');
  }
  const abs = (rel: string): string => path.join(dir, ...rel.split('/'));
  return { root, dir, abs, write: (rel, text) => writeText(abs(rel), text) };
}

/** Shape of `<knowledge>/map/files.json`, as far as the tests rely on it. */
export interface MapFile {
  version: number;
  reader?: string;
  files: {
    path: string;
    sha: string;
    reader?: string;
    exports: { name: string; kind: string; from?: string }[];
    imports: { specifier: string; names: string[]; resolved: string | null }[];
  }[];
}

/** The rows of shared/mk-plan/references/structure-expo.md, as a `structure.md` (AC5: "a structure.md for Expo"). */
export function structureFromTemplate(template: string): string {
  const rows = template.replace(/\r\n/g, '\n').split('\n').filter((l) => l.startsWith('|'));
  return ['# Structure — where files go', '', ...rows, ''].join('\n');
}
