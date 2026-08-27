/**
 * Cordis plugin: registers the {@link WorktreeCwdResolver} under the
 * `worktreeResolver` context key so out-of-process subagent providers can
 * isolate each run in its own git worktree.
 *
 * @module @deepseek-ai/dsh-subagent-worktree
 */

import { Context } from '@deepseek-ai/cordis'
import { WorktreeCwdResolver, type GitRunner, type WorktreeResolverConfig } from './resolver.ts'
import './invariant.ts'

export const name = 'subagent-worktree'
export const inject = ['loader']

/** Resolved configuration for the worktree resolver service. */
export interface Config {
  /** Override the directory worktrees are created under (relative to repo). */
  baseDir?: string
  /** Inject a fake git runner (tests only). */
  git?: GitRunner
}

/**
 * Register the worktree resolver as a context effect.
 * @param ctx - the Cordis context.
 * @param config - optional base directory / git runner override.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.effect(() => {
    const resolverConfig: WorktreeResolverConfig = {}
    if (config.baseDir !== undefined) resolverConfig.baseDir = config.baseDir
    if (config.git !== undefined) resolverConfig.git = config.git
    const resolver = new WorktreeCwdResolver(resolverConfig)
    // Attach to the context so providers can read `ctx.worktreeResolver`.
    ;(ctx as unknown as { worktreeResolver: WorktreeCwdResolver }).worktreeResolver = resolver
    return () => {
      delete (ctx as unknown as { worktreeResolver?: WorktreeCwdResolver }).worktreeResolver
    }
  })
}
