import { describe, expect, it } from 'vitest'
import { ParallelExecutor, type ExecutorOptions, type ExecutionResult } from '../../src/executor/index.ts'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Produce a slow async function that resolves after `delayMs` with `value`.
 * Used to simulate real tool calls without any external dependency.
 */
function slowResolve<T>(delayMs: number, value: T): Promise<T> {
  return new Promise(resolve => setTimeout(() => resolve(value), delayMs))
}

/**
 * Produce an async function that rejects with `error` after `delayMs`.
 */
function slowReject(delayMs: number, error: Error): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(error), delayMs))
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ParallelExecutor', () => {
  // --- construction ---
  it('constructs with default options', () => {
    const ex = new ParallelExecutor()
    expect(ex).toBeDefined()
    expect(ex.options).toBeDefined()
  })

  it('constructs with explicit options', () => {
    const opts: ExecutorOptions = { maxConcurrency: 4 }
    const ex = new ParallelExecutor(opts)
    expect(ex.options.maxConcurrency).toBe(4)
  })

  it('default maxConcurrency is 4', () => {
    const ex = new ParallelExecutor()
    expect(ex.options.maxConcurrency).toBe(4)
  })

  // --- execute - happy path ---
  it('executes all calls and returns results in the same order as the input array', async () => {
    const ex = new ParallelExecutor()
    const calls = [
      { callId: 'a', fn: () => slowResolve(10, 'alpha') },
      { callId: 'b', fn: () => slowResolve(20, 'beta') },
      { callId: 'c', fn: () => slowResolve(5, 'gamma') },
    ]

    const results = await ex.execute(calls)

    expect(results).toHaveLength(3)
    expect(results.map(r => r.callId)).toEqual(['a', 'b', 'c'])
    expect(results.map(r => r.result)).toEqual(['alpha', 'beta', 'gamma'])
  })

  it('returns undefined result when a call resolves with undefined', async () => {
    const ex = new ParallelExecutor()
    const calls = [{ callId: 'x', fn: () => Promise.resolve(undefined) }]

    const results = await ex.execute(calls)
    expect(results).toHaveLength(1)
    expect(results[0].result).toBeUndefined()
    expect(results[0].error).toBeUndefined()
  })

  // --- execute - fault isolation ---
  it('isolates a failing call: other results still come back', async () => {
    const boom = new Error('kaboom')
    const ex = new ParallelExecutor()
    const calls = [
      { callId: 'ok', fn: () => Promise.resolve('ok') },
      { callId: 'fail', fn: () => slowReject(10, boom) },
      { callId: 'also-ok', fn: () => Promise.resolve('also-ok') },
    ]

    const results = await ex.execute(calls)

    expect(results).toHaveLength(3)
    const okResults = results.filter(r => r.callId !== 'fail')
    expect(okResults.map(r => r.callId)).toEqual(['ok', 'also-ok'])
    expect(okResults.map(r => r.result)).toEqual(['ok', 'also-ok'])

    const failResult = results.find(r => r.callId === 'fail')!
    expect(failResult.error).toBe(boom)
  })

  it('does not throw when every call fails', async () => {
    const ex = new ParallelExecutor()
    const calls = [
      { callId: 'e1', fn: () => slowReject(5, new Error('e1')) },
      { callId: 'e2', fn: () => slowReject(5, new Error('e2')) },
    ]

    // Should not throw — faults are captured in result.error
    const results = await ex.execute(calls)
    expect(results).toHaveLength(2)
    expect(results.every(r => r.error !== undefined)).toBe(true)
  })

  it('returns empty array for empty input array', async () => {
    const ex = new ParallelExecutor()
    const results = await ex.execute([])
    expect(results).toHaveLength(0)
  })

  // --- concurrency limiting ---
  it('respects maxConcurrency=1 (serial execution)', async () => {
    const order: string[] = []
    const calls = [
      { callId: 'first', fn: () => { order.push('first'); return slowResolve(5, 1) } },
      { callId: 'second', fn: () => { order.push('second'); return slowResolve(5, 2) } },
      { callId: 'third', fn: () => { order.push('third'); return slowResolve(5, 3) } },
    ]

    await new ParallelExecutor({ maxConcurrency: 1 }).execute(calls)

    // With concurrency=1 the calls run in submission order
    expect(order).toEqual(['first', 'second', 'third'])
  })

  it('maxConcurrency default (4) allows up to 4 simultaneous starts', async () => {
    let started = 0
    let finished = 0
    let maxInFlight = 0

    const delayMs = 50
    const calls = Array.from({ length: 6 }, (_, i) => ({
      callId: `c${i}`,
      fn: () => {
        started++
        maxInFlight = Math.max(maxInFlight, started - finished)
        // Hold each slot for delayMs so we get a measurable window
        return new Promise<void>(resolve => setTimeout(resolve, delayMs)).then(() => {
          finished++
          return i
        })
      },
    }))

    const ex = new ParallelExecutor() // default maxConcurrency=4
    const execPromise = ex.execute(calls)
    await execPromise

    // All 6 tasks must have completed before the test proceeds
    expect(started).toBe(6)
    expect(finished).toBe(6)
    // With maxConcurrency=4 the in-flight count may briefly reach 4 but not 5+
    expect(maxInFlight).toBeLessThanOrEqual(4)
  })

  // --- options immutability ---
  it('freezes options into an internal copy so caller mutations are isolated', () => {
    const opts: ExecutorOptions = { maxConcurrency: 2 }
    const ex = new ParallelExecutor(opts)

    // Mutate the caller-owned object — must not leak into the instance.
    opts.maxConcurrency = 999 as any

    expect(ex.options.maxConcurrency).toBe(2)

    // A second instance from the same (now-mutated) opts should also be
    // isolated because the constructor snapshots on entry.
    const ex2 = new ParallelExecutor(opts)
    expect(ex2.options.maxConcurrency).toBe(999)
  })
})