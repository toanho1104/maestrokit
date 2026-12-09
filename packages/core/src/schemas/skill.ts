import semver from 'semver';
import { z } from 'zod';

export interface SkillFrontmatter {
  name: string;
  description: string;
  kind: 'role' | 'core' | 'lib';
  tier: 1 | 2 | 3;
  version: string;
  language?: string;
  frameworks?: string[];
  ecosystem?: 'npm' | 'pub';
  variant?: string;
  libraries?: string[];
  version_range?: string;
  aliases?: string[];
  inspired_by?: string[];
  detect?: DetectRule[];
}

/** One condition of a stack skill's `detect:`; any matching condition suggests the skill (BR4). */
export type DetectRule =
  | { files: string[]; min_share?: number }
  | { manifest: 'package.json'; dependency: string }
  | { manifest: 'pubspec.yaml'; sdk: 'flutter'; not_plugin?: boolean };

export const DetectRuleSchema: z.ZodType<DetectRule> = z.union([
  z.strictObject({ files: z.array(z.string().min(1)).min(1), min_share: z.number().min(0).max(100).exactOptional() }),
  z.strictObject({ manifest: z.literal('package.json'), dependency: z.string().min(1) }),
  z.strictObject({ manifest: z.literal('pubspec.yaml'), sdk: z.literal('flutter'), not_plugin: z.boolean().exactOptional() }),
]);

const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Frontmatter of a product skill (skill-authoring format); keys it does not know pass through. */
export const SkillFrontmatterSchema: z.ZodType<SkillFrontmatter> = z
  .looseObject({
    name: z.string().regex(SKILL_NAME, 'name must be kebab-case'),
    description: z.string().min(1),
    kind: z.enum(['role', 'core', 'lib']),
    tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    version: z.string().refine((v) => semver.valid(v) !== null, 'version must be semver (e.g. 1.0.0)'),
    language: z.string().exactOptional(),
    frameworks: z.array(z.string()).exactOptional(),
    ecosystem: z.enum(['npm', 'pub']).exactOptional(),
    variant: z.string().exactOptional(),
    libraries: z.array(z.string().min(1)).min(1).exactOptional(),
    version_range: z
      .string()
      .refine((r) => semver.validRange(r) !== null, 'version_range must be a semver range')
      .exactOptional(),
    aliases: z.array(z.string()).exactOptional(),
    inspired_by: z.array(z.string()).exactOptional(),
    detect: z.array(DetectRuleSchema).min(1).exactOptional(),
  })
  .refine(
    (skill) =>
      skill.kind !== 'lib' ||
      (skill.ecosystem !== undefined && skill.libraries !== undefined && skill.version_range !== undefined),
    { message: 'a lib skill needs ecosystem, libraries and version_range' },
  );
