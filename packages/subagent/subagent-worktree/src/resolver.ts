/**
 * Git-worktree isolation for out-of-process subagents.
 *
 * Each delegated run gets its own `git worktree add` checkout under the
 * parent session's workspace repo, so parallel CLI agents never share a
 * working tree (and never race each other's uncommitted edits). The
 * resolver returns the worktree path as the child cwd; `dispose()`
 * removes the worktree and prunes it.
 *
 * `git` is reached through the {@link GitRunner} interface so tests can
 * substitute an in-memory fake without spawning a real process.
 *
 * @module @deepseek-ai/dsh-subagent-worktree/resolver
 */

import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { isAbsolute, join } from 'node:path'

/** A thin boundary around `git` so it can be faked in tests. */
export interface GitRunner {
  /** Run `git` with `args` in `cwd`; resolve on exit 0, reject on non-zero. */
  run(cwd: string, args: readonly string[]): Promise<void>
}

/** Real `git` runner backed by `child_process.spawn`. */
export const realGitRunner: GitRunner = {
  run(cwd: string, args: readonly string[]): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const child = spawn('git', args as string[], {
        cwd,
        stdio: 'ignore' as const,
      })
      child.on('error', reject)
      child.on('close', (code) => {
        if (code === 0) resolve()
        else reject(new Error(`git ${args.join(' ')} exited with code ${code}`))
      })
    })
  },
}

/** Configuration for {@link WorktreeCwdResolver}. */
export interface WorktreeResolverConfig {
  /** Where worktrees are created (defaults beside the repo under `.dsh-wt/`). */
  baseDir?: string
  /** Git runner override (tests inject a fake). */
  git?: GitRunner
}

/**
 * Resolves a child cwd as a fresh, disposable git worktree of the parent
 * repo, and reclaims it on dispose.
 */
export class WorktreeCwdResolver {
  private readonly baseDir: string
  private readonly git: GitRunner
  private readonly live = new Map<string, string>()

  constructor(config: WorktreeResolverConfig = {}) {
    this.baseDir = config.baseDir ?? '.dsh-wt'
    this.git = config.git ?? realGitRunner
  }

  /**
   * Create a worktree off `parentRepoCwd` and return its path.
   * The worktree directory is random so concurrent runs never collide.
   * @param prefix - diagnostic prefix for errors.
   * @param parentRepoCwd - absolute path to the parent git worktree/repo.
   * @returns the absolute worktree path (registered for later disposal).
   */
  async acquire(prefix: string, parentRepoCwd: string): Promise<string> {
    if (!isAbsolute(parentRepoCwd)) {
      throw new Error(`${prefix}: parent cwd must be absolute: ${parentRepoCwd}`)
    }
    const name = `wt-${randomBytes(4).toString('hex')}`
    const worktreePath = join(parentRepoCwd, this.baseDir, name)
    await fs.mkdir(worktreePath, { recursive: true })
    await this.git.run(parentRepoCwd, ['worktree', 'add', '--detach', worktreePath])
    this.live.set(worktreePath, parentRepoCwd)
    return worktreePath
  }

  /**
   * Remove a previously acquired worktree and prune it from the parent repo.
   * Safe to call twice (idempotent). Unknown paths are ignored.
   * @param worktreePath - the path returned by {@link acquire}.
   */
  async dispose(worktreePath: string): Promise<void> {
    const parentRepoCwd = this.live.get(worktreePath)
    if (parentRepoCwd === undefined) return
    this.live.delete(worktreePath)
    await this.git.run(parentRepoCwd, ['worktree', 'remove', '--force', worktreePath])
    await this.git.run(parentRepoCwd, ['worktree', 'prune'])
    try {
      await fs.rmdir(join(parentRepoCwd, this.baseDir))
    } catch {
      // The base dir may still hold other live worktrees; leave it.
    }
  }
}
