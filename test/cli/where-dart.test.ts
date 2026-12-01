import { afterEach, describe, expect, it } from 'vitest';
import type { CodeProject } from '../helpers/code-project.js';
import { setupDartProject } from '../helpers/dart-project.js';
import { runCli } from '../helpers/run-cli.js';
import { exists, readJson, removeDir } from '../helpers/temp.js';

// spec 2026-12-01-dart-reader · AC4 (map CLI), AC5 (where CLI) on fixtures/flutter-app.
const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(stack: boolean): Promise<CodeProject> {
  const p = await setupDartProject({ stack });
  cleanup.push(p.root);
  return p;
}

describe.each([true, false])('maestrokit map / where in a Flutter app (CLI) — stack.yaml=%s', (stack) => {
  it('AC4: map → exit 0 and files.json with reader dart-regex', async () => {
    const p = await project(stack);
    const r = await runCli(['map'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    const file = p.abs('.maestrokit/knowledge/map/files.json');
    expect(await exists(file)).toBe(true);
    const m = await readJson<{ reader?: string; files: { path: string }[] }>(file);
    expect(m.reader).toBe('dart-regex');
    expect(m.files.every((f) => /^(lib|test)\/.+\.dart$/.test(f.path))).toBe(true);
  });

  it('AC5: where CounterPage → the defining file, the direct importer and the importer through the barrel, exit 0', async () => {
    const p = await project(stack);
    const r = await runCli(['where', 'CounterPage'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    for (const f of ['lib/src/counter/counter_page.dart', 'test/counter_page_test.dart', 'lib/main.dart']) expect(r.stdout, f).toContain(f);
    expect(r.stdout).not.toContain('lib/src/routes.dart');
    expect(r.stdout).not.toContain('settings_page.dart');
    expect(r.stdout).not.toContain('no export named');
  });

  it('AC5: where _CounterPageState (private) → no export named _CounterPageState, exit 0', async () => {
    const p = await project(stack);
    const r = await runCli(['where', '_CounterPageState'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('no export named _CounterPageState');
  });
});
