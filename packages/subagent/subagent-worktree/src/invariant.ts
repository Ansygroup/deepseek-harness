/**
 * Package invariant for `@deepseek-ai/dsh-subagent-worktree`.
 *
 * The resolver keeps an in-memory map of live worktrees; under HMR the
 * plugin must dispose its tracked worktrees before the fiber is dropped,
 * or orphaned git worktrees accumulate. This invariant asserts:
 *  - the resolver starts with zero live worktrees, and
 *  - after an acquire+dispose cycle the live map returns to zero.
 *
 * @module @deepseek-ai/dsh-subagent-worktree/invariant
 */

import { describe, expect, it } from 'vitest'
import { WorktreeCwdResolver } from './resolver.ts'

describe('@deepseek-ai/dsh-subagent-worktree invariant', () => {
  it('starts with no live worktrees and returns to zero after a cycle', async () => {
    const resolver = new WorktreeCwdResolver({ git: { run: async () => {} } })
    const live = (resolver as unknown as { live: Map<string, string> }).live
    expect(live.size).toBe(0)
    const path = await resolver.acquire('p', '/repo')
    expect(live.size).toBe(1)
    await resolver.dispose(path)
    expect(live.size).toBe(0)
  })
})
