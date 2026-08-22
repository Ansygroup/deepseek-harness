import { existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AgentState } from '../agent-state-machine/states.ts'

/**
 * A portable snapshot of agent state captured at checkpoint time.
 */
export interface CheckpointSnapshot {
  /** Conversation / session identifier */
  conversationId: string
  /** Full typed state-machine snapshot */
  stateMachineSnapshot: AgentState
  /** Accumulated message transcript */
  messages: Array<{ role: string; content: string; timestamp?: number }>
  /** Current step index at time of save */
  stepIndex: number
  /** Number of completed turns (incremented on each save) */
  turnCount: number
  /** Unix-ms timestamp of the checkpoint */
  timestamp: number
  /** Optional caller-supplied metadata */
  agentId?: string
  scopeId?: string
}

/**
 * Minimal persistence seam for agent checkpoints.
 *
 * Implementations decide where and how checkpoints are stored.
 * The {@link FileCheckpointStore} provides a JSON-file implementation
 * suitable for local development and testing.
 */
export interface CheckpointStore {
  /** Compute the canonical path for a given conversation ID (no I/O). */
  checkpointPath(conversationId: string): string

  /** Persist a snapshot. */
  save(snapshot: CheckpointSnapshot): Promise<void>

  /** Load a snapshot from its on-disk path, or return `null` if missing/invalid. */
  load(path: string): Promise<CheckpointSnapshot | null>

  /** List all saved conversation IDs (not full paths). */
  list(): Promise<string[]>

  /** Remove the checkpoint at `path`. */
  delete(path: string): Promise<void>

  /** Whether a checkpoint exists at `path`. */
  exists(path: string): Promise<boolean>
}

/**
 * File-system backed {@link CheckpointStore} using plain JSON files.
 *
 * Each conversation is stored at `<baseDir>/<conversationId>.json`.
 * Suitable for local development; for production use replace with a
 * database-backed implementation (e.g. better-sqlite3).
 */
export class FileCheckpointStore implements CheckpointStore {
  readonly baseDir: string

  constructor(baseDir: string) {
    this.baseDir = baseDir
  }

  checkpointPath(conversationId: string): string {
    // Sanitize: strip path separators to prevent traversal
    const safeId = conversationId.replace(/[\\/]/g, '_')
    return join(this.baseDir, `${safeId}.json`)
  }

  async save(snapshot: CheckpointSnapshot): Promise<void> {
    const path = this.checkpointPath(snapshot.conversationId)
    await writeFile(path, JSON.stringify(snapshot, null, 2), 'utf-8')
  }

  async load(path: string): Promise<CheckpointSnapshot | null> {
    if (!existsSync(path)) return null
    try {
      const raw = await readFile(path, 'utf-8')
      return JSON.parse(raw) as CheckpointSnapshot
    } catch {
      return null
    }
  }

  async list(): Promise<string[]> {
    const { readdir } = await import('node:fs/promises')
    if (!existsSync(this.baseDir)) return []
    const entries = await readdir(this.baseDir)
    return entries
      .filter(f => f.endsWith('.json'))
      .map(f => f.slice(0, -'.json'.length))
  }

  async delete(path: string): Promise<void> {
    if (existsSync(path)) {
      await rm(path, { force: true })
    }
  }

  async exists(path: string): Promise<boolean> {
    return existsSync(path)
  }
}
