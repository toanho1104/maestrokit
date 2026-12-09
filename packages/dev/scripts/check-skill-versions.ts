// Dev script (npm run check:skills, CI): every product skill has a valid version, bumped when
// its content changed since the last release tag. Not published.
import { checkSkillVersions } from '@maestrokit/core/checks/skill-versions.js';

const report = await checkSkillVersions(process.cwd());
const base = report.tag === null ? 'no release tag yet: format check only' : `compared with ${report.tag}`;
for (const p of report.problems) {
  const detail = p.kind === 'not-bumped' ? ` (released ${p.released}, now ${p.current})` : '';
  process.stderr.write(`✖ ${p.kind}: ${p.skill} — ${p.dir}${detail}\n`);
}
process.stdout.write(`${report.checked} skills checked, ${report.problems.length} problem(s); ${base}\n`);
process.exitCode = report.problems.length === 0 ? 0 : 1;
