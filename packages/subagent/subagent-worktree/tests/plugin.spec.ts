import { describe, expect, it, vi } from 'vitest'
import { name, inject, apply, type Config } from '../src/index.ts'
import { WorktreeCwdResolver } from '../src/resolver.ts'

/** Minimal Cordis-shaped context stub that records the effect registration. */
function makeCtx() {
  const effects: Array<() => void> = []
  const ctx: Record<string, unknown> = {
    effect(fn: () => void) {
      const dispose = fn() ?? (() => {})
      effects.push(dispose)
      return dispose
    },
    reflect: {
      provide(name: string, value: unknown) {
        ctx[name] = value
        return () => {
          Reflect.deleteProperty(ctx, name)
        }
      },
    },
  }
  return { ctx: ctx as unknown as Parameters<typeof apply>[0], effects }
}

describe('subagent-worktree plugin', () => {
  it('exports the expected plugin metadata', () => {
    expect(name).toBe('subagent-worktree')
    expect(inject).toEqual(['loader'])
  })

  it('registers a WorktreeCwdResolver on the context and disposes it', () => {
    const { ctx, effects } = makeCtx()
    const config: Config = { baseDir: 'custom-wt' }
    apply(ctx, config)
    const attached = (ctx as unknown as { worktreeResolver?: WorktreeCwdResolver }).worktreeResolver
    expect(attached).toBeInstanceOf(WorktreeCwdResolver)
    // The context key carries the configured baseDir.
    expect((attached as unknown as { baseDir: string }).baseDir).toBe('custom-wt')
    // Running the disposer (returned by ctx.effect) detaches the resolver.
    const dispose = effects[0] ?? (() => {})
    dispose()
    expect((ctx as unknown as { worktreeResolver?: WorktreeCwdResolver }).worktreeResolver).toBeUndefined()
  })

  it('passes a configured git runner through to the resolver', () => {
    const { ctx } = makeCtx()
    const fakeGit = { run: vi.fn(async () => {}) }
    apply(ctx, { git: fakeGit as never })
    const attached = (ctx as unknown as { worktreeResolver?: WorktreeCwdResolver }).worktreeResolver
    expect((attached as unknown as { git: unknown }).git).toBe(fakeGit)
  })
})

// Keep vi imported for parity with sibling test suites.
void vi
