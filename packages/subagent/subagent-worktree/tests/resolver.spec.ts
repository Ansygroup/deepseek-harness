import { describe, expect, it } from 'vitest'
import {
  realGitRunner,
  WorktreeCwdResolver,
  type GitRunner,
} from '../src/resolver.ts'

/** Fake git runner that records calls and never touches the filesystem. */
function fakeGit(): GitRunner & { calls: [string, string[]][]; failOn: string | null } {
  const calls: [string, string[]][] = []
  return {
    calls,
    failOn: null,
    async run(cwd: string, args: readonly string[]) {
      calls.push([cwd, [...args]])
      if (this.failOn !== null && args.includes(this.failOn)) {
        throw new Error(`git ${args.join(' ')} failed (fake)`)
      }
    },
  }
}

describe('WorktreeCwdResolver', () => {
  it('acquires a worktree and registers it for disposal', async () => {
    const git = fakeGit()
    const resolver = new WorktreeCwdResolver({ git })
    const path = await resolver.acquire('p', '/repo')
    expect(path).toMatch(/wt-[0-9a-f]{8}$/)
    expect(git.calls.length).toBe(1)
    expect(git.calls[0]?.[0]).toBe('/repo')
    expect(git.calls[0]?.[1][0]).toBe('worktree')
    expect(git.calls[0]?.[1][1]).toBe('add')
    expect(git.calls[0]?.[1][2]).toBe('--detach')
    expect(git.calls[0]?.[1][3]).toBe(path)
  })

  it('rejects a relative parent cwd', async () => {
    const resolver = new WorktreeCwdResolver({ git: fakeGit() })
    await expect(resolver.acquire('p', 'relative/repo')).rejects.toThrow(
      'parent cwd must be absolute',
    )
  })

  it('disposes a live worktree (remove + prune) and is idempotent', async () => {
    const git = fakeGit()
    const resolver = new WorktreeCwdResolver({ git })
    const path = await resolver.acquire('p', '/repo')
    await resolver.dispose(path)
    // Second dispose is a no-op (not registered anymore).
    await resolver.dispose(path)
    // Exactly one remove + one prune (idempotent second dispose adds nothing).
    expect(git.calls.filter(([, a]) => a[0] === 'worktree' && a[1] === 'remove').length).toBe(1)
    expect(git.calls.filter(([, a]) => a[0] === 'worktree' && a[1] === 'prune').length).toBe(1)
  })

  it('ignores dispose of an unknown path', async () => {
    const git = fakeGit()
    const resolver = new WorktreeCwdResolver({ git })
    await resolver.dispose('/repo/.dsh-wt/wt-unknown')
    expect(git.calls).toEqual([])
  })

  it('uses a custom baseDir from config', async () => {
    const git = fakeGit()
    const resolver = new WorktreeCwdResolver({ baseDir: 'custom-wt', git })
    const path = await resolver.acquire('p', '/repo')
    expect(path).toContain('custom-wt')
    expect(path).toMatch(/wt-[0-9a-f]{8}$/)
  })

  it('propagates git failures from acquire', async () => {
    const git = fakeGit()
    git.failOn = 'add'
    const resolver = new WorktreeCwdResolver({ git })
    await expect(resolver.acquire('p', '/repo')).rejects.toThrow('failed (fake)')
  })

  it('propagates git failures from dispose but still drops the live entry', async () => {
    const git = fakeGit()
    const resolver = new WorktreeCwdResolver({ git })
    const path = await resolver.acquire('p', '/repo')
    git.failOn = 'remove'
    await expect(resolver.dispose(path)).rejects.toThrow('failed (fake)')
    // Entry removed even on failure, so a retry does not double-remove.
    await resolver.dispose(path)
    expect(git.calls.filter(([, a]) => a.includes('remove')).length).toBe(1)
  })

  it('realGitRunner resolves on a real git invocation', async () => {
    // Uses the git on PATH; `git --version` always exits 0.
    await expect(realGitRunner.run(process.cwd(), ['--version'])).resolves.toBeUndefined()
  })

  it('realGitRunner rejects on a non-zero git exit', async () => {
    // `git not-a-command` exits non-zero; the runner must reject.
    await expect(realGitRunner.run(process.cwd(), ['not-a-command'])).rejects.toThrow()
  })
})
