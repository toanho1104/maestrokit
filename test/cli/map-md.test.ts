// `maestrokit map` prints the code-map md line and `--json` counts (BR3, AC4).
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setupCodeProject, type CodeProject } from '../helpers/code-project.js';
import { runCli } from '../helpers/run-cli.js';
import { exists, removeDir } from '../helpers/temp.js';

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});
async function project(): Promise<CodeProject> {
  const p = await setupCodeProject();
  cleanup.push(p.root);
  return p;
}
const LINE = /^code map: (\d+) md written, (\d+) deleted → (.+)$/m;

describe('maestrokit map — code map md (CLI)', () => {
  it('AC4: prints `code map: N md written, M deleted → <dir>`; a second run prints 0 written, 0 deleted', async () => {
    const p = await project();
    const first = await runCli(['map'], { cwd: p.dir });
    expect(first.exitCode, first.stderr).toBe(0);
    const m1 = LINE.exec(first.stdout);
    expect(m1, first.stdout).not.toBeNull();
    expect(Number(m1?.[1])).toBeGreaterThan(0);
    expect(m1?.[2]).toBe('0');
    expect(path.normalize(m1?.[3] ?? '')).toBe(path.join(p.dir, '.maestrokit', 'knowledge', 'code-map'));
    expect(await exists(p.abs('.maestrokit/knowledge/code-map/src-components.md'))).toBe(true);
    const second = await runCli(['map'], { cwd: p.dir });
    expect(LINE.exec(second.stdout)?.slice(1, 3)).toEqual(['0', '0']);
  });

  it('AC4: --json adds mdWritten and mdDeleted, still one JSON object', async () => {
    const p = await project();
    const r = await runCli(['map', '--json'], { cwd: p.dir });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout.trim().split('\n')).toHaveLength(1);
    const data = JSON.parse(r.stdout) as Record<string, unknown>;
    expect(typeof data.mdWritten).toBe('number');
    expect(data.mdWritten).toBeGreaterThan(0);
    expect(data.mdDeleted).toBe(0);
  });
});
