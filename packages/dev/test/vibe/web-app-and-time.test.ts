import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { HAS_VIBE, VIBE_ROOT } from './helpers.js';

// Vibe: mk-new-app can start a Next.js web app; the part report says how long it took (AC1–AC7).
// Key-word checks, so the wording can stay compact.
const read = async (p: string): Promise<string> => (await readFile(p, 'utf8')).replace(/\r\n/g, '\n');
const ASSIST = path.join(VIBE_ROOT, 'shared', 'mk-assist', 'SKILL.md');
const NEWAPP = path.join(VIBE_ROOT, 'shared', 'mk-new-app', 'SKILL.md');
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const section = (t: string, heading: RegExp): string => (t.split(/^(?=## )/m).find((p) => heading.test(p.split('\n')[0] ?? '')) ?? '');
const version = (t: string): string => /^version:\s*(\S+)/m.exec(frontmatter(t))?.[1] ?? '';
const atLeast = (v: string, min: string): boolean => {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};

// The report layout may sit in references/layouts.md next to mk-assist (a missing file reads as '').
const reportText = async (): Promise<string> => {
  const layouts = path.join(VIBE_ROOT, 'shared', 'mk-assist', 'references', 'layouts.md');
  const extra = await read(layouts).catch(() => '');
  return `${section(await read(ASSIST), /^## Report/)}\n${extra}`;
};

describe.skipIf(!HAS_VIBE)('mk-new-app web app and part time (vibe)', () => {
  it('AC1: Choose offers Next.js (web app) beside Expo and Flutter, with the routing by idea', async () => {
    const s = section(await read(NEWAPP), /^## Choose/);
    expect(s).toMatch(/next\.?js/i);
    expect(s).toMatch(/web ?(app|site)|website/i);
    expect(s).toMatch(/expo/i);
    expect(s).toMatch(/flutter/i);
    expect(s).toMatch(/(website|web app)[^.\n]*next\.?js|next\.?js[^.\n]*(website|web app)/i);
    expect(s).toMatch(/phone[^.\n]*expo|expo[^.\n]*phone/i);
  });

  it('AC1: an unclear idea gets one plain-words question (web or phone) with a recommendation, not a framework name', async () => {
    const s = section(await read(NEWAPP), /^## Choose/);
    expect(s).toMatch(/(one|single|1)[^.\n]*(plain|simple)[^.\n]*question|(unclear|not clear|unsure)[^.\n]*question/i);
    expect(s).toMatch(/web[^.\n]*or[^.\n]*phone|phone[^.\n]*or[^.\n]*web/i);
    expect(s).toMatch(/recommend/i);
    expect(s).toMatch(/never[^.\n]*framework|not[^.\n]*framework name|no framework name/i);
  });

  it('AC2: the Next.js command comes from nextjs.org under the spec Inputs; the skill writes no scaffold command or flag list', async () => {
    const t = await read(NEWAPP);
    expect(t).toMatch(/nextjs\.org/);
    expect(t).not.toMatch(/create-next-app/i);
    expect(t).not.toMatch(/--use-npm|--disable-git|--yes\b|--no-agent-feedback|--agents-md|--no-agents-md/);
    expect(t).not.toMatch(/npx\s+create-/);
  });

  it('AC3: the scaffold must not wait for typed answers (flags from the CLI page, --help once if unsure)', async () => {
    const s = section(await read(NEWAPP), /^## Scaffold/);
    expect(s).toMatch(/(not|never)[^.\n]*(wait|ask|prompt)[^.\n]*(typed|answers|input|questions)|non-?interactive|without (typed )?(answers|prompts|questions)/i);
    expect(s).toMatch(/flags?/i);
    expect(s).toMatch(/--help/);
  });

  it('AC3: a scaffold\'s own AGENTS.md must not replace or drop the maestrokit block; it is not generated', async () => {
    const s = section(await read(NEWAPP), /^## Scaffold/);
    expect(s).toMatch(/AGENTS\.md[^\n]*(not|never)[^.\n]*(replace|drop|overwrite|remove)|(not|never)[^.\n]*(replace|drop|overwrite|remove)[^.\n]*AGENTS\.md/i);
    expect(s).toMatch(/(do not|don't|never|no)[^.\n]*generate[^.\n]*AGENTS\.md|AGENTS\.md[^.\n]*(not generated|do not generate|is not created)|(no|without)[^.\n]*scaffold[^.\n]*AGENTS\.md/i);
  });

  it('AC4: Report for Next.js: start with the project dev script, open the printed address, no fixed port', async () => {
    const s = section(await read(NEWAPP), /^## Report/);
    expect(s).toMatch(/next\.?js/i);
    expect(s).toMatch(/dev script|dev server|dev command|`?npm run dev`?|run dev/i);
    expect(s).toMatch(/(open|visit)[^.\n]*(address|url|link)[^.\n]*(print|show|output)|(print|show)[^.\n]*(address|url)/i);
    expect(s).not.toMatch(/localhost:\d+|:\d{4}\b/);
  });

  it('AC5: mk-assist Report gives minutes since Started: of status.md and whether it was a full or fast run', async () => {
    const s = await reportText();
    expect(s).toMatch(/minutes?/i);
    expect(s).toMatch(/Started:?/);
    expect(s).toMatch(/status\.md/);
    expect(s).toMatch(/full[^.\n]*fast|fast[^.\n]*full/i);
  });

  it('AC5: the small UI fast path (no status.md) is not asked for a time', async () => {
    const s = await reportText();
    expect(s).toMatch(/(fast path|quick fix|small UI)[^.\n]*(no|not|without|skip)[^.\n]*(time|status\.md)|(no|not|without)[^.\n]*status\.md[^.\n]*(time|fast path|quick fix)|(no|not)[^.\n]*time[^.\n]*(fast path|quick fix|small UI)/i);
  });

  it('AC6: mk-assist at most 85 lines, version at least 1.6.0; mk-new-app version at least 1.3.0 and description names the web app', async () => {
    const a = await read(ASSIST);
    expect(a.replace(/\n$/, '').split('\n').length).toBeLessThanOrEqual(85);
    expect(atLeast(version(a), '1.6.0'), version(a)).toBe(true);
    const n = await read(NEWAPP);
    expect(atLeast(version(n), '1.3.0'), version(n)).toBe(true);
    expect(/^description:\s*(.*)$/m.exec(frontmatter(n))?.[1] ?? '').toMatch(/web app|website|next\.?js/i);
  });

  it('AC6: npm run check:skills passes in packages/vibe', async () => {
    const r = await execa('npm', ['run', 'check:skills', '-w', 'maestrokit-vibe'], { cwd: repoPath('.'), reject: false, shell: process.platform === 'win32' });
    expect(r.exitCode, String(r.stderr).slice(-300)).toBe(0);
  });

  it('AC6: the README of maestrokit-vibe names the web app where it says what init creates in an empty folder', async () => {
    const t = await read(path.join(VIBE_ROOT, 'README.md'));
    const i = t.indexOf('In an empty folder');
    expect(i, 'the empty-folder step').toBeGreaterThan(-1);
    const near = t.slice(i, i + 700);
    expect(near).toMatch(/web app|website|next\.?js/i);
  });

  it('AC7: one new changeset for maestrokit-vibe, minor, plain text without internal IDs', async () => {
    // Released: the changeset moves from .changeset/ to .changeset/pre/.
    const pending = repoPath('.changeset/vibe-web-app.md');
    const f = existsSync(pending) ? pending : repoPath('.changeset/pre/vibe-web-app.md');
    expect(existsSync(f), '.changeset/vibe-web-app.md (or under pre/)').toBe(true);
    const t = await read(f);
    const fm = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(t);
    expect(fm?.[1]).toMatch(/^"maestrokit-vibe":\s*minor\s*$/m);
    const body = fm?.[2] ?? '';
    expect(body.trim().length).toBeGreaterThan(20);
    expect(body).toMatch(/web app|website|next\.?js/i);
    expect(body).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });
});
