// Rule and skill review (text only): safety for uncommitted work, lean clarify / plan / implement / knowledge steps,
// a Next line in status.md, a fresh tester per step, stack facts in stack.yaml, no internal IDs in comments.
// Content checks by file + keywords, never whole sentences (except the Common choices tables, moved verbatim).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { glob } from 'tinyglobby';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { exists, hasRepoFile, REPO_ROOT } from '../helpers/temp.js';

const read = async (rel: string): Promise<string> =>
  (await readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8')).replace(/\r\n/g, '\n');
const fileExists = (rel: string): Promise<boolean> => exists(path.join(REPO_ROOT, ...rel.split('/')));

/** Text of the `## <title…>` section up to the next `## ` heading. */
function section(text: string, title: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## ${title}`));
  if (start === -1) throw new Error(`no "## ${title}" section`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}
const lines = (text: string): string[] => text.split('\n');
const lineWith = (text: string, ...res: RegExp[]): string | undefined => lines(text).find((l) => res.every((re) => re.test(l)));

/** The status.md template block (fenced) of a flow command. */
function statusTemplate(text: string): string {
  const m = /## status\.md template\n```\n([\s\S]*?)\n```/.exec(text);
  if (!m) throw new Error('no status.md template block');
  return m[1] ?? '';
}

const version = (text: string): string | undefined => /^version:\s*(\S+)\s*$/m.exec(text)?.[1];
const semver = (v: string | undefined): [number, number, number] => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v ?? '');
  if (!m) throw new Error(`not a semver version: ${String(v)}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
};
/** At least a minor bump: major greater, or same major and minor greater. */
const minorBumped = (now: [number, number, number], before: [number, number, number]): boolean =>
  now[0] > before[0] || (now[0] === before[0] && now[1] > before[1]);

// Product files
const MK_RULES = 'rules/mk-rules.md'; // moved from shared/mk-rules/SKILL.md (install rules BR1)
const MK_CLARIFY = 'shared/mk-clarify/SKILL.md';
const MK_PLAN = 'shared/mk-plan/SKILL.md';
const STRUCTURE_FIRST = 'shared/mk-plan/references/structure-first.md';
const MK_IMPLEMENT = 'shared/mk-implement/SKILL.md';
const MK_KNOWLEDGE = 'shared/mk-knowledge/SKILL.md';
const MK_TESTER = 'agents/tester/mk-tester.md';
const MK_TEST = 'agents/tester/skills/mk-test/SKILL.md';
const MK_FEAT = 'commands/mk-feat.md';
const MK_FEAT_NOTEST = 'commands/mk-feat-notest.md';
const RN_CORE = 'tech/frameworks/react-native/rn-core/SKILL.md';
const RN_CHOICES = 'tech/frameworks/react-native/rn-core/references/common-choices.md';
const RN_TESTING = 'tech/frameworks/react-native/rn-testing/SKILL.md';
const EXPO_CORE = 'tech/frameworks/react-native/expo/expo-core/SKILL.md';
const EAS = 'tech/frameworks/react-native/expo/eas/SKILL.md';
const FLUTTER_CORE = 'tech/frameworks/flutter/flutter-core/SKILL.md';
const FLUTTER_CHOICES = 'tech/frameworks/flutter/flutter-core/references/common-choices.md';
const FLUTTER_TESTING = 'tech/frameworks/flutter/flutter-testing/SKILL.md';
const RN_PROFILE = 'tech/frameworks/react-native/stack.yaml';
const FLUTTER_PROFILE = 'tech/frameworks/flutter/stack.yaml';
const DART_PROFILE = 'tech/languages/dart/stack.yaml';

// Internal copies (private repo only; the public copy leaves `.claude/` out)
const DEV_RULES = '.claude/rules/dev-rules.md'; // moved from .claude/skills/dev-rules/SKILL.md (install rules BR9)
const CLARIFY = '.claude/skills/clarify/SKILL.md';
const PLAN = '.claude/skills/plan/SKILL.md';
const IMPLEMENT = '.claude/skills/implement/SKILL.md';
const KNOWLEDGE = '.claude/skills/knowledge/SKILL.md';
const TEST = '.claude/skills/test/SKILL.md';
const TESTER = '.claude/agents/tester.md';
const FEAT = '.claude/commands/feat.md';
const FEAT_NOTEST = '.claude/commands/feat-notest.md';
const PRIVATE = hasRepoFile('.claude/skills');
/** Product files plus, in the private repo, their internal copies. */
const withInternal = (product: string[], internal: string[]): string[][] => [...product, ...(PRIVATE ? internal : [])].map((f) => [f]);

describe('safety for changes the flow did not make (BR1)', () => {
  it.each(withInternal([MK_RULES, MK_TESTER], [DEV_RULES, TESTER]))(
    'AC1: %s forbids git stash, checkout --, restore and clean on changes the flow did not make',
    async (rel) => {
      const text = await read(rel);
      for (const cmd of ['stash', 'checkout --', 'restore', 'clean']) expect(text, cmd).toContain(cmd);
      expect(text).toMatch(/uncommitted/i);
      expect(text).toMatch(/did not make|not (made|created) by (the|this) flow|flow did not/i);
    },
  );

  it('AC1: mk-rules R6 itself names `git stash`, `git checkout --`, `git restore`, `git clean`', async () => {
    const r6 = lineWith(await read(MK_RULES), /\*\*R6 /);
    expect(r6).toBeDefined();
    for (const cmd of ['git stash', 'git checkout --', 'git restore', 'git clean']) expect(r6, cmd).toContain(cmd);
  });

  it.skipIf(!PRIVATE)('AC1: dev-rules R6 itself names `git stash`, `git checkout --`, `git restore`, `git clean`', async () => {
    const r6 = lineWith(await read(DEV_RULES), /\*\*R6 /);
    expect(r6).toBeDefined();
    for (const cmd of ['git stash', 'git checkout --', 'git restore', 'git clean']) expect(r6, cmd).toContain(cmd);
  });
});

describe('clarify reads by keyword, never scans (BR2)', () => {
  it.each(withInternal([MK_CLARIFY], [CLARIFY]))('AC2: %s falls back to a keyword lookup (`where`, `grep -l`)', async (rel) => {
    const text = await read(rel);
    expect(text).toMatch(/keyword/i);
    expect(text).toMatch(/\bwhere\b/);
    expect(text).toContain('grep -l');
  });

  it.each(withInternal([MK_CLARIFY], [CLARIFY]))('AC2: %s says never scan and opens only the best matches', async (rel) => {
    const text = await read(rel);
    expect(text).toMatch(/never scan/i);
    expect(text).toMatch(/best match/i);
  });

  it.each(withInternal([MK_CLARIFY], [CLARIFY]))('AC2: %s writes "not in the knowledge tree yet" into requirements', async (rel) => {
    expect(await read(rel)).toContain('not in the knowledge tree yet');
  });

  it.each(withInternal([MK_CLARIFY], [CLARIFY]))('AC2: %s reads code only to answer a specific question', async (rel) => {
    expect(lineWith(await read(rel), /code/i, /only/i, /question/i)).toBeDefined();
  });

  it.each(withInternal([MK_CLARIFY], [CLARIFY]))('AC2: %s gate ① lists every AC', async (rel) => {
    const gate = lineWith(await read(rel), /Gate ①/);
    expect(gate).toBeDefined();
    expect(gate).toMatch(/every AC/i);
  });

  it.each(withInternal([MK_CLARIFY], [CLARIFY]))('AC2: %s searches the index keywords first', async (rel) => {
    expect(lineWith(await read(rel), /index/, /keyword/i)).toBeDefined();
  });
});

describe('plan lists the users of changed exports; stack facts from stack.yaml (BR3)', () => {
  it.each(withInternal([MK_PLAN], [PLAN]))('AC3: %s runs `where` for every changed export and lists its users under Risks', async (rel) => {
    const line = lineWith(await read(rel), /\bwhere\b/, /export/i, /Risks/);
    expect(line, 'no line with `where`, export and Risks').toBeDefined();
    expect(line).toMatch(/users/i);
  });

  it.each(withInternal([MK_PLAN], [PLAN]))('AC3: %s shows the Risks users at gate ②', async (rel) => {
    const gate = lineWith(await read(rel), /^Gate ②/);
    expect(gate).toBeDefined();
    expect(gate).toMatch(/users/i);
  });

  it('AC3: shared/mk-plan/references/structure-first.md exists and holds the first-flow structure steps', async () => {
    expect(await fileExists(STRUCTURE_FIRST)).toBe(true);
    const text = await read(STRUCTURE_FIRST);
    expect(text).toContain('uniq -c');
    expect(text).toContain('structure-expo.md');
    expect(text).toContain('structure-flutter.md');
  });

  it('AC3: mk-plan points to structure-first.md only when structure.md is missing, and no longer holds its steps', async () => {
    const text = await read(MK_PLAN);
    const line = lineWith(text, /references\/structure-first\.md/);
    expect(line, 'no pointer to references/structure-first.md').toBeDefined();
    expect(line).toContain('structure.md');
    expect(line).toMatch(/missing|does not exist|no `?structure\.md/i);
    expect(text).not.toContain('uniq -c');
  });

  it('AC3: mk-plan has no per-stack install commands', async () => {
    const text = await read(MK_PLAN);
    for (const cmd of ['npx expo install', 'flutter pub add', 'dart pub add']) expect(text, cmd).not.toContain(cmd);
  });

  it('AC3: mk-plan points to `.maestrokit/stack.yaml` `install` and `test_detect`', async () => {
    const text = await read(MK_PLAN);
    expect(lineWith(text, /stack\.yaml/, /`install`|commands\.install/)).toBeDefined();
    expect(lineWith(text, /stack\.yaml/, /test_detect/)).toBeDefined();
  });

  it('AC3: mk-plan library choices read `references/common-choices.md` of the stack skill', async () => {
    expect(section(await read(MK_PLAN), 'Library choices')).toContain('references/common-choices.md');
  });

  it('AC3: mk-plan says a lockfile map picks the project lockfile; no lockfile → ask', async () => {
    const text = await read(MK_PLAN);
    expect(lineWith(text, /lockfile/i, /map/i)).toBeDefined();
    expect(text).toMatch(/no lockfile/i);
  });
});

describe('implement runs related tests and keeps Knowledge notes (BR4)', () => {
  it('AC4: mk-implement self-review runs `test_related` for changed files and the Risks users', async () => {
    const line = lineWith(await read(MK_IMPLEMENT), /test_related/);
    expect(line, 'no test_related line').toBeDefined();
    expect(line).toMatch(/Risks/);
    expect(line).toMatch(/changed/i);
  });

  it.skipIf(!PRIVATE)('AC4: internal implement runs the related tests of changed files and the Risks users', async () => {
    const line = lineWith(await read(IMPLEMENT), /test_related|vitest related|related tests/i, /Risks/);
    expect(line, 'no related-tests line with Risks').toBeDefined();
  });

  it.each(withInternal([MK_IMPLEMENT], [IMPLEMENT]))('AC4: %s adds 1–2 lines per task to `## Knowledge notes`', async (rel) => {
    const line = lineWith(await read(rel), /## Knowledge notes/);
    expect(line).toBeDefined();
    expect(line).toMatch(/1–2|1-2|one or two/i);
  });

  it('AC4: mk-implement has no "iOS and Android" check', async () => {
    expect(await read(MK_IMPLEMENT)).not.toMatch(/iOS and Android/i);
  });

  it.each([[RN_CORE], [FLUTTER_CORE]])('AC4: %s Quick checks have the iOS / Android platform check', async (rel) => {
    const checks = section(await read(rel), 'Quick checks');
    expect(checks).toMatch(/iOS/);
    expect(checks).toMatch(/Android/);
  });
});

describe('knowledge: keywords, area split, step 6 from notes (BR5)', () => {
  it.each(withInternal([MK_KNOWLEDGE], [KNOWLEDGE]))('AC5: %s index rows carry feature keywords', async (rel) => {
    expect(lineWith(await read(rel), /`index\.md`/, /keyword/i)).toBeDefined();
  });

  it.each(withInternal([MK_KNOWLEDGE], [KNOWLEDGE]))('AC5: %s splits an index over 60 lines into index.md + areas/<area>.md', async (rel) => {
    const text = await read(rel);
    expect(text).toContain('areas/<area>.md');
    expect(lineWith(text, /60/, /areas\//)).toBeDefined();
  });

  it.each(withInternal([MK_KNOWLEDGE], [KNOWLEDGE]))('AC5: %s step 6 writes from `## Knowledge notes` + `git diff --stat`', async (rel) => {
    const update = section(await read(rel), 'Update');
    expect(update).toContain('Knowledge notes');
    expect(update).toContain('git diff --stat');
    expect(update).toMatch(/only when/i);
  });
});

describe('flow: Next line, Knowledge notes, /clear, gate contents (BR6)', () => {
  it.each(withInternal([MK_FEAT, MK_FEAT_NOTEST], [FEAT, FEAT_NOTEST]))('AC6: %s has the `Next:` line rule', async (rel) => {
    expect(await read(rel)).toContain('Next:');
  });

  it.each(withInternal([MK_FEAT], [FEAT]))('AC6: %s updates `Next:` after every step and reads it first when resuming', async (rel) => {
    const text = await read(rel);
    const rule = lines(text).filter((l) => l.includes('Next:')).join('\n');
    expect(rule).toMatch(/every step|each step/i);
    expect(rule).toMatch(/resum/i);
  });

  it.each(withInternal([MK_FEAT], [FEAT]))('AC6: %s status template has `Next: <step> — <what> — read: …` and `## Knowledge notes`', async (rel) => {
    const tpl = statusTemplate(await read(rel));
    const next = lineWith(tpl, /^Next: /);
    expect(next).toBeDefined();
    expect(next).toContain('<step>');
    expect(next).toContain('read:');
    expect(tpl).toContain('## Knowledge notes');
  });

  it.each(withInternal([MK_FEAT], [FEAT]))('AC6: %s gate ② suggests `/clear` then the command again at ≥ 5 tasks', async (rel) => {
    const line = lineWith(await read(rel), /\/clear/);
    expect(line, 'no /clear line').toBeDefined();
    expect(line).toMatch(/5 tasks/);
    expect(line).toMatch(/②/);
  });

  it.each(withInternal([MK_FEAT], [FEAT]))('AC6: %s gate ① shows the AC list and gate ② the Risks users', async (rel) => {
    const text = await read(rel);
    expect(lineWith(text, /①/, /\bAC/), 'gate ① line with AC').toBeDefined();
    expect(lineWith(text, /②/, /Risks/), 'gate ② line with Risks').toBeDefined();
  });
});

describe('a fresh tester per step (BR7)', () => {
  it.each(withInternal([MK_FEAT, MK_TESTER], [FEAT, TESTER]))('AC7: %s has no one-tester-per-flow or tester-id reuse text', async (rel) => {
    const text = await read(rel);
    expect(text).not.toMatch(/one tester per flow/i);
    expect(text).not.toMatch(/same tester/i);
    expect(text).not.toMatch(/whole flow/i);
    expect(text).not.toMatch(/Tester: </);
    expect(text).not.toMatch(/agent id/i);
  });

  it.each(withInternal([MK_FEAT], [FEAT]))('AC7: %s status template has no `Tester:` field', async (rel) => {
    expect(statusTemplate(await read(rel))).not.toContain('Tester:');
  });

  it.each(withInternal([MK_FEAT], [FEAT]))('AC7: %s starts a fresh tester for step 3 and for step 5 round 1', async (rel) => {
    const line = lineWith(await read(rel), /fresh/i, /tester/i);
    expect(line, 'no fresh-tester line').toBeDefined();
    expect(line).toMatch(/step 3/i);
    expect(line).toMatch(/round 1/i);
  });

  it.each(withInternal([MK_FEAT], [FEAT]))('AC7: %s after a fix the main agent re-runs verify and the related tests of the F* items', async (rel) => {
    const text = await read(rel);
    const line = lineWith(text, /verify/, /F\*/, /related/i);
    expect(line, 'no re-check line with verify, F* and related tests').toBeDefined();
  });

  it.each(withInternal([MK_FEAT], [FEAT]))('AC7: %s starts a fresh tester after a fix only for findings that need judgement (COST/ROT)', async (rel) => {
    const line = lineWith(await read(rel), /COST/, /ROT/);
    expect(line, 'no COST/ROT line').toBeDefined();
    expect(line).toMatch(/fresh|new/i);
    expect(line).toMatch(/tester/i);
  });

  it.each(withInternal([MK_TEST], [TEST]))('AC7: %s also checks the Risks users', async (rel) => {
    expect(await read(rel)).toMatch(/Risks/);
  });

  it('AC7: mk-test holds no RN/TS-only details (renderHook, .test.ts, @ts-ignore, iOS)', async () => {
    const text = await read(MK_TEST);
    for (const s of ['renderHook', '.test.ts', '@ts-ignore', 'iOS']) expect(text, s).not.toContain(s);
  });

  it('AC7: rn-testing carries renderHook, `.test.ts`, `@ts-ignore` and the iOS / Android branches', async () => {
    const text = await read(RN_TESTING);
    for (const s of ['renderHook', '.test.ts', '@ts-ignore', 'iOS', 'Android']) expect(text, s).toContain(s);
  });

  it('AC7: flutter-testing carries the iOS / Android branches and `_test.dart`', async () => {
    const text = await read(FLUTTER_TESTING);
    for (const s of ['iOS', 'Android', '_test.dart']) expect(text, s).toContain(s);
  });
});

// The tables as they were before the move; they move verbatim (header + rows).
const RN_TABLE = [
  '| Problem | Recommended when none installed | No library is fine when |',
  '|---|---|---|',
  '| Forms + validation | `react-hook-form` + `zod` | 1–2 fields, no validation rules |',
  '| Server data / API calls | `@tanstack/react-query` + `fetch` (`axios` if installed) | one request, no cache or refetch |',
  '| Global client state | `zustand` (`redux` / RTK if installed) | 1–2 values → React context |',
  '| Local storage (not secret) | `@react-native-async-storage/async-storage` (`react-native-mmkv` with dev builds, when speed matters) | — |',
  '| Secrets, tokens | Expo `expo-secure-store` · bare `react-native-keychain` | never (RN-08) |',
  '| Navigation | Expo `expo-router` · bare `@react-navigation/native` | usually already installed |',
];
const FLUTTER_TABLE = [
  '| Problem | Recommended when none installed | No library is fine when |',
  '|---|---|---|',
  '| State management (shared / async state) | `flutter_riverpod` (reuse `flutter_bloc` or `provider` if installed) | one screen\'s local state → `StatefulWidget` |',
  '| Forms + validation | built-in `Form` + `TextFormField` validators (`reactive_forms` for many rules or dynamic forms) | always — the built-in form covers most screens |',
  '| Server data / API calls | `dio` (`http` if installed) | one simple GET → `dart:io` `HttpClient` |',
  '| Local storage (non-sensitive) | `shared_preferences` | — |',
  '| Secrets, tokens | `flutter_secure_storage` | never (FC-11) |',
  '| Navigation | `go_router` | 2–3 screens, no deep links → `Navigator` |',
];

interface RawCommands { install?: unknown; install_dev?: unknown; test_related?: unknown }
interface RawVariant { commands?: RawCommands; test_detect?: unknown }
interface RawProfile { lockfiles?: string[]; commands?: RawCommands; test_detect?: unknown; variants?: Record<string, RawVariant> }

/** A command is a template string, or a map lockfile → template string. */
const isCommand = (v: unknown): boolean =>
  (typeof v === 'string' && v.trim() !== '') ||
  (typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length > 0 && Object.values(v).every((s) => typeof s === 'string' && s.trim() !== ''));

describe('stack skills and profiles (BR8)', () => {
  it('AC8: no `R-SAFE` anywhere in product content', async () => {
    const files = await glob(['commands/**', 'agents/**', 'rules/**', 'shared/**', 'tech/**'], { cwd: REPO_ROOT, onlyFiles: true });
    expect(files.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const rel of files) {
      lines(await read(rel)).forEach((l, i) => {
        if (l.includes('R-SAFE')) hits.push(`${rel}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it.each([[EXPO_CORE], [EAS]])('AC8: %s points its safety rule to R6 of mk-rules', async (rel) => {
    expect(lineWith(await read(rel), /\(safety\)/, /R6/)).toBeDefined();
  });

  it.each([[RN_CORE], [FLUTTER_CORE]])('AC8: %s has no `## Common choices` section and points to references/common-choices.md', async (rel) => {
    const text = await read(rel);
    expect(lines(text).some((l) => l.startsWith('## Common choices'))).toBe(false);
    expect(text).toContain('references/common-choices.md');
  });

  it.each([
    [RN_CHOICES, RN_TABLE],
    [FLUTTER_CHOICES, FLUTTER_TABLE],
  ])('AC8: %s starts with `# Common choices` and holds the same table', async (rel, table) => {
    expect(await fileExists(rel), `${rel} missing`).toBe(true);
    const text = await read(rel);
    expect(lines(text)[0]).toBe('# Common choices');
    const tableLines = lines(text).filter((l) => l.trim().startsWith('|'));
    expect(tableLines).toEqual(table);
  });

  const profiles: Array<[string, string]> = [
    [RN_PROFILE, 'expo'],
    [RN_PROFILE, 'bare'],
    [FLUTTER_PROFILE, 'plugin'],
    [FLUTTER_PROFILE, 'app'],
    [DART_PROFILE, 'package'],
  ];
  it.each(profiles)('AC8: %s variant %s resolves install, test_related and test_detect', async (rel, variant) => {
    const p = parse(await read(rel)) as RawProfile;
    const v = p.variants?.[variant];
    expect(v, `no variant ${variant}`).toBeDefined();
    const commands = { ...(p.commands ?? {}), ...(v?.commands ?? {}) };
    expect(isCommand(commands.install), 'install').toBe(true);
    expect(isCommand(commands.test_related), 'test_related').toBe(true);
    expect(v?.test_detect ?? p.test_detect, 'test_detect').toBeDefined();
  });

  it('AC8: every shipped profile is in the list above', async () => {
    const files = (await glob(['tech/frameworks/*/stack.yaml', 'tech/languages/*/stack.yaml'], { cwd: REPO_ROOT })).sort();
    expect(files).toEqual([FLUTTER_PROFILE, RN_PROFILE, DART_PROFILE].sort());
    for (const rel of files) {
      const named = profiles.filter(([f]) => f === rel).map(([, v]) => v).sort();
      expect(Object.keys((parse(await read(rel)) as RawProfile).variants ?? {}).sort(), rel).toEqual(named);
    }
  });

  it('AC8: the RN profile installs by lockfile (npm install, yarn add, pnpm add, bun add); Expo keeps `npx expo install`', async () => {
    const p = parse(await read(RN_PROFILE)) as RawProfile;
    const install = p.commands?.install as Record<string, string> | undefined;
    expect(typeof install).toBe('object');
    expect(Object.keys(install ?? {}).sort()).toEqual([...(p.lockfiles ?? [])].sort());
    expect(install?.['package-lock.json']).toMatch(/^npm install /);
    expect(install?.['yarn.lock']).toMatch(/^yarn add /);
    expect(install?.['pnpm-lock.yaml']).toMatch(/^pnpm add /);
    expect(install?.['bun.lockb']).toMatch(/^bun add /);
    for (const cmd of Object.values(install ?? {})) expect(cmd).toContain('{pkg}');
    expect(p.variants?.expo?.commands?.install).toBe('npx expo install {pkg}');
  });

  it.each([
    [RN_PROFILE, null],
    [FLUTTER_PROFILE, 'flutter pub add --dev {pkg}'],
    [DART_PROFILE, 'dart pub add --dev {pkg}'],
  ])('AC8: %s has `commands.install_dev`', async (rel, expected) => {
    const dev = (parse(await read(rel)) as RawProfile).commands?.install_dev;
    expect(isCommand(dev)).toBe(true);
    if (expected !== null) expect(dev).toBe(expected);
  });
});

// Internal IDs: decision / question rows, plan decision IDs, spec folder references.
const INTERNAL_ID = /\b[DQ]\d{3}\b|\bP\d{1,2}[a-c]?\b|\bspec 20\d\d-\d\d-\d\d/;
/** mk-plan's plan.md template numbers the user's own plan decisions (like T1, F1): that marker is not an internal ID. */
const TEMPLATE_MARKER = /\bP1 <choice>/;

/** Comment text of a TS file: `//` line comments and `/* … *\/` blocks (approximate, good enough for prose). */
function comments(text: string): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  let inBlock = false;
  lines(text).forEach((l, i) => {
    let rest = l;
    if (inBlock) {
      const end = rest.indexOf('*/');
      out.push([i + 1, end === -1 ? rest : rest.slice(0, end)]);
      if (end === -1) return;
      inBlock = false;
      rest = rest.slice(end + 2);
    }
    const block = rest.indexOf('/*');
    const line = rest.indexOf('//');
    if (line !== -1 && (block === -1 || line < block)) {
      out.push([i + 1, rest.slice(line)]);
    } else if (block !== -1) {
      const end = rest.indexOf('*/', block + 2);
      out.push([i + 1, end === -1 ? rest.slice(block) : rest.slice(block, end)]);
      if (end === -1) inBlock = true;
    }
  });
  return out;
}

describe('no internal IDs (BR9)', () => {
  it('AC9: no internal IDs in comments of src/ and scripts/check-skill-versions.ts', async () => {
    const files = [...(await glob('src/**/*.ts', { cwd: REPO_ROOT })), 'scripts/check-skill-versions.ts'].sort();
    expect(files.length).toBeGreaterThan(1);
    const hits: string[] = [];
    for (const rel of files) {
      for (const [n, c] of comments(await read(rel))) if (INTERNAL_ID.test(c)) hits.push(`${rel}:${n}: ${c.trim()}`);
    }
    expect(hits).toEqual([]);
  });

  it('AC9: no internal IDs in test/ (comments and test names)', async () => {
    const files = (await glob('test/**/*.ts', { cwd: REPO_ROOT })).sort();
    expect(files.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const rel of files) {
      lines(await read(rel)).forEach((l, i) => {
        if (INTERNAL_ID.test(l)) hits.push(`${rel}:${i + 1}: ${l.trim()}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it('AC9: no internal IDs in product content (commands, agents, shared, tech)', async () => {
    const files = await glob(['commands/**', 'agents/**', 'rules/**', 'shared/**', 'tech/**'], { cwd: REPO_ROOT, onlyFiles: true });
    const hits: string[] = [];
    for (const rel of files.sort()) {
      lines(await read(rel)).forEach((l, i) => {
        if (INTERNAL_ID.test(l.replace(TEMPLATE_MARKER, ''))) hits.push(`${rel}:${i + 1}: ${l.trim()}`);
      });
    }
    expect(hits).toEqual([]);
  });
});

describe('versions and checks (BR10)', () => {
  // versions at base 976dc1b, before this change (mk-rules dropped by install rules: a rule file has no version)
  it.each([
    [MK_CLARIFY, '1.0.0'],
    [MK_PLAN, '1.4.0'],
    [MK_IMPLEMENT, '1.4.0'],
    [MK_KNOWLEDGE, '1.3.0'],
    [MK_TEST, '1.2.0'],
    [RN_CORE, '1.1.0'],
    [RN_TESTING, '1.0.0'],
    [EXPO_CORE, '1.0.0'],
    [EAS, '1.0.0'],
    [FLUTTER_CORE, '1.0.0'],
    [FLUTTER_TESTING, '1.0.0'],
  ])('AC10: changed skill %s has a minor bump above %s', async (rel, before) => {
    expect(minorBumped(semver(version(await read(rel))), semver(before))).toBe(true);
  });

  it('AC10: npm run check:skills passes', async () => {
    const r = await execa(process.execPath, ['--import', 'tsx', 'scripts/check-skill-versions.ts'], { cwd: REPO_ROOT, reject: false, env: { NO_COLOR: '1', CI: '1' } });
    expect(r.exitCode, r.stderr || r.stdout).toBe(0);
  });
});
