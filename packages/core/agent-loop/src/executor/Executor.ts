import type { AgentState } from '../agent-state-machine/states.ts'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * Options accepted by {@link ParallelExecutor}.
 */
export interface ExecutorOptions {
  /** Maximum number of tasks that may run simultaneously.  Defaults to `4`. */
  maxConcurrency: number
}

/**
 * A single unit of work submitted to {@link ParallelExecutor.execute}.
 */
export interface ExecutorTask {
  /** Stable identifier used in the returned {@link ExecutionResult}. */
  callId: string
  /** Async function that produces the task's value. */
  fn: () => Promise<unknown>
}

/**
 * Outcome of one task after {@link ParallelExecutor.execute} completes.
 */
export interface ExecutionResult {
  /** Identifier copied from the corresponding {@link ExecutorTask}. */
  callId: string
  /** Resolved value, or `undefined` when the task rejected or was cancelled. */
  result: unknown | undefined
  /** Rejection reason, or `undefined` when the task resolved successfully. */
  error: Error | undefined
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface PendingTask {
  callId: string
  promise: Promise<unknown>
}

/**
 * Acquire a slot from a semaphore represented as a `resolve`/`reject` pair
 * queue.  Every `acquire()` call adds one item to the queue; `release()`
 * resolves the oldest waiting consumer.
 */
function createSemaphore(): {
  acquire: () => Promise<void>
  release: () => void
} {
  let available = 0
  const waiters: Array<{ resolve: () => void; reject: (err: Error) => void }> = []

  return {
    acquire(): Promise<void> {
      if (available > 0) {
        available--
        return Promise.resolve()
      }
      return new Promise<void>((resolve, reject) => {
        waiters.push({ resolve, reject })
      })
    },
    release(): void {
      if (waiters.length > 0) {
        const next = waiters.shift()!
        next.resolve()
      } else {
        available++
      }
    },
  }
}

// ---------------------------------------------------------------------------
// Main class
// ---------------------------------------------------------------------------

/**
 * Runs an array of async tasks respecting a concurrency limit.
 *
 * Faults are isolated: a rejected task does not cancel or affect the others.
 * Results are always returned in the **same order as the input array**, each
 * wrapped in an {@link ExecutionResult} that surfaces either the value or the
 * rejection reason.
 *
 * @example
 * ```ts
 * const ex = new ParallelExecutor({ maxConcurrency: 2 })
 * const results = await ex.execute([
 *   { callId: 'a', fn: () => fetch('/api/a').then(r => r.json()) },
 *   { callId: 'b', fn: () => fetch('/api/b').then(r => r.json()) },
 * ])
 * results.forEach(r => r.error === undefined ? console.log(r.result) : console.error(r.error))
 * ```
 */
export class ParallelExecutor {
  /** Merged options with defaults applied; read-only after construction. */
  readonly options: Readonly<ExecutorOptions>

  /**
   * @param options - Override the default concurrency limit of `4`.
   */
  constructor(options: ExecutorOptions = { maxConcurrency: 4 }) {
    this.options = { maxConcurrency: options.maxConcurrency }
  }

  /**
   * Execute all tasks concurrently up to `options.maxConcurrency`.
   *
   * @param tasks - Array of tasks to run.  An empty array resolves immediately
   *   to `[]`.
   * @returns Array of {@link ExecutionResult} in the **same order** as `tasks`.
   */
  async execute(tasks: readonly ExecutorTask[]): Promise<ExecutionResult[]> {
    if (tasks.length === 0) return []

    const semaphore = createSemaphore()
    // Seed the semaphore so that `maxConcurrency` tasks can start immediately
    // without waiting.  We do this by calling release `maxConcurrency` times
    // *without* any prior acquire, which increments the internal `available`
    // counter.
    for (let i = 0; i < this.options.maxConcurrency; i++) {
      semaphore.release()
    }

    const pending: PendingTask[] = tasks.map(task => {
      const promise = (async (): Promise<unknown> => {
        await semaphore.acquire()
        try {
          return await task.fn()
        } finally {
          semaphore.release()
        }
      })()
      return { callId: task.callId, promise }
    })

    // Await all tasks *individually* so a rejection in one doesn't short-circuit
    // the others.  Results are materialised in input order regardless of which
    // task finishes first because we iterate `pending` in submission order.
    return Promise.all(
      pending.map(async ({ callId, promise }) => {
        try {
          return { callId, result: await promise, error: undefined as Error | undefined }
        } catch (err) {
          return { callId, result: undefined, error: err as Error }
        }
      }),
    ) as Promise<ExecutionResult[]>
  }
}