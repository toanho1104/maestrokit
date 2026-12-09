import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyCommand } from '@maestrokit/core/commands/verify.js';
import { createTestIo } from '../helpers/io.js';
import { removeDir } from '../helpers/temp.js';
import { pathWith, setupVerifyProject, type VerifyProject } from '../helpers/verify-project.js';
import { testPackageInfo } from '../helpers/project.js';

// A known unread error line that holds a temp folder path or a hex id changes on every run;
// the step must still pass as pre-existing. Each script is `node emit.js <file> [code]`.
const EMIT_JS = `const fs = require('node:fs');
const [file, code = '1'] = process.argv.slice(2);
const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
process.stdout.write(text);
process.exit(text.trim() === '' ? 0 : Number(code));
`;
const SCRIPTS = { typecheck: 'node emit.js tc.txt 2', lint: 'node emit.js lint.txt 1', test: 'node emit.js test.txt 1' };
const TS_A = "src/a.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\n";

const cleanup: string[] = [];
let savedPath: string | undefined;
beforeEach(() => {
  savedPath = process.env.PATH;
});
afterEach(async () => {
  process.env.PATH = savedPath;
  for (const d of cleanup.splice(0)) await removeDir(d);
});

async function project(tc: string): Promise<VerifyProject> {
  const p = await setupVerifyProject({ scripts: SCRIPTS });
  cleanup.push(p.root);
  process.env.PATH = pathWith(p.binDir);
  await writeFile(path.join(p.dir, 'emit.js'), EMIT_JS);
  await writeFile(path.join(p.dir, 'tc.txt'), tc);
  return p;
}
async function run(p: VerifyProject, flags: { json?: boolean; saveBaseline?: boolean } = {}) {
  const t = createTestIo(p.dir);
  const code = await verifyCommand({ pkg: await testPackageInfo(), cwd: p.dir, io: t.io, signal: new AbortController().signal, json: flags.json === true, saveBaseline: flags.saveBaseline === true });
  return { code, stdout: t.stdout() };
}
interface JsonStep { name: string; status: string; preExisting: number; unread: string[] }
async function typecheckStep(p: VerifyProject): Promise<{ code: number; step: JsonStep | undefined }> {
  const r = await run(p, { json: true });
  return { code: r.code, step: (JSON.parse(r.stdout) as { steps: JsonStep[] }).steps.find((s) => s.name === 'typecheck') };
}

describe('verify — unread lines with temp paths and hex ids', () => {
  it.each([
    ['a /tmp/ path', 'Error: cannot open /tmp/tmp.AbCdEf/out.log', 'Error: cannot open /tmp/tmp.QwErTy/out.log'],
    ['a macOS /var/folders/ path', 'Error: cannot open /var/folders/_1/xy_z/T/abcDEF/out.log', 'Error: cannot open /var/folders/k9/pq_r/T/ghiJKL/out.log'],
    ['a Windows Temp path', 'Error: cannot open C:\\Users\\me\\AppData\\Local\\Temp\\abcXYZ\\out.log', 'Error: cannot open C:\\Users\\me\\AppData\\Local\\Temp\\qrsUVW\\out.log'],
    ['a hex id', 'Error: request 9f3ac2e1b7 failed', 'Error: request 0b1d77ffe2 failed'],
  ])('AC5: baseline with an unread line holding %s, then another one → pass as pre-existing, exit 0', async (_kind, before, after) => {
    const p = await project(`${TS_A}${before}\n`);
    await run(p, { saveBaseline: true });
    await writeFile(path.join(p.dir, 'tc.txt'), `${TS_A}${after}\n`);
    const { code, step } = await typecheckStep(p);
    expect(step).toMatchObject({ status: 'pass', preExisting: 1 });
    expect(code).toBe(0);
  });

  it('AC5 (AC3 guard): an unread line with another file name still fails', async () => {
    const p = await project(`${TS_A}Error: cannot open config.json\n`);
    await run(p, { saveBaseline: true });
    await writeFile(path.join(p.dir, 'tc.txt'), `${TS_A}Error: cannot open package.json\n`);
    const { code, step } = await typecheckStep(p);
    expect(step?.status).toBe('fail');
    expect(code).toBe(1);
  });
});
