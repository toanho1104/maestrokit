import { describe, expect, it } from 'vitest';
import { splitFrontmatter } from '@maestrokit/core/frontmatter.js';

describe('splitFrontmatter', () => {
  it('TC-FM1: splits LF frontmatter and parses YAML', () => {
    const parsed = splitFrontmatter('---\nname: zustand\ntier: 3\nlibraries: [zustand]\n---\n# Body\n');
    expect(parsed?.data).toEqual({ name: 'zustand', tier: 3, libraries: ['zustand'] });
    expect(parsed?.body).toContain('# Body');
  });

  it('TC-FM2: accepts CRLF line endings (Windows checkouts)', () => {
    const parsed = splitFrontmatter('---\r\nname: a\r\nversion: 1.0.0\r\n---\r\nbody\r\n');
    expect(parsed?.data).toEqual({ name: 'a', version: '1.0.0' });
    expect(parsed?.body).toContain('body');
  });

  it('TC-FM3: returns null when there is no frontmatter', () => {
    expect(splitFrontmatter('# Just a heading\n')).toBeNull();
  });

  it('TC-FM4: keeps a version string as a string (1.0.0 is not a number)', () => {
    const parsed = splitFrontmatter('---\nversion: 1.0.0\n---\n');
    expect((parsed?.data as { version: unknown }).version).toBe('1.0.0');
  });
});

describe('splitFrontmatter edge cases', () => {
  it('returns null when the closing --- line is missing', () => {
    expect(splitFrontmatter('---\nname: a\n# no close\n')).toBeNull();
  });

  it('treats an empty frontmatter block as an empty object', () => {
    expect(splitFrontmatter('---\n---\nbody')).toEqual({ data: {}, body: 'body' });
  });

  it('accepts a UTF-8 BOM and keeps the body bytes after the closing line', () => {
    expect(splitFrontmatter('\uFEFF---\nname: a\n---\n\n# T\r\n')).toEqual({ data: { name: 'a' }, body: '\n# T\r\n' });
  });

  it('does not take a --- inside a YAML value as the closing line', () => {
    expect(splitFrontmatter('---\ndescription: a --- b\n---\nx')?.data).toEqual({ description: 'a --- b' });
  });

  it('throws on invalid YAML so the caller can name the file', () => {
    expect(() => splitFrontmatter('---\nname: [unclosed\n---\n')).toThrow();
  });
});
