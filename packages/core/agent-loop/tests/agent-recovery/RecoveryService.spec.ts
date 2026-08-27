import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RecoveryService } from '../../src/agent-recovery/recovery-service.ts'
import { FileCheckpointStore } from '../../src/agent-recovery/checkpoint-store.ts'
import type { AgentState } from '../../src/agent-state-machine/states.ts'

const dirs: string[] = []
afterEach(async () => {
  for (const d of dirs.splice(0)) {
    await rm(d, { recursive: true, force: true })
  }
})

async function makeStore(): Promise<{ store: FileCheckpointStore; base: string }> {
  const base = await mkdtemp(join(tmpdir(), 'dsh-rec-'))
  dirs.push(base)
  return { store: new FileCheckpointStore(base), base }
}

describe('RecoveryService', () => {
  // --- construction ---
  it('creates with a default FileCheckpointStore when none provided', async () => {
    const service = new RecoveryService()
    expect(service).toBeDefined()
    expect(service.store).toBeDefined()
  })

  it('accepts an explicit CheckpointStore', async () => {
    const { store } = await makeStore()
    const service = new RecoveryService({ store })
    expect(service.store).toBe(store)
  })

  // --- saveCheckpoint / recover round-trip ---
  it('saves a checkpoint and recovers it by conversation ID', async () => {
    const { store } = await makeStore()
    const service = new RecoveryService({ store })

    const state: AgentState = { status: 'stepping', stepIndex: 2, modelCallStartTime: 1000 }
    await service.saveCheckpoint('conv-1', state, [
      { role: 'user', content: 'hi' },
    ])

    const recovered = await service.recover('conv-1')
    expect(recovered).toBeDefined()
    expect(recovered!.conversationId).toBe('conv-1')
    expect(recovered!.stateMachineSnapshot).toEqual(state)
    expect(recovered!.messages).toHaveLength(1)
    expect(recovered!.turnCount).toBe(1)
  })

  // --- recover returns null for missing checkpoint ---
  it('recover returns null when no checkpoint exists', async () => {
    const { store } = await makeStore()
    const service = new RecoveryService({ store })

    const result = await service.recover('ghost')
    expect(result).toBeNull()
  })

  // --- turnCount increments ---
  it('increments turnCount on successive saves', async () => {
    const { store } = await makeStore()
    const service = new RecoveryService({ store })

    await service.saveCheckpoint('conv-1', { status: 'idle' }, [])
    await service.saveCheckpoint('conv-1', { status: 'stepping', stepIndex: 1, modelCallStartTime: 1000 }, [])
    await service.saveCheckpoint('conv-1', { status: 'idle' }, [])

    const recovered = await service.recover('conv-1')
    expect(recovered!.turnCount).toBe(3)
  })

  // --- listCheckpoints ---
  it('lists saved checkpoint conversation IDs', async () => {
    const { store } = await makeStore()
    const service = new RecoveryService({ store })

    await service.saveCheckpoint('a', { status: 'idle' }, [])
    await service.saveCheckpoint('b', { status: 'idle' }, [])

    const list = await service.listCheckpoints()
    expect(list.sort()).toEqual(['a', 'b'])
  })

  // --- deleteCheckpoint ---
  it('deletes a checkpoint by conversation ID', async () => {
    const { store } = await makeStore()
    const service = new RecoveryService({ store })

    await service.saveCheckpoint('del', { status: 'idle' }, [])
    expect(await service.hasCheckpoint('del')).toBe(true)

    await service.deleteCheckpoint('del')
    expect(await service.hasCheckpoint('del')).toBe(false)
  })

  // --- hasCheckpoint ---
  it('hasCheckpoint returns accurate boolean', async () => {
    const { store } = await makeStore()
    const service = new RecoveryService({ store })

    expect(await service.hasCheckpoint('nope')).toBe(false)
    await service.saveCheckpoint('yep', { status: 'idle' }, [])
    expect(await service.hasCheckpoint('yep')).toBe(true)
  })

  // --- metadata passthrough ---
  it('preserves caller-supplied metadata fields', async () => {
    const { store } = await makeStore()
    const service = new RecoveryService({ store })

    await service.saveCheckpoint('conv-1', { status: 'idle' }, [], {
      agentId: 'agent-7',
      scopeId: 'scope-3',
    })

    const recovered = await service.recover('conv-1')
    expect(recovered!.agentId).toBe('agent-7')
    expect(recovered!.scopeId).toBe('scope-3')
  })

  // --- timestamp stamping ---
  it('stamps timestamp on save', async () => {
    const { store } = await makeStore()
    const service = new RecoveryService({ store })

    const before = Date.now()
    await service.saveCheckpoint('ts', { status: 'idle' }, [])
    const after = Date.now()

    const recovered = await service.recover('ts')
    expect(recovered!.timestamp).toBeGreaterThanOrEqual(before)
    expect(recovered!.timestamp).toBeLessThanOrEqual(after)
  })
})
