import { copyFile, lstat, mkdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

type Undo =
  | { readonly kind: 'restore'; readonly target: string; readonly backup: string }
  | { readonly kind: 'remove'; readonly target: string }
  | { readonly kind: 'rmdir'; readonly target: string }
  | { readonly kind: 'mkdir'; readonly target: string };

async function present(p: string): Promise<boolean> {
  try {
    await lstat(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * File-level transaction for update and uninstall (spec update-uninstall P2): every change first moves the original into
 * `.maestrokit-backup-<pid>/` inside the project; `commit` drops the backup, `rollback` puts every original back.
 */
export class FileChanges {
  private readonly backupDir: string;
  private readonly undo: Undo[] = [];
  private backups = 0;

  constructor(private readonly projectDir: string) {
    this.backupDir = path.join(projectDir, `.maestrokit-backup-${String(process.pid)}`);
  }

  private abs(rel: string): string {
    return path.join(this.projectDir, ...rel.split('/'));
  }

  /** Creates the missing parent folders of `target`, remembering them for rollback. */
  private async parents(target: string): Promise<void> {
    const missing: string[] = [];
    for (let dir = path.dirname(target); dir !== this.projectDir && !(await present(dir)); dir = path.dirname(dir)) {
      missing.push(dir);
      if (path.dirname(dir) === dir) break;
    }
    await mkdir(path.dirname(target), { recursive: true });
    for (const dir of missing.reverse()) this.undo.push({ kind: 'rmdir', target: dir });
  }

  /** Moves an existing path into the backup folder and records how to put it back. */
  private async stash(target: string): Promise<void> {
    if (!(await present(target))) return;
    this.backups += 1;
    const backup = path.join(this.backupDir, String(this.backups));
    await mkdir(this.backupDir, { recursive: true });
    await rename(target, backup);
    this.undo.push({ kind: 'restore', target, backup });
  }

  private async put(rel: string, write: (target: string) => Promise<void>): Promise<void> {
    const target = this.abs(rel);
    await this.stash(target);
    await this.parents(target);
    this.undo.push({ kind: 'remove', target });
    await write(target);
  }

  /** Copies `source` to `rel`; the old file, if any, is kept for rollback. */
  async write(rel: string, source: string): Promise<void> {
    await this.put(rel, (target) => copyFile(source, target));
  }

  /** Writes `text` to `rel`; the old file, if any, is kept for rollback. */
  async writeText(rel: string, text: string): Promise<void> {
    await this.put(rel, (target) => writeFile(target, text));
  }

  /** Removes a file (moved to the backup, restored on rollback). */
  async remove(rel: string): Promise<void> {
    await this.stash(this.abs(rel));
  }

  /** Removes a whole folder with everything in it (moved to the backup, restored on rollback). */
  async removeDir(rel: string): Promise<void> {
    await this.stash(this.abs(rel));
  }

  /** Removes a folder only when it is empty; a folder that still holds files is left alone. */
  async removeDirIfEmpty(rel: string): Promise<boolean> {
    const target = this.abs(rel);
    try {
      await rmdir(target);
    } catch {
      return false;
    }
    this.undo.push({ kind: 'mkdir', target }); // an empty folder is recreated on rollback
    return true;
  }

  /** Keeps the changes: the backup folder is deleted. */
  async commit(): Promise<void> {
    await rm(this.backupDir, { recursive: true, force: true });
    this.undo.length = 0;
  }

  /** Undoes every change, newest first; returns the paths it could not restore. */
  async rollback(): Promise<string[]> {
    const failed: string[] = [];
    for (const step of this.undo.reverse()) {
      try {
        if (step.kind === 'remove') await rm(step.target, { recursive: true, force: true });
        else if (step.kind === 'rmdir') await rmdir(step.target).catch(() => undefined);
        else if (step.kind === 'mkdir') await mkdir(step.target, { recursive: true });
        else {
          await mkdir(path.dirname(step.target), { recursive: true });
          await rename(step.backup, step.target);
        }
      } catch {
        failed.push(step.target);
      }
    }
    this.undo.length = 0;
    if (failed.length === 0) await rm(this.backupDir, { recursive: true, force: true });
    return failed;
  }
}
