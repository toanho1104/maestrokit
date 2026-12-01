import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'tinyglobby';
import { parse } from 'yaml';
import { MaestroError } from './errors.js';
import type { ProjectManifest } from './schemas/manifest.js';
import type { Pubspec } from './schemas/pubspec.js';
import { StackProfileSchema, type StackProfile } from './schemas/stack.js';

export interface DetectedStack {
  readonly id: string;
  readonly variant: string;
  readonly profile: StackProfile;
}

const sources = new WeakMap<StackProfile, string>();

/** Absolute path of the stack.yaml a profile was loaded from (init copies it, BR5). */
export function profileSource(profile: StackProfile): string | undefined {
  return sources.get(profile);
}

/** Every `tech/frameworks/<fw>/stack.yaml`, then every `tech/languages/<lang>/stack.yaml`, each group sorted by path. */
export async function loadStackProfiles(contentRoot: string): Promise<StackProfile[]> {
  // frameworks first, then languages (spec dart-plugin-basic P2)
  const files = [
    ...(await glob('tech/frameworks/*/stack.yaml', { cwd: contentRoot })).sort(),
    ...(await glob('tech/languages/*/stack.yaml', { cwd: contentRoot })).sort(),
  ];
  const profiles: StackProfile[] = [];
  for (const file of files) {
    const parsed = StackProfileSchema.safeParse(parse(await readFile(path.join(contentRoot, file), 'utf8')));
    if (!parsed.success) {
      throw new MaestroError('PACKAGE_CONTENT_INVALID', `Invalid stack profile ${file}`, { cause: parsed.error });
    }
    sources.set(parsed.data, path.join(contentRoot, file));
    profiles.push(parsed.data);
  }
  return profiles;
}

const isMapping = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What a pubspec describes: a Flutter app, a Flutter plugin, or anything else (pure Dart) (BR1, P3). */
export function pubspecKind(p: Pubspec): 'app' | 'plugin' | 'dart' {
  const flutterDep = isMapping(p.dependencies) ? p.dependencies.flutter : undefined;
  if (!isMapping(flutterDep) || flutterDep.sdk !== 'flutter') return 'dart';
  return isMapping(p.flutter) && isMapping(p.flutter.plugin) ? 'plugin' : 'app';
}

function firstVariant(profile: StackProfile, has: (name: string) => boolean, plugin = false): DetectedStack | null {
  for (const [variant, spec] of Object.entries(profile.variants)) {
    const d = spec.detect;
    const hit = 'otherwise' in d ? true : 'flutter_plugin' in d ? plugin : has(d.dependency);
    if (hit) return { id: profile.id, variant, profile };
  }
  return null;
}

/**
 * package.json profiles first (BR7), then pubspec.yaml profiles for a Flutter app (BR1);
 * first matching variant wins (BR3, D211).
 */
export function detectStack(
  manifest: ProjectManifest | null,
  profiles: readonly StackProfile[],
  pubspec: Pubspec | null = null,
): DetectedStack | null {
  if (manifest !== null) {
    const deps = { ...manifest.dependencies, ...manifest.devDependencies };
    const has = (name: string): boolean => Object.hasOwn(deps, name);
    for (const profile of profiles) {
      if (profile.detect.manifest !== 'package.json' || !has(profile.detect.dependency)) continue;
      const found = firstVariant(profile, has);
      if (found !== null) return found;
    }
  }
  if (pubspec !== null) {
    // app / plugin → the Flutter profile, anything else → the Dart profile (spec dart-plugin-basic BR1)
    const kind = pubspecKind(pubspec);
    const sdk = kind === 'dart' ? 'dart' : 'flutter';
    for (const profile of profiles) {
      if (profile.detect.manifest !== 'pubspec.yaml' || profile.detect.sdk !== sdk) continue;
      const found = firstVariant(profile, () => false, kind === 'plugin');
      if (found !== null) return found;
    }
  }
  return null;
}
