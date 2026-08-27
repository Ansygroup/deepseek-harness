import { describe, expect, it, vi } from 'vitest'
import * as codex from '../src/index.ts'
import type { SubagentProvider, ResolvedSubagentStartRequest } from '@deepseek-ai/dsh-subagent'

// Mock the run module so we never cross the real app-server boundary.
vi.mock('../src/run.ts', () => ({
  DEFAULT_DISPOSE_GRACE_MS: 3000,
  startCodexRun: vi.fn(async (_request: unknown, spec: { cwd: string; disposeWorktree: () => Promise<void> }) => ({
    id: 'run-1',
    localAgent: undefined,
    result: Promise.resolve({ output: [], stopReason: 'completed' }),
    dispose: vi.fn(async () => {
      await spec.disposeWorktree()
    }),
  })),
  textTask: (prompt: readonly { type: string; text: string }[]) => prompt.map(p => p.text),
}))

/** Fake worktree resolver that records acquire/dispose calls. */
function fakeWorktreeResolver() {
  const calls = { acquire: [] as string[], dispose: [] as string[] }
  return {
    calls,
    acquire: vi.fn(async (_prefix: string, cwd: string) => {
      const wt = `${cwd}/.dsh-wt/wt-fake`
      calls.acquire.push(cwd)
      return wt
    }),
    dispose: vi.fn(async (path: string) => {
      calls.dispose.push(path)
    }),
  }
}

function makeCtx(worktree: ReturnType<typeof fakeWorktreeResolver> | undefined) {
  const resolveExecutable = vi.fn(async () => '/native/codex')
  const registered: unknown[] = []
  const ctx: Record<string, unknown> = {
    logger: { warn: vi.fn() },
    subprocess: { resolveExecutable },
    subagents: {
      registerProvider: (p: unknown) => registered.push(p),
      getProvider: () => registered[0],
    },
    get: (name: string) => (ctx as Record<string, unknown>)[name],
    reflect: { get: (name: string) => (ctx as Record<string, unknown>)[name] },
  }
  if (worktree !== undefined) ctx.worktreeResolver = worktree
  return { ctx: ctx as unknown as Parameters<typeof codex.apply>[0], resolveExecutable, registered }
}

const request = {
  prompt: [{ type: 'text', text: 'do it' }],
  parent: { session: { header: { cwd: '/repo' } } },
  signal: new AbortController().signal,
} as unknown as ResolvedSubagentStartRequest

describe('subagent-codex worktree isolation', () => {
  it('acquires a worktree when the resolver is present and disposes it on teardown', async () => {
    const wt = fakeWorktreeResolver()
    const { ctx } = makeCtx(wt)
    codex.apply(ctx, { env: {}, disposeGraceMs: 3000 })
    const provider = (ctx as unknown as { subagents: { getProvider(): SubagentProvider } }).subagents.getProvider()
    const run = await provider.start(request)
    expect(wt.calls.acquire).toEqual(['/repo'])
    await run.dispose()
    expect(wt.calls.dispose).toEqual(['/repo/.dsh-wt/wt-fake'])
  })

  it('falls back to the parent cwd when no resolver is present', async () => {
    const { ctx } = makeCtx(undefined)
    codex.apply(ctx, { env: {}, disposeGraceMs: 3000 })
    const provider = (ctx as unknown as { subagents: { getProvider(): SubagentProvider } }).subagents.getProvider()
    const run = await provider.start(request)
    expect(run).toBeDefined()
    await run.dispose()
  })

  it('resolves config defaults via the ?? branches (env/disposeGraceMs absent)', async () => {
    const { ctx } = makeCtx(undefined)
    codex.apply(ctx, {})
    const provider = (ctx as unknown as { subagents: { getProvider(): SubagentProvider } }).subagents.getProvider()
    const run = await provider.start(request)
    expect(run).toBeDefined()
    await run.dispose()
  })
})
