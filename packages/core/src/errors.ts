export type MaestroErrorCode =
  | 'ALREADY_INSTALLED'
  | 'INVALID_MANIFEST'
  | 'PATH_COLLISION'
  | 'WRITE_FAILED'
  | 'INTERRUPTED'
  | 'PACKAGE_CONTENT_INVALID'
  | 'NOT_INSTALLED'
  | 'CONFIRMATION_REQUIRED'
  | 'NOT_A_GIT_REPO'
  | 'UNKNOWN_SKILL'
  | 'INVALID_CONFIG'
  | 'OLDER_CLI';

/** An expected failure the user can act on; `main` prints it without a stack (NT-10, NT-11). */
export class MaestroError extends Error {
  readonly code: MaestroErrorCode;
  readonly exitCode = 1 as const;
  readonly hint: string | undefined;
  /** Project-relative POSIX paths (collisions, leftovers; directories end in `/`), or an absolute path outside the project (the git exclude file). */
  readonly paths: readonly string[];

  constructor(
    code: MaestroErrorCode,
    message: string,
    options: { hint?: string; paths?: readonly string[]; cause?: unknown } = {},
  ) {
    super(message, 'cause' in options ? { cause: options.cause } : undefined);
    this.name = 'MaestroError';
    this.code = code;
    this.hint = options.hint;
    this.paths = options.paths ?? [];
  }
}
