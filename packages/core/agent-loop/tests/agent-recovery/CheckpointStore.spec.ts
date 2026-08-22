import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileCheckpointStore } from '../../src/agent-recovery/checkpoint-store.ts'
import type { CheckpointSnapshot } from '../../src/agent-recovery/checkpoint-store.ts'

const dirs: string[] = []
afterEach(async () => {
  for (const d of dirs.splice(0)) {
    await rm(d, { recursive: true, force: true })
  }
})

async function makeStore(): Promise<FileCheckpointStore> {
  const base = await mkdtemp(join(tmpdir(), 'dsh-cp-'))
  dirs.push(base)
  return new FileCheckpointStore(base)
}

function makeSnapshot(overrides: Partial<CheckpointSnapshot> = {}): CheckpointSnapshot {
  return {
    conversationId: 'conv-1',
    stateMachineSnapshot: { status: 'idle' },
    messages: [],
    stepIndex: 0,
    turnCount: 0,
    timestamp: Date.now(),
    ...overrides,
  }
}

describe('FileCheckpointStore', () => {
  it('saves and loads a checkpoint round-trip', async () => {
    const store = await makeStore()
    const snap = makeSnapshot({ conversationId: 'c1', stepIndex: 3 })

    await store.save(snap)
    const loaded = await store.load(store.checkpointPath('c1'))

    expect(loaded).toBeDefined()
    expect(loaded!.conversationId).toBe('c1')
    expect(loaded!.stepIndex).toBe(3)
    expect(loaded!.stateMachineSnapshot).toEqual({ status: 'idle' })
  })

  it('returns null when checkpoint does not exist', async () => {
    const store = await makeStore()
    const result = await store.load(store.checkpointPath('nonexistent'))
    expect(result).toBeNull()
  })

  it('lists all saved conversation IDs', async () => {
    const store = await makeStore()
    await store.save(makeSnapshot({ conversationId: 'a' }))
    await store.save(makeSnapshot({ conversationId: 'b' }))
    await store.save(makeSnapshot({ conversationId: 'c' }))

    const list = await store.list()
    expect(list.sort()).toEqual(['a', 'b', 'c'])
  })

  it('reports existence correctly', async () => {
    const store = await makeStore()
    const path = store.checkpointPath('exists')

    expect(await store.exists(path)).toBe(false)
    await store.save(makeSnapshot({ conversationId: 'exists' }))
    expect(await store.exists(path)).toBe(true)
  })

  it('deletes a checkpoint', async () => {
    const store = await makeStore()
    const path = store.checkpointPath('del')

    await store.save(makeSnapshot({ conversationId: 'del' }))
    expect(await store.exists(path)).toBe(true)

    await store.delete(path)
    expect(await store.exists(path)).toBe(false)
    expect(await store.list()).toHaveLength(0)
  })

  it('overwrites an existing checkpoint on save', async () => {
    const store = await makeStore()
    const path = store.checkpointPath('dup')

    await store.save(makeSnapshot({ conversationId: 'dup', stepIndex: 1 }))
    await store.save(makeSnapshot({ conversationId: 'dup', stepIndex: 99 }))

    const loaded = await store.load(path)
    expect(loaded!.stepIndex).toBe(99)
    const list = await store.list()
    expect(list).toHaveLength(1)
  })

  it('checkpointPath produces a consistent, filesystem-safe path', async () => {
    const store = await makeStore()
    const p1 = store.checkpointPath('conv-42')
    const p2 = store.checkpointPath('conv-42')
    expect(p1).toBe(p2)
    expect(p1.endsWith('.json')).toBe(true)
  })

  it('preserves messages array across save/load', async () => {
    const store = await makeStore()
    const msgs = [
      { role: 'user', content: 'hello', timestamp: 1000 },
      { role: 'assistant', content: 'world', timestamp: 2000 },
    ]
    await store.save(makeSnapshot({ conversationId: 'c', messages: msgs }))

    const loaded = await store.load(store.checkpointPath('c'))
    expect(loaded!.messages).toEqual(msgs)
  })
})
