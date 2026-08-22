import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentState } from '../agent-state-machine/states.ts'
import { FileCheckpointStore } from './checkpoint-store.ts'
import type { CheckpointSnapshot, CheckpointStore } from './checkpoint-store.ts'

/**
 * High-level recovery API built on top of a {@link CheckpointStore}.
 *
 * Handles turn-counting, timestamp stamping, and metadata merging
 * so callers don't have to manage those details directly.
 */
export class RecoveryService {
  readonly store: CheckpointStore

  constructor(options?: { store?: CheckpointStore }) {
    this.store =
      options?.store ??
      new FileCheckpointStore(join(tmpdir(), 'dsh-recovery-default'))
  }

  /**
   * Persist a checkpoint for `conversationId`, incrementing the turn count.
   *
   * @param conversationId  - Unique conversation identifier
   * @param stateMachineSnapshot - Current full agent state-machine state
   * @param messages - Message transcript since the last checkpoint
   * @param metadata - Optional extra fields (agentId, scopeId, …)
   */
  async saveCheckpoint(
    conversationId: string,
    stateMachineSnapshot: AgentState,
    messages: Array<{ role: string; content: string; timestamp?: number }>,
    metadata?: Partial<Pick<CheckpointSnapshot, 'agentId' | 'scopeId'>>,
  ): Promise<void> {
    const existing = await this.store.load(
      this.store.checkpointPath(conversationId),
    )
    const turnCount = (existing?.turnCount ?? 0) + 1
    const stepIndex = (stateMachineSnapshot as { stepIndex?: number }).stepIndex ?? 0

    const snapshot: CheckpointSnapshot = {
      conversationId,
      stateMachineSnapshot,
      messages,
      stepIndex,
      turnCount,
      timestamp: Date.now(),
      ...metadata,
    }

    await this.store.save(snapshot)
  }

  /** Load the most recent checkpoint for `conversationId`, or `null`. */
  async recover(conversationId: string): Promise<CheckpointSnapshot | null> {
    return this.store.load(this.store.checkpointPath(conversationId))
  }

  /** List all conversation IDs that have a saved checkpoint. */
  async listCheckpoints(): Promise<string[]> {
    return this.store.list()
  }

  /** Delete the checkpoint for `conversationId`. */
  async deleteCheckpoint(conversationId: string): Promise<void> {
    await this.store.delete(this.store.checkpointPath(conversationId))
  }

  /** Whether a checkpoint exists for `conversationId`. */
  async hasCheckpoint(conversationId: string): Promise<boolean> {
    return this.store.exists(this.store.checkpointPath(conversationId))
  }
}
