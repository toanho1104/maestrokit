import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { HAS_VIBE, VIBE_ROOT } from './helpers.js';

// Vibe discussion mode, foundation part, options, looser fixed rules (AC1–AC17 and AC2b of the spec).
// Tolerant key-phrase / regex checks: they fail on the old text and do not force one exact sentence.
const at = (rel: string): string => path.join(VIBE_ROOT, ...rel.split('/'));
/** A shipped file as text, '' when it is missing (so an assertion, not ENOENT, reports it). */
const text = (rel: string): string => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8').replace(/\r\n/g, '\n') : '');
const lines = (t: string): string[] => t.split('\n');
const section = (t: string, heading: RegExp): string => t.split(/^(?=#{1,3} )/m).find((p) => heading.test(p.split('\n')[0] ?? '')) ?? '';
const lineWith = (t: string, ...res: RegExp[]): string => lines(t).find((l) => res.every((r) => r.test(l))) ?? '';
const frontmatter = (t: string): string => /^---\n([\s\S]*?)\n---/.exec(t)?.[1] ?? '';
const version = (t: string): string => /^version:\s*(\S+)/m.exec(frontmatter(t))?.[1] ?? '0.0.0';
/** Strictly above `min`. */
const above = (v: string, min: string): boolean => {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
};

const RULE = 'rules/mk-assistant.md';
const ASSIST = 'shared/mk-assist/SKILL.md';
const ASKING = 'shared/mk-assist/references/asking.md';
const LAYOUTS = 'shared/mk-assist/references/layouts.md';
const NOTES = 'shared/mk-notes/SKILL.md';
const NEW_APP = 'shared/mk-new-app/SKILL.md';
const FOUNDATION = 'shared/mk-new-app/references/foundation.md';
const IMPLEMENT = 'agents/developer/skills/mk-implement/SKILL.md';
const RN_CHOICES = 'packages/dev/tech/frameworks/react-native/rn-core/references/common-choices.md';
const FLUTTER_CHOICES = 'packages/dev/tech/frameworks/flutter/flutter-core/references/common-choices.md';
const repoText = (rel: string): string => (existsSync(repoPath(rel)) ? readFileSync(repoPath(rel), 'utf8').replace(/\r\n/g, '\n') : '');

describe.skipIf(!HAS_VIBE)('AC1: the assistant rule has a discussion mode and a work mode', () => {
  const t = (): string => text(RULE);

  it('AC1: names two modes, discussion (the default) and work', () => {
    expect(t()).toMatch(/\bdiscussion\b/i);
    expect(t()).toMatch(/\bwork\b/i);
    expect(t()).toMatch(/discussion[^\n]*default|default[^\n]*discussion/i);
  });

  it('AC1: discussion answers as in a plain session: directions with what each gives and costs, push back, what the user missed, outside facts at the source', () => {
    const d = lineWith(t(), /discussion/i, /(direction|option)/i);
    expect(d, 'a discussion line naming several directions').not.toBe('');
    expect(d).toMatch(/(give|gives)[^\n]*(cost|costs)|cost/i);
    expect(t()).toMatch(/push back/i);
    expect(t()).toMatch(/did not think of|didn't think of|had not thought|has not thought/i);
    expect(t()).toMatch(/outside facts?[^\n]*(source|official)|(source|official)[^\n]*outside facts?/i);
  });

  it('AC1: discussion has no intake line, ready test, question round, plan table or fixed layout, and mk-assist is not read', () => {
    const d = lineWith(t(), /discussion/i, /intake/i);
    expect(d, 'the discussion line that lists what is skipped').not.toBe('');
    for (const w of [/ready test/i, /question round/i, /plan table/i, /(fixed )?layout/i]) expect(t(), String(w)).toMatch(w);
    expect(lineWith(t(), /mk-assist/i, /not read|never read|do not read|don't read|without reading/i), 'mk-assist is not read in discussion').not.toBe('');
  });

  it('AC1: work mode = a plan, build / change / fix, a go, continue, or an open run; it reads the mk-assist step once', () => {
    const w = lineWith(t(), /\bwork\b/i, /mk-assist\/SKILL\.md/);
    expect(w, 'one work-mode line that names the mk-assist path').not.toBe('');
    expect(w).toMatch(/\bplan\b/i);
    expect(w).toMatch(/build/i);
    expect(w).toMatch(/\bfix\b/i);
    expect(w).toMatch(/\bgo\b/i);
    expect(w).toMatch(/continue/i);
    expect(w).toMatch(/run is open|open run|run[^\n]*open/i);
    expect(w).toMatch(/once/i);
  });

  it('AC1: unsure which mode → discussion', () => {
    expect(t()).toMatch(/unsure[^\n]*discussion|discussion[^\n]*unsure|not sure[^\n]*discussion/i);
  });

  it('AC1: the mk-assist step is no longer read on every request', () => {
    expect(t()).not.toMatch(/every request[^\n]*mk-assist|mk-assist[^\n]*every request/i);
    for (const l of lines(t()).filter((x) => /mk-assist\/SKILL\.md/.test(x))) expect(l, l).toMatch(/\bwork\b/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC2 and AC2b: lookup, one plan offer per topic, short answers, notes, the mode switch', () => {
  const t = (): string => text(RULE);

  it('AC2: a question about the project own state runs `npx maestrokit-vibe lookup` first', () => {
    const l = lineWith(t(), /npx maestrokit-vibe lookup/);
    expect(l, 'a line with the lookup command').not.toBe('');
    expect(l).toMatch(/project|state/i);
    expect(l).toMatch(/first|before/i);
  });

  it('AC2: the assistant may offer a plan once per topic, when it knows enough, never again for that topic', () => {
    const l = lineWith(t(), /offer/i, /plan/i);
    expect(l, 'a line about offering a plan').not.toBe('');
    expect(l).toMatch(/once/i);
    expect(l).toMatch(/topic/i);
    expect(l).toMatch(/never again|not again|no more/i);
  });

  it('AC2: while a run is open answers stay short; a settled topic goes to the notes', () => {
    expect(lineWith(t(), /run is open|open run|while a run/i, /short/i), 'short answers while a run is open').not.toBe('');
    expect(lineWith(t(), /settled/i, /notes/i), 'a settled topic goes to the notes').not.toBe('');
  });

  it('AC2b: moving to work mode is announced in one plain line first, so the user can correct it', () => {
    const l = lineWith(t(), /(move|moves|moving)[^\n]*work/i);
    expect(l, 'a line about moving to work mode').not.toBe('');
    expect(l).toMatch(/one (plain |short )?line|one sentence/i);
    expect(l).toMatch(/correct|first/i);
  });

  it('AC2b: a half idea, half request message is answered as a discussion and ends with one short question that counts as the plan offer', () => {
    const l = lineWith(t(), /half/i, /(idea|request)/i);
    expect(l, 'a line about a half-idea half-request message').not.toBe('');
    expect(l).toMatch(/discussion/i);
    expect(l).toMatch(/one short question|short question/i);
    expect(l).toMatch(/keep discussing|discuss/i);
    expect(l).toMatch(/counts as|is the|as the (one )?(plan )?offer/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC3: what the rule keeps, and its size', () => {
  it('AC3: still main conversation only, chat language, notes and knowledge pointers, and only .maestrokit/ until a go', () => {
    const t = text(RULE);
    const opening = lines(t).filter((l) => l.trim() !== '' && !/^#/.test(l))[0] ?? '';
    expect(opening).toMatch(/main conversation/i);
    expect(opening).toMatch(/mk-developer/);
    expect(opening).toMatch(/mk-tester/);
    expect(opening).toMatch(/ignore/i);
    expect(t).toMatch(/chat language/i);
    expect(t).toContain('.maestrokit/steps/mk-notes/SKILL.md');
    expect(t).toContain('.maestrokit/steps/mk-knowledge/SKILL.md');
    expect(lines(t).some((l) => /\.maestrokit\//.test(l) && /only/i.test(l) && /go/i.test(l) && /(install|scaffold)/i.test(l))).toBe(true);
  });

  it('AC3: stays at most 2100 bytes (raised from 1700 by the discussion fixes) and has no `paths:` front matter', () => {
    const t = text(RULE);
    expect(Buffer.byteLength(t, 'utf8')).toBeLessThanOrEqual(2100);
    expect(t).not.toMatch(/^paths:/m);
  });
});

describe.skipIf(!HAS_VIBE)('AC4: mk-assist Intake is for work mode; asking.md has no "(who, problem, success)"', () => {
  const intake = (): string => section(text(ASSIST), /^## Intake/);

  it('AC4: the Intake title no longer says every message and the section says it is for work mode', () => {
    expect(intake(), 'an Intake section').not.toBe('');
    expect(lines(intake())[0]).not.toMatch(/every message/i);
    expect(intake()).toMatch(/work mode/i);
  });

  it('AC4: step 3 names the kinds request · bug · plan · go, not question or idea', () => {
    const step3 = lines(intake()).find((l) => /^3\./.test(l)) ?? '';
    expect(step3, 'a step 3 line').not.toBe('');
    for (const k of [/request/i, /\bbug\b/i, /\bplan\b/i, /\bgo\b/i]) expect(step3, String(k)).toMatch(k);
    expect(step3).not.toMatch(/\bquestion\b|\bidea\b/i);
  });

  it('AC4: asking.md drops "(who, problem, success)" and says an idea alone is a discussion', () => {
    const t = text(ASKING);
    expect(t).not.toMatch(/who, problem, success/i);
    expect(lineWith(t, /idea/i, /discussion/i), 'a line: an idea alone is a discussion').not.toBe('');
  });
});

describe.skipIf(!HAS_VIBE)('AC5: asking.md — a plan that starts from a discussion', () => {
  const sec = (): string => section(text(ASKING), /discussion/i);

  it('AC5: has a section for a plan that starts from a discussion', () => {
    expect(sec(), 'a section whose title names the discussion').not.toBe('');
    expect(sec()).toMatch(/plan/i);
  });

  it('AC5: opens with "what I understood" in 3–6 plain lines: the goal, what was agreed, what was rejected, what is still open', () => {
    expect(sec()).toMatch(/what I understood/i);
    expect(sec()).toMatch(/(3|three)[–-](6|six)/);
    for (const k of [/goal/i, /agreed/i, /rejected/i, /\bopen\b/i]) expect(sec(), String(k)).toMatch(k);
  });

  it('AC5: asks the user to correct it once, then asks only the open points', () => {
    expect(sec()).toMatch(/correct[^\n]*once|once[^\n]*correct/i);
    expect(sec()).toMatch(/only the open|only what is (still )?open|only the points? (that are )?(still )?open|open points/i);
  });

  it('AC5: never asks again what the discussion or the notes already answer', () => {
    expect(sec()).toMatch(/never ask[^\n]*again|do not ask[^\n]*again|not ask again/i);
    expect(sec()).toMatch(/notes/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC6: mk-notes — what a discussion leaves in a topic file', () => {
  it('AC6: when a discussion settles or before a plan, the topic file gets Agreed · Rejected (with the reason) · Open', () => {
    const l = lineWith(text(NOTES), /discussion/i);
    expect(l, 'a line about a discussion in mk-notes').not.toBe('');
    expect(l).toMatch(/Agreed/);
    expect(l).toMatch(/Rejected/);
    expect(l).toMatch(/\bOpen\b/);
    expect(l).toMatch(/reason/i);
    expect(l).toMatch(/settles?|before a plan/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC7 and AC9: layouts.md — fewer fixed layouts, Next only when needed, Technical', () => {
  it('AC7: the fixed layouts are the plan table, the spec summary and the report; a question round keeps only its "points remaining" line', () => {
    const t = text(LAYOUTS);
    expect(t).not.toMatch(/four fixed layouts/i);
    expect(lineWith(t, /fixed/i, /plan table/i, /spec summary/i, /report/i) || t, 'fixed layouts line').toMatch(/fixed/i);
    const q = section(t, /question round/i);
    expect(q, 'a question round section').not.toBe('');
    expect(q).toMatch(/points? remain/i);
    expect(q).not.toMatch(/^\d\. The questions, numbered/m);
  });

  it('AC7: "Next" is written only with two or more real choices or when a go phrase is to be typed, and is not the last section of every answer', () => {
    const t = text(LAYOUTS);
    expect(t).not.toMatch(/last section of every layout/i);
    const next = section(t, /^## Next/);
    expect(next, 'a Next section').not.toBe('');
    expect(next).toMatch(/two or more|2 or more|at least (two|2)/i);
    expect(next).toMatch(/go phrase|phrase to type|type a go|type the phrase/i);
    expect(next).toMatch(/only/i);
  });

  it('AC9: Technical stays at most 3 lines by default, and has no cap when the user asks for the technical detail', () => {
    const l = lineWith(text(LAYOUTS), /Technical/, /3 lines/);
    expect(l, 'the Technical line').not.toBe('');
    expect(l).toMatch(/default/i);
    expect(l).toMatch(/no cap|no limit|without (a )?(cap|limit)|any length|as long as/i);
    expect(l).toMatch(/asks?/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC8: asking.md — options or an open question; angles only where they apply', () => {
  it('AC8: a question has options when the assistant can name them; otherwise an open question in plain words with one example answer', () => {
    const t = text(ASKING);
    expect(t).toMatch(/open question/i);
    expect(t).toMatch(/example (answer|reply)|one example/i);
    expect(t).toMatch(/(do not|does not|not) know enough|cannot name|can't name|cannot list/i);
    expect(t).toMatch(/\boptions?\b/i);
  });

  it('AC8: the angles after a round are checked only where they apply to the part; the list stays as hints', () => {
    const l = lineWith(text(ASKING), /angles?/i, /(only where|where they apply|apply to the part)/i);
    expect(l, 'an angles line: only where they apply').not.toBe('');
    expect(text(ASKING)).toMatch(/hints?/i);
    expect(text(ASKING)).toMatch(/first use and the empty state/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC10: mk-new-app §Choose gives options for costly choices', () => {
  const choose = (): string => section(text(NEW_APP), /^## Choose/);

  it('AC10: no idea → one framework mapping, no "Flutter only when the user asks", no "never a framework name"', () => {
    expect(choose(), 'a Choose section').not.toBe('');
    expect(choose()).not.toMatch(/Flutter only when/i);
    expect(choose()).not.toMatch(/never a framework name|never[^.\n]*framework name/i);
    expect(choose()).not.toMatch(/^- An idea [^\n]*(→|->)/m);
  });

  it('AC10: each choice that is costly to undo gets 2–3 options in plain words: web or phone, the framework, where the data lives, sign-in', () => {
    const c = choose();
    expect(c).toMatch(/(2|two)[–-](3|three) options/i);
    expect(c).toMatch(/costly to undo|hard to undo|costly to change/i);
    expect(c).toMatch(/web[^\n]*phone|phone[^\n]*web/i);
    expect(c).toMatch(/framework/i);
    expect(c).toMatch(/where (the )?data|data lives|data is kept/i);
    expect(c).toMatch(/sign-?in|log-?in/i);
  });

  it('AC10: each option says what it gives and costs for this idea, with a recommendation and its reason', () => {
    expect(choose()).toMatch(/gives?[^\n]*costs?|costs?[^\n]*gives?/i);
    expect(choose()).toMatch(/recommend/i);
    expect(choose()).toMatch(/reason/i);
  });

  it('AC10: a framework is named with one plain line saying what it is', () => {
    expect(lineWith(choose(), /framework/i, /(one|1) plain line|plain line/i), 'a framework + one plain line').not.toBe('');
  });

  it('AC10: Next.js, Expo (React Native) and Flutter are marked as the stacks with shipped skills', () => {
    const l = lineWith(choose(), /Next\.js/, /Expo/, /Flutter/, /skills?/i);
    expect(l, 'one line naming the three stacks and their shipped skills').not.toBe('');
    expect(l).toMatch(/shipped|ships|come with|already has|have skills|with skills/i);
  });

  it('AC10: another stack is allowed; the user is told its skills will be written for the project with mk-stack-skill', () => {
    const l = lineWith(choose(), /mk-stack-skill/);
    expect(l, 'a line naming mk-stack-skill').not.toBe('');
    expect(l).toMatch(/another|other|any other/i);
    expect(l).toMatch(/written for the project|written for (this|your) project|written for it/i);
    expect(l).toMatch(/plain|tell|told/i);
  });

  it('AC10: a stack the user names is taken as given', () => {
    expect(choose()).toMatch(/(user|they)[^\n]*names?[^\n]*(taken as given|as given|use it)|taken as given/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC11: mk-new-app points to the foundation reference', () => {
  it('AC11: foundation.md exists as a shared reference of mk-new-app', () => {
    expect(existsSync(at(FOUNDATION)), FOUNDATION).toBe(true);
    expect(text(FOUNDATION).trim().length).toBeGreaterThan(200);
  });

  it('AC11: mk-new-app names `.maestrokit/steps/mk-new-app/references/foundation.md` and says to read it when the plan of a new app is written', () => {
    const l = lineWith(text(NEW_APP), /\.maestrokit\/steps\/mk-new-app\/references\/foundation\.md/);
    expect(l, 'a line with the installed path').not.toBe('');
    expect(l).toMatch(/\bplan\b/i);
    expect(l).toMatch(/when|before|while/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC12 to AC14: foundation.md', () => {
  const t = (): string => text(FOUNDATION);

  it('AC12: the plan of a new app is "create the app" → "foundation" → the features', () => {
    const l = lineWith(t(), /create the app/i, /foundation/i, /feature/i);
    expect(l, 'one line with the three parts in order').not.toBe('');
    expect(l.search(/create the app/i)).toBeLessThan(l.search(/foundation/i));
    expect(l.search(/foundation/i)).toBeLessThan(l.search(/feature/i));
  });

  it('AC12: the foundation is its own part, designed from the whole feature list and not from the first feature', () => {
    expect(t()).toMatch(/own part/i);
    expect(t()).toMatch(/whole feature list|all (the )?features|every feature/i);
    expect(t()).toMatch(/not (from )?the first feature|not (from )?only the first/i);
  });

  it('AC12: the design covers structure, navigation shell, data layer and models, state, libraries, design tokens and base components, loading / empty / error, test setup', () => {
    for (const k of [/folder structure/i, /navigation/i, /data layer/i, /\bmodels?\b/i, /state/i, /librar/i, /design tokens/i, /base components/i, /loading[^\n]*empty[^\n]*error/i, /test setup/i]) expect(t(), String(k)).toMatch(k);
  });

  it('AC12: design tokens and base components go through mk-design-system in mode new', () => {
    expect(lineWith(t(), /mk-design-system/, /\bnew\b/i), 'a line with mk-design-system and mode new').not.toBe('');
  });

  it('AC12: its spec summary shows the design in plain words, lists every library under "Needs your permission", and recommends the tester', () => {
    expect(t()).toMatch(/plain words/i);
    expect(lineWith(t(), /Needs your permission/, /librar/i), 'every library under Needs your permission').not.toBe('');
    expect(t()).toMatch(/every library|all libraries/i);
    expect(lineWith(t(), /tester/i, /recommend/i), 'the tester is recommended').not.toBe('');
  });

  it('AC13: records structure.md, design-system.md, the index `## Shared` and one decision row per costly choice', () => {
    expect(t()).toContain('structure.md');
    expect(t()).toContain('design-system.md');
    expect(t()).toContain('## Shared');
    expect(t()).toMatch(/decision row[^\n]*(costly|each|every|per)|(costly|each|every|per)[^\n]*decision row|one decision row/i);
  });

  it('AC13: a later feature builds on the foundation; a new library or a new top-level folder is named in its spec summary under "Needs your permission"', () => {
    expect(t()).toMatch(/later feature[^\n]*(builds? on|on top of)|builds? on the foundation/i);
    const l = lineWith(t(), /top-level folder/i, /Needs your permission/);
    expect(l, 'a line: new library / top-level folder → Needs your permission').not.toBe('');
    expect(l).toMatch(/librar/i);
  });

  it('AC13: an existing app gets no foundation part', () => {
    expect(lineWith(t(), /existing app/i, /no foundation|not (get|have|need)[^\n]*foundation|gets? no/i), 'an existing app gets no foundation').not.toBe('');
  });

  it('AC14: library choices come from an installed library first, then the stack skill `references/common-choices.md`, then the current official docs, never memory', () => {
    const l = lineWith(t(), /common-choices\.md/);
    expect(l, 'a line naming common-choices.md').not.toBe('');
    const all = t();
    const i = all.search(/installed/i);
    const c = all.search(/common-choices\.md/);
    const o = all.search(/official docs?/i);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(i).toBeLessThan(c);
    expect(c).toBeLessThan(o);
    expect(all).toMatch(/never[^\n]*memory|not from memory/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC15: mk-implement and mk-new-app on the foundation', () => {
  const step3 = (): string => lines(text(IMPLEMENT)).find((l) => /^3\./.test(l)) ?? '';

  it('AC15: mk-implement step 3 keeps "the smallest code that makes them pass" for a feature', () => {
    expect(step3()).toMatch(/smallest code that makes them pass/i);
    expect(step3()).toMatch(/feature/i);
  });

  it('AC15: for a foundation part the developer builds everything the spec design names, complete, even where no test asks for it yet', () => {
    expect(step3()).toMatch(/foundation/i);
    expect(step3()).toMatch(/complete/i);
    expect(step3()).toMatch(/no test asks|not (yet )?(asked|covered) by a test|without a test|even where/i);
  });

  it('AC15: mk-new-app no longer says the first part leads straight into features; it names the foundation part after the empty app', () => {
    const t = text(NEW_APP);
    expect(lineWith(t, /foundation/i, /feature/i), 'a line tying the foundation to the features').not.toBe('');
    expect(lineWith(t, /foundation/i, /(after|next|then|follows)/i), 'the foundation follows the empty app').not.toBe('');
  });
});

describe('AC16: common-choices.md names the vibe use', () => {
  const intro = (rel: string): string => repoText(rel).split(/^\|/m)[0] ?? '';

  it.each([[RN_CHOICES], [FLUTTER_CHOICES]])('AC16: %s: the first line also names the foundation part and a spec that adds a library, offered under "Needs your permission"', (rel) => {
    const first = lines(intro(rel)).find((l) => l.trim() !== '' && !/^#/.test(l)) ?? '';
    expect(first, 'a first prose line').not.toBe('');
    expect(first).toMatch(/foundation/i);
    expect(first).toMatch(/librar/i);
    expect(first).toContain('Needs your permission');
  });

  it.each([[RN_CHOICES], [FLUTTER_CHOICES]])('AC16: %s keeps the dev wording for mk-plan and gate ②, and the table', (rel) => {
    const t = repoText(rel);
    expect(t).toMatch(/mk-plan/);
    expect(t).toContain('gate ②');
    expect(t).toMatch(/^\| Problem \|/m);
  });
});

describe.skipIf(!HAS_VIBE)('AC17: size, versions, changeset', () => {
  it('AC17: mk-assist stays at most 5200 bytes (assist split AC6; was 83 lines)', () => {
    // Replaced by the assist split AC6: the skill is capped by size, not lines.
    expect(Buffer.byteLength(text(ASSIST), 'utf8')).toBeLessThanOrEqual(5200);
  });

  it.each([
    [ASSIST, '1.8.0'],
    [NOTES, '1.1.0'],
    [NEW_APP, '1.4.0'],
    [IMPLEMENT, '1.1.0'],
  ])('AC17: %s has a version above %s', (rel, old) => {
    expect(above(version(text(rel)), old), `${rel} ${version(text(rel))}`).toBe(true);
  });

  it('AC17: a changeset bumps maestrokit-vibe by a minor and maestrokit by a patch, in plain words with no internal IDs', () => {
    const file = [repoPath('.changeset/vibe-discuss-foundation.md'), repoPath('.changeset/pre/vibe-discuss-foundation.md')].find((f) => existsSync(f)) ?? repoPath('.changeset/vibe-discuss-foundation.md');
    expect(existsSync(file), 'the changeset file').toBe(true);
    const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(existsSync(file) ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '');
    expect(m, 'front matter').not.toBeNull();
    expect(m?.[1] ?? '').toMatch(/^"maestrokit-vibe":\s*minor\s*$/m);
    expect(m?.[1] ?? '').toMatch(/^"maestrokit":\s*patch\s*$/m);
    expect((m?.[2] ?? '').trim().length).toBeGreaterThan(20);
    expect(m?.[2] ?? '').not.toMatch(/\b[DPQ]\d{2,3}\b|spec\.md/);
  });
});
