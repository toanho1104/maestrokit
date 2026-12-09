import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { parse } from 'yaml';
import { MaestroError } from './errors.js';
import { ProjectManifestSchema, type ProjectManifest } from './schemas/manifest.js';
import { PubspecSchema, type Pubspec } from './schemas/pubspec.js';

export interface ProjectGit {
  /** Absolute path of the exclude file git reads from this folder (worktree-aware). */
  readonly excludePath: string;
  /** This folder relative to the work-tree root, POSIX, '' or ending in '/'. */
  readonly prefix: string;
}

export interface Project {
  readonly manifest: ProjectManifest | null;
  readonly git: ProjectGit | null;
}

async function readManifest(dir: string, name: string): Promise<ProjectManifest | null> {
  let text: string;
  try {
    text = await readFile(path.join(dir, 'package.json'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const invalid = (cause?: unknown): MaestroError =>
    new MaestroError('INVALID_MANIFEST', 'package.json is not valid JSON', {
      hint: `Fix package.json, then run ${name} init again.`,
      cause,
    });
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw invalid(error);
  }
  const parsed = ProjectManifestSchema.safeParse(data);
  if (!parsed.success) throw invalid(parsed.error);
  return parsed.data;
}

async function readGit(dir: string): Promise<ProjectGit | null> {
  // reject: false — no git binary or not a repository both mean "no git".
  const result = await execa('git', ['rev-parse', '--show-prefix', '--git-path', 'info/exclude'], {
    cwd: dir,
    reject: false,
  });
  if (result.failed || result.exitCode !== 0) return null;
  const [prefix = '', gitPath = ''] = result.stdout.split(/\r?\n/);
  if (gitPath.trim() === '') return null;
  return { excludePath: path.resolve(dir, gitPath.trim()), prefix: prefix.trim() };
}

/** Reads what init needs to know about the folder it runs in. */
export async function readProject(dir: string, name: string): Promise<Project> {
  const manifest = await readManifest(dir, name);
  const git = await readGit(dir);
  return { manifest, git };
}

/** Reads `pubspec.yaml` of `dir`; null when there is none. Empty or comment-only → `{}`. */
export async function readPubspec(dir: string, name: string): Promise<Pubspec | null> {
  let text: string;
  try {
    text = await readFile(path.join(dir, 'pubspec.yaml'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const invalid = (cause?: unknown): MaestroError =>
    new MaestroError('INVALID_MANIFEST', 'pubspec.yaml is not valid YAML', {
      hint: `Fix pubspec.yaml, then run ${name} init again.`,
      cause,
    });
  let data: unknown;
  try {
    data = parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw invalid(error);
  }
  if (data === null || data === undefined) return {};
  if (typeof data !== 'object' || Array.isArray(data)) throw invalid();
  const parsed = PubspecSchema.safeParse(data);
  if (!parsed.success) throw invalid(parsed.error);
  return parsed.data;
}
