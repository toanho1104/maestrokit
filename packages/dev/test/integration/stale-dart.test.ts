import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runStale } from '@maestrokit/core/knowledge.js';
import { checkStructure } from '@maestrokit/core/structure.js';
import { gitCommitAll, gitInit } from '../helpers/git.js';
import { byModule, setupKnowledgeProject, type KnowledgeProject } from '../helpers/knowledge-project.js';
import { FLUTTER_APP_PUBSPEC, FLUTTER_PROFILE_PATH } from '../helpers/pubspec.js';
import { makeTempDir, removeDir, writeText } from '../helpers/temp.js';
import { maestrokit } from '../../src/edition.js';

// Dart reader · AC6: stale DEP-CHANGED with Dart notes; check-structure with .dart files.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

// lib/src/data/api.dart ← repo.dart (package: URI) ← view.dart (relative URI, other note); widget.dart imports nothing of ours.
const DART_SRC: Record<string, string> = {
  'pubspec.yaml': FLUTTER_APP_PUBSPEC, // name: my_app
  'lib/src/data/api.dart': "class Api {\n  Future<String> get() async => 'ok';\n}\n",
  'lib/src/data/repo.dart': "import 'package:my_app/src/data/api.dart';\n\nclass Repo {\n  final Api api = Api();\n}\n",
  'lib/src/ui/view.dart': "import 'package:flutter/widgets.dart';\nimport '../data/repo.dart' show Repo;\n\nclass View {\n  final Repo repo = Repo();\n}\n",
  'lib/src/ui/widget.dart': "import 'package:flutter/widgets.dart';\n\nclass Plain {}\n",
};

async function project(o: { stack: boolean }): Promise<KnowledgeProject> {
  const files = { ...DART_SRC };
  if (o.stack) files['.maestrokit/stack.yaml'] = await readFile(FLUTTER_PROFILE_PATH, 'utf8');
  const p = await setupKnowledgeProject(files);
  cleanup.push(p.root);
  await p.note('data', ['lib/src/data/api.dart', 'lib/src/data/repo.dart']);
  await p.note('ui', ['lib/src/ui/view.dart', 'lib/src/ui/widget.dart']);
  return p;
}

describe.each([true, false])('runStale — DEP-CHANGED with Dart notes (AC6) — stack.yaml=%s', (stack) => {
  it('AC6: changed api.dart makes repo.dart (package:my_app import) DEP-CHANGED', async () => {
    const p = await project({ stack });
    await p.write('lib/src/data/api.dart', 'class Api {}\n');
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(false);
    expect(byModule(r.modules, 'data')).toMatchObject({ changed: ['lib/src/data/api.dart'], depChanged: ['lib/src/data/repo.dart'] });
    // only direct imports: view.dart → repo.dart → api.dart
    expect(byModule(r.modules, 'ui')?.depChanged).toEqual([]);
  });

  it('AC6: changed repo.dart makes view.dart (relative ../ import, other note) DEP-CHANGED', async () => {
    const p = await project({ stack });
    await p.write('lib/src/data/repo.dart', "import 'package:my_app/src/data/api.dart';\n\nclass Repo {}\n");
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(byModule(r.modules, 'ui')?.depChanged).toEqual(['lib/src/ui/view.dart']);
    expect(byModule(r.modules, 'data')?.depChanged).toEqual([]);
  });

  it('AC6: nothing changed → fresh, depChanged [] everywhere', async () => {
    const p = await project({ stack });
    const r = await runStale({ name: maestrokit.name, cwd: p.dir });
    expect(r.fresh).toBe(true);
    for (const m of r.modules) expect(m.depChanged).toEqual([]);
  });
});

// check-structure is language-neutral today; AC6 pins that a new .dart file under a listed folder passes.
const FLUTTER_STRUCTURE = [
  '# Structure — where files go',
  '',
  '| Kind | Folder |',
  '|---|---|',
  '| Feature screens | `lib/features/<feature>/` |',
  '| Shared widgets | `lib/src/widgets/` |',
  '| App entry | `lib/main.dart` |',
  '',
].join('\n');

describe('checkStructure with .dart files (AC6)', () => {
  async function gitProject(): Promise<{ dir: string; write(rel: string, text?: string): Promise<void> }> {
    const root = await makeTempDir('mk-check-dart-');
    cleanup.push(root);
    const dir = path.join(root, 'project');
    const write = (rel: string, text = 'class X {}\n') => writeText(path.join(dir, ...rel.split('/')), text);
    await write('pubspec.yaml', FLUTTER_APP_PUBSPEC);
    await write('lib/main.dart', "void main() {}\n");
    await gitInit(dir);
    await gitCommitAll(dir, 'base');
    await writeText(path.join(dir, '.git', 'info', 'exclude'), '.maestrokit/\n');
    await write('.maestrokit/knowledge/structure.md', FLUTTER_STRUCTURE);
    return { dir, write };
  }

  it('AC6: a new .dart file under a listed folder passes; one in an unlisted folder is reported', async () => {
    const p = await gitProject();
    await p.write('lib/features/counter/counter_page.dart');
    await p.write('lib/src/widgets/count_label.dart');
    await p.write('lib/random/x.dart');
    const r = await checkStructure({ cwd: p.dir });
    expect(r.found).toBe(true);
    expect([...r.checked].sort()).toEqual(['lib/features/counter/counter_page.dart', 'lib/random/x.dart', 'lib/src/widgets/count_label.dart']);
    expect(r.misses).toEqual(['lib/random/x.dart']);
  });
});
