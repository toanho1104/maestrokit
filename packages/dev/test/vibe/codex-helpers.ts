import { execa } from 'execa';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { setupProject, type ProjectSetup } from '../helpers/setup.js';
import { makeTempDir } from '../helpers/temp.js';
import { runVibe, type Run } from './helpers.js';

/** Shared bits of the vibe-on-Codex tests. */
export const CODEX_AGENTS = ['mk-developer', 'mk-tester'] as const;
export const HOOKS_REL = '.codex/hooks.json';
export const GUARD_REL = '.maestrokit/hooks/flow-guard.mjs';
export const AGENTS_OPEN = '<!-- >>> maestrokit -->';
export const AGENTS_CLOSE = '<!-- <<< maestrokit -->';

export interface CodexProject {
  readonly s: ProjectSetup;
  readonly dir: string;
  readonly env: Record<string, string>;
  abs(rel: string): string;
  run(args: readonly string[]): Promise<Run>;
}

/** A committed temp git repo (fixture `bare`) with an isolated HOME; `files` are project-relative and committed. */
export async function codexProject(cleanup: string[], files: Record<string, string> = {}): Promise<CodexProject> {
  const s = await setupProject('bare', { files });
  const home = await makeTempDir('mk-home-');
  cleanup.push(s.root, home);
  const env = { HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: s.root };
  return {
    s,
    dir: s.projectDir,
    env,
    abs: (rel) => path.join(s.projectDir, ...rel.split('/')),
    run: (args) => runVibe(args, s.projectDir, env),
  };
}

export const INIT_CODEX = ['init', '--agent', 'codex', '--learn', 'skip'] as const;

export async function readNorm(file: string): Promise<string> {
  return (await readFile(file, 'utf8')).replace(/\r\n/g, '\n');
}

export interface HookCommand {
  type?: string;
  command?: string;
  commandWindows?: string;
  [k: string]: unknown;
}
export interface HooksFile {
  hooks?: Record<string, { matcher?: string; hooks: HookCommand[] }[]>;
  [k: string]: unknown;
}
export const readHooks = async (file: string): Promise<HooksFile> => JSON.parse(await readFile(file, 'utf8')) as HooksFile;
export const hookCommands = (h: HooksFile, event: string): HookCommand[] => (h.hooks?.[event] ?? []).flatMap((e) => e.hooks);
export const isOurs = (c: HookCommand): boolean => (c.command ?? '').includes('.maestrokit/hooks/flow-guard.mjs');
export const ourHooks = (h: HooksFile): HookCommand[] => Object.keys(h.hooks ?? {}).flatMap((ev) => hookCommands(h, ev).filter(isOurs));

/**
 * Minimal strict TOML reader for the agent files: top-level `key = "basic"`, `key = """multi-line basic"""`
 * and literal forms only. Throws on anything else, so a bad escape or a stray quote fails the test.
 */
export function parseAgentToml(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  const text = src.replace(/\r\n/g, '\n');
  let i = 0;
  const unescape = (raw: string, multiline: boolean): string => {
    let r = '';
    for (let k = 0; k < raw.length; k++) {
      const ch = raw[k] as string;
      if (ch !== '\\') {
        if (!multiline && ch === '\n') throw new Error('newline in single-line string');
        r += ch;
        continue;
      }
      const n = raw[++k];
      const simple: Record<string, string> = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' };
      if (n !== undefined && n in simple) r += simple[n];
      else if (n === 'u' || n === 'U') {
        const len = n === 'u' ? 4 : 8;
        const hex = raw.slice(k + 1, k + 1 + len);
        if (!new RegExp(`^[0-9a-fA-F]{${len}}$`).test(hex)) throw new Error('bad unicode escape');
        r += String.fromCodePoint(parseInt(hex, 16));
        k += len;
      } else if (multiline && n !== undefined && /[ \t\n]/.test(n)) {
        let m = k;
        while (m < raw.length && /[ \t\n]/.test(raw[m] as string)) m++;
        if (!raw.slice(k, m).includes('\n')) throw new Error('bad line-ending backslash');
        k = m - 1;
      } else throw new Error(`bad escape \\${n ?? ''}`);
    }
    return r;
  };
  while (i < text.length) {
    const eol = text.indexOf('\n', i);
    const line = text.slice(i, eol === -1 ? text.length : eol);
    const lineEnd = eol === -1 ? text.length : eol + 1;
    if (/^\s*(#.*)?$/.test(line)) {
      i = lineEnd;
      continue;
    }
    const m = /^([A-Za-z0-9_-]+)\s*=\s*(.*)$/.exec(line);
    if (!m) throw new Error(`unsupported TOML line: ${line.slice(0, 60)}`);
    const key = m[1] as string;
    const rest = m[2] as string;
    if (key in out) throw new Error(`duplicate key ${key}`);
    const valueStart = i + line.length - rest.length;
    if (rest.startsWith('"""') || rest.startsWith("'''")) {
      const q = rest.slice(0, 3);
      let j = valueStart + 3;
      if (text[j] === '\n') j++;
      let end = -1;
      for (let k = j; k < text.length; k++) {
        if (q === '"""' && text[k] === '\\') {
          k++;
          continue;
        }
        if (text.startsWith(q, k)) {
          end = k;
          break;
        }
      }
      if (end === -1) throw new Error(`unterminated multi-line string for ${key}`);
      let stop = end + 3;
      while (text[stop] === (q[0] as string)) stop++; // up to two extra quotes belong to the value
      const body = text.slice(j, stop - 3);
      out[key] = q === '"""' ? unescape(body, true) : body;
      const after = text.indexOf('\n', stop);
      if (!/^[ \t]*(#.*)?$/.test(text.slice(stop, after === -1 ? text.length : after))) throw new Error(`junk after ${key}`);
      i = after === -1 ? text.length : after + 1;
      continue;
    }
    const single = /^"((?:[^"\\\n]|\\.)*)"\s*(#.*)?$/.exec(rest);
    if (single) out[key] = unescape(single[1] as string, false);
    else {
      const lit = /^'([^'\n]*)'\s*(#.*)?$/.exec(rest);
      if (!lit) throw new Error(`unsupported value for ${key}`);
      out[key] = lit[1] as string;
    }
    i = lineEnd;
  }
  return out;
}

/** Parses a TOML file with python3's tomllib when it exists (a second, independent parser); null = not available. */
export async function pythonToml(file: string): Promise<Record<string, unknown> | null> {
  const code = 'import sys,json,tomllib;print(json.dumps(tomllib.load(open(sys.argv[1],"rb"))))';
  const r = await execa('python3', ['-I', '-c', code, file], { reject: false });
  if (r.exitCode === 0) return JSON.parse(String(r.stdout)) as Record<string, unknown>;
  if (/No module named 'tomllib'|ENOENT|not found/i.test(String(r.stderr) + String(r.message))) return null;
  throw new Error(`tomllib rejected ${file}: ${String(r.stderr).slice(-300)}`);
}
