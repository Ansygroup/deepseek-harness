/**
 * Fixed Claude Code one-shot subagent provider. Every accepted run invokes
 * the official Agent SDK in the delegating Session's workspace and places
 * the SDK-spawned real CLI under the shared subprocess owner.
 *
 * When the `subagent-worktree` plugin is loaded, each run is isolated in
 * its own git worktree (acquired here, disposed after the child exits) so
 * parallel Claude Code runs never share a working tree.
 *
 * @module @deepseek-ai/dsh-subagent-claude-code
 */

import { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import {
  assertPositiveFinite,
  NO_START_CAPABILITIES,
  resolveChildCwd,
  type ResolvedSubagentStartRequest,
  type SubagentCapabilities,
  type SubagentProvider,
} from '@deepseek-ai/dsh-subagent'
import {
  DEFAULT_DISPOSE_GRACE_MS,
  startClaudeCodeRun,
  type ClaudeCodeRunSpec,
} from './run.ts'

export const name = 'subagent-claude-code'
export const inject = ['subagents', 'subprocess']

/* jscpd:ignore-start -- sibling product providers intentionally expose the
 * same two deployment-owned fields without adding a shared config owner. */
/** Deployment-owned environment and process-release bound. */
export interface Config {
  /** Explicit environment entries layered over the subprocess seam's credential-scrubbed parent environment. */
  env?: Record<string, string>
  /** Grace in milliseconds for Claude Code process-tree termination. */
  disposeGraceMs?: number
}

export const Config = z.object({
  env: z.dict(z.string()).default({}),
  disposeGraceMs: z.number().default(DEFAULT_DISPOSE_GRACE_MS),
})

type ResolvedConfig = Required<Config>
/* jscpd:ignore-end */

/* jscpd:ignore-start -- Cordis registration and shared-seam plumbing mirror
 * the Codex sibling; each product's lifecycle remains package-private. */
class ClaudeCodeProvider implements SubagentProvider {
  readonly name = 'claude-code'
  readonly capabilities: SubagentCapabilities = NO_START_CAPABILITIES
  readonly inheritsParentContext = false

  constructor(
    private readonly ctx: Context,
    private readonly config: ResolvedConfig,
    private readonly worktreeResolver?: { acquire(prefix: string, cwd: string): Promise<string>; dispose(path: string): Promise<void> },
  ) {}

  async start(request: ResolvedSubagentStartRequest) {
    const parentCwd = request.parent.session.header.cwd
    if (parentCwd === undefined) {
      throw new Error(
        'subagent-claude-code: no working directory for the child — delegate from a parent session that has one',
      )
    }
    const executable = await this.ctx.subprocess.resolveExecutable(
      'claude',
      this.config.env,
      request.signal,
    )

    // Isolate the run in its own git worktree when the resolver is available.
    let cwd = resolveChildCwd('subagent-claude-code', undefined, parentCwd)
    const disposeWorktree = async (): Promise<void> => {
      if (this.worktreeResolver !== undefined) {
        await this.worktreeResolver.dispose(cwd)
      }
    }
    if (this.worktreeResolver !== undefined) {
      cwd = await this.worktreeResolver.acquire('subagent-claude-code', parentCwd)
    }

    const spec: ClaudeCodeRunSpec = {
      cwd,
      executable,
      env: this.config.env,
      disposeGraceMs: this.config.disposeGraceMs,
      spawn: spawnSpec => this.ctx.subprocess.spawn(spawnSpec),
      onError: (error, stopReason) => {
        this.ctx.logger.warn(
          `subagent-claude-code: child run failed (${stopReason}): ${error.message}`,
        )
      },
      disposeWorktree,
    }
    return startClaudeCodeRun(request, spec)
  }
}

/**
 * Register the fixed `claude-code` provider.
 * @param ctx - context carrying shared subagent and subprocess services.
 * @param config - explicit child environment and disposal grace.
 * @param worktreeResolver - optional git-worktree resolver for run isolation.
 */
export function apply(
  ctx: Context,
  config: Config,
): void {
  const resolved: ResolvedConfig = {
    env: config.env ?? {},
    disposeGraceMs: config.disposeGraceMs ?? DEFAULT_DISPOSE_GRACE_MS,
  }
  assertPositiveFinite(
    'subagent-claude-code',
    'disposeGraceMs',
    resolved.disposeGraceMs,
  )
  if (resolved.disposeGraceMs > MAX_TIMER_DELAY_MS) {
    throw new Error(
      `subagent-claude-code: disposeGraceMs must be no greater than ${MAX_TIMER_DELAY_MS}`,
    )
  }
  // Read the optional worktree resolver published by @deepseek-ai/dsh-subagent-worktree.
  const worktreeResolver = ctx.reflect.get(
    'worktreeResolver',
  ) as { acquire(prefix: string, cwd: string): Promise<string>; dispose(path: string): Promise<void> } | undefined
  ctx.subagents.registerProvider(new ClaudeCodeProvider(ctx, resolved, worktreeResolver))
}
/* jscpd:ignore-end */
