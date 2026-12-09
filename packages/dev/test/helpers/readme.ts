// README lookups shared by the content tests: a part is a `## <title>` section or a folded
// `<details><summary><title></summary>` block, so a check keeps working when a section is folded.

/**
 * Text of the README part whose `## ` heading or `<summary>` starts with `title`
 * (`exact`: equals it), up to the next `## ` heading or the end of its `<details>` block.
 * '' when there is none.
 */
export function readmePart(text: string, title: string, exact = false): string {
  const all = text.replace(/\r\n/g, '\n').split('\n');
  const matches = (name: string): boolean => (exact ? name.trim() === title : name.startsWith(title));
  const start = all.findIndex((l) => {
    if (l.startsWith('## ')) return matches(l.slice(3));
    const m = /^\s*<summary>(.*)<\/summary>\s*$/.exec(l);
    return m !== null && matches(m[1]!);
  });
  if (start === -1) return '';
  const folded = !all[start]!.startsWith('## ');
  const end = all.findIndex((l, i) => i > start && (l.startsWith('## ') || (folded && /^\s*<\/details>/.test(l))));
  return all.slice(start, end === -1 ? undefined : end).join('\n');
}
