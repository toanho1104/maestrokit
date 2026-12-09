import { describe, expect, it } from 'vitest';
import type { ProjectFacts } from '@maestrokit/core/detect.js';
import { suggestSkills, type DetectRule } from '@maestrokit/core/skill-detect.js';

// suggestSkills: a skill's own `detect:` conditions against the project facts (BR4, BR5; AC4).

const facts: ProjectFacts = {
  files: 13,
  languages: [
    { name: 'TypeScript', files: 6, share: 60, folders: ['mobile/src', 'mobile/app'] },
    { name: 'Go', files: 3, share: 30, folders: ['backend/internal', 'backend/cmd'] },
    { name: 'Python', files: 1, share: 10, folders: ['scripts/tools'] },
  ],
  manifests: [
    { path: 'mobile/package.json', kind: 'package.json', dependencies: ['expo', 'jest', 'react-native'] },
    { path: 'backend/go.mod', kind: 'go.mod', dependencies: [] },
  ],
};

describe('suggestSkills (AC4, BR4, BR5)', () => {
  it.each([
    ['share 60 % ≥ min_share 60 → suggested', 60, ['ts-core']],
    ['share 60 % < min_share 70 → not suggested', 70, []],
  ])('AC4: files rule, %s', (_label, minShare, expected) => {
    const skills: { name: string; detect: DetectRule[] }[] = [{ name: 'ts-core', detect: [{ files: ['.ts', '.tsx'], min_share: minShare }] }];
    const out = suggestSkills(skills, facts, new Set());
    expect(out.map((s) => s.skill)).toEqual(expected);
    for (const s of out) expect(s.reason.trim()).not.toBe('');
  });

  it('AC4: a package.json dependency suggests with the manifest path and dependency in the reason; no detect, no match or installed → not suggested', () => {
    const skills: { name: string; detect: DetectRule[] }[] = [
      { name: 'rn-core', detect: [{ manifest: 'package.json', dependency: 'react-native' }] },
      { name: 'expo-core', detect: [{ manifest: 'package.json', dependency: 'expo' }] },
      { name: 'flutter-core', detect: [{ manifest: 'pubspec.yaml', sdk: 'flutter', not_plugin: true }] },
      { name: 'no-detect', detect: [] },
    ];
    const out = suggestSkills(skills, facts, new Set(['expo-core']));
    expect(out.map((s) => s.skill)).toEqual(['rn-core']);
    expect(out[0]?.reason).toContain('mobile/package.json');
    expect(out[0]?.reason).toContain('react-native');
  });
});
