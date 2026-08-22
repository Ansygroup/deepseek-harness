/**
 * {@link AgentStateMachine} is a synchronous, event-driven state machine that
 * tracks the lifecycle of a single agent turn.
 *
 * ## State graph
 *
 * ```
 * idle ──CLAIM─────► claiming ──PRE_STEP───► pre_step ──STEP_START───► stepping
 *  ▲                   │                                                            │
 *  │ RESET             │ RESET              ┌──TOOL_CALL──► tool_executing ◄──┐  │ TOOL_COMPLETE
 *  │                   │                    │         (pendingTools[])          │  │  (all resolved)
 *  │                   │                    │                                   │  │
 *  │                   │                    ├──APPROVAL_REQUESTED──► awaiting_approval
 *  │                   │                    │         (pendingApprovals[])       │
 *  │                   │                    │           ▲                        │
 *  │                   │                    │ APPROVAL_RESOLVED                 │
 *  │                   │                    │   (all resolved)                  │
 *  │                   │                    │                                   │
 *  ←──RESET── turn_stopping ◄──TURN_STOP───┘                                   │
 * ```
 *
 * ## Invariants
 *
 * - `claimedAt` is set exactly once per turn, on the `CLAIM` event.
 * - `stepIndex` is monotonically non-decreasing within a turn and resets to `0`
 *   on the next `PRE_STEP`.
 * - `modelCallStartTime` is always dated _after_ the `CLAIM` timestamp for the
 *   same turn.
 * - All pending-tool / pending-approval lists are empty when entering `stepping`.
 *
 * ## Listeners
 *
 * Waterfall semantics: every registered listener must be called, even when a
 * later listener throws.  This matches the Cordis waterfall handler pattern
 * used elsewhere in the harness.
 */

import type { AgentState } from './states'
import type { StateEvent } from './transitions'
import { nextState } from './transitions'

/**
 * Plain object describing a state-change notification sent to every listener
 * registered via {@link onStateChange}.
 */
export interface StateChangeEvent {
  readonly previousState: AgentState
  readonly nextState: AgentState
  readonly event: StateEvent
}

/**
 * Listener callback signature used by {@link AgentStateMachine.onStateChange}.
 */
export type StateChangeListener = (event: StateChangeEvent) => void

/**
 * Reason string returned by {@link rejectTransitionError} when a transition
 * is refused by {@link AgentStateMachine}.
 */
export const REJECTED_TRANSITION = 'INVALID_STATE_TRANSITION'

/**
 * Builds an {@link Error} with a stable error name so callers can
 * `instanceof` or check `.name` without depending on the message text.
 */
export function rejectTransitionError(from: AgentState, event: StateEvent): Error {
  return Object.assign(
    new Error(`${REJECTED_TRANSITION}: ${from.status} → ${event.type}`),
    { name: REJECTED_TRANSITION, fromState: from, event },
  )
}

/**
 * Synchronous state machine for the agent lifecycle.
 *
 * Not thread-safe; call from a single event loop (the Cordis host's main
 * thread in practice).
 */
export class AgentStateMachine {
  /** The current machine state; always a valid {@link AgentState}. */
  readonly currentState: AgentState

  // Internal listener store: keyed by numeric handle id, value is the active
  // entry.  We use a plain Map (not a private field) because the `dispose()`
  // closure returned from `onStateChange` cannot access `#` private members
  // of the declaring class — TypeScript will reject that at transpile time.
  readonly listeners: Map<number, { listener: StateChangeListener; active: boolean }> = new Map()
  #nextHandleId = 0
  #claimedAt = 0

  constructor() {
    this.currentState = { status: 'idle' }
  }

  /**
   * Apply `event` to the machine.
   *
   * @throws {@link Error} with `name === REJECTED_TRANSITION` if the
   *   transition is invalid from the current state.
   */
  transition(event: StateEvent): AgentState {
    const previous = this.currentState as AgentState
    let next = nextState(previous, event)

    if (next === undefined) {
      throw rejectTransitionError(previous, event)
    }

    // Track claim timestamp once per turn.
    if (event.type === 'CLAIM') {
      this.#claimedAt = Date.now()
    }

    // TURN_STOP needs to know the turn duration relative to claim time, but
    // intermediate state objects (pre_step, stepping, tool_executing, …) do not
    // carry `claimedAt`.  Stamp the duration here from the class-internal field
    // so callers always see a non-negative, meaningful value.
    if (event.type === 'TURN_STOP') {
      next = { ...next, turnDuration: Date.now() - this.#claimedAt } as AgentState
    }

    this.currentState = next

    // Waterfall: every listener must fire, even when a prior one throws.
    const notification: StateChangeEvent = { previousState: previous, nextState: next, event }
    const entries = this.listeners
    for (const [, entry] of entries) {
      if (!entry.active) continue
      try {
        entry.listener(notification)
      } catch {
        // Swallow and continue to next listener.
      }
    }

    return next
  }

  /**
   * Register a listener that fires after every successful transition.
   *
   * The same listener may be registered more than once; each registration
   * produces an independent invocation.
   *
   * @returns a subscription handle whose `dispose()` method removes this
   *   specific registration.
   */
  onStateChange(listener: StateChangeListener): { dispose: () => void } {
    const handleId = this.#nextHandleId++
    const entry = { listener, active: true }
    this.listeners.set(handleId, entry)

    // Bind explicitly so `this` inside dispose always refers to this
    // AgentStateMachine instance regardless of how the returned handle is
    // stored and invoked by the caller.
    const dispose = (): void => {
      const target = this.listeners.get(handleId)
      if (target) {
        target.active = false
      }
    }

    return { dispose }
  }

  /** Remove all registered listeners. Useful in tests and teardown. */
  clearListeners(): void {
    this.listeners.clear()
  }

  /** Timestamp (ms since epoch) set by the most recent 'CLAIM' event. */
  get claimedAt(): number {
    return this.#claimedAt
  }
}
