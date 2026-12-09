// Must import nothing: dist/cli.js runs this before any dependency is loaded,
// possibly on a Node.js version too old to parse the rest of the CLI.

/** Lowest supported Node.js version; `engines.node` in package.json mirrors it. */
export const MIN_NODE: { readonly major: number; readonly minor: number } = { major: 22, minor: 12 };

/** null when `version` (e.g. "18.19.0" from process.versions.node) is supported; else the stderr line. */
export function nodeVersionError(version: string, name: string): string | null {
  const [major = 0, minor = 0] = version
    .replace(/^v/, '')
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
  const supported = major > MIN_NODE.major || (major === MIN_NODE.major && minor >= MIN_NODE.minor);
  return supported ? null : `${name} needs Node.js ${MIN_NODE.major}.${MIN_NODE.minor} or newer (found v${version})`;
}
