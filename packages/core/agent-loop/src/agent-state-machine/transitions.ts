/**
 * Transition map for {@link AgentStateMachine}.
 *
 * Key: current state `status` value.
 * Value: set of event `type` values accepted from that state.
 *
 * Keeping this as a pure data structure (rather than inline conditionals)
 * makes the valid state graph easy to audit and extend.
 */

import type { AgentState, IdleState } from './states'

/**
 * Events understood by the state machine.
 *
 * - `CLAIM`       : a new turn has been claimed for this agent
 * - `PRE_STEP`    : about to begin the next step in the turn
 * - `STEP_START`  : the model call for the current step has started
 * - `TOOL_CALL`   : a tool call has been dispatched
 * - `TOOL_COMPLETE`: a previously pending tool call has finished
 * - `APPROVAL_REQUESTED`: a tool call is waiting for human approval
 * - `APPROVAL_RESOLVED` : an approval request has been answered
 * - `TURN_STOP`   : the turn is ending; drain before idle
 * - `RESET`       : force back to idle (e.g. error recovery)
 */
export type StateEvent =
  | { type: 'CLAIM' }
  | { type: 'PRE_STEP' }
  | { type: 'STEP_START' }
  | { type: 'TOOL_CALL'; callId: string }
  | { type: 'TOOL_COMPLETE'; callId: string }
  | { type: 'APPROVAL_REQUESTED'; requestId: string }
  | { type: 'APPROVAL_RESOLVED'; requestId: string }
  | { type: 'TURN_STOP' }
  | { type: 'RESET' }

/**
 * Returns the next state for `event` when the machine is in `state`.
 *
 * Returns `undefined` when the transition is invalid, so callers can
 * decide whether to throw or silently ignore.
 */
export function nextState(
  state: AgentState,
  event: StateEvent,
): AgentState | undefined {
  switch (state.status) {
    case 'idle':
      return idleTransitions(state as IdleState, event)

    case 'claiming':
      return claimingTransitions(state, event)

    case 'pre_step':
      return preStepTransitions(state, event)

    case 'stepping':
      return steppingTransitions(state, event)

    case 'tool_executing':
      return toolExecutingTransitions(state, event)

    case 'awaiting_approval':
      return awaitingApprovalTransitions(state, event)

    case 'turn_stopping':
      return turnStoppingTransitions(state, event)
  }
}

// ---------------------------------------------------------------------------
// Per-state transition helpers
// ---------------------------------------------------------------------------

function idleTransitions(_state: IdleState, event: StateEvent): AgentState | undefined {
  switch (event.type) {
    case 'CLAIM':
      return { status: 'claiming', claimedAt: Date.now() }
    case 'RESET':
      return { status: 'idle' }
    default:
      return undefined
  }
}

function claimingTransitions(_state: AgentState, event: StateEvent): AgentState | undefined {
  switch (event.type) {
    case 'PRE_STEP':
      return { status: 'pre_step', stepIndex: 0 }
    case 'RESET':
      return { status: 'idle' }
    default:
      return undefined
  }
}

function preStepTransitions(state: AgentState, event: StateEvent): AgentState | undefined {
  switch (event.type) {
    case 'STEP_START':
      return { status: 'stepping', stepIndex: (state as { stepIndex: number }).stepIndex, modelCallStartTime: Date.now() }
    case 'RESET':
      return { status: 'idle' }
    default:
      return undefined
  }
}

function steppingTransitions(_state: AgentState, event: StateEvent): AgentState | undefined {
  const stepIndex = (_state as { stepIndex: number }).stepIndex
  switch (event.type) {
    case 'TOOL_CALL':
      return {
        status: 'tool_executing',
        stepIndex,
        pendingTools: [event.callId],
      }
    case 'APPROVAL_REQUESTED':
      return {
        status: 'awaiting_approval',
        stepIndex,
        pendingApprovals: [event.requestId],
      }
    case 'TURN_STOP': {
      const claimedAt = (_state as { claimedAt: number }).claimedAt
      return {
        status: 'turn_stopping',
        turnDuration: Date.now() - claimedAt,
      }
    }
    case 'RESET':
      return { status: 'idle' }
    default:
      return undefined
  }
}

function toolExecutingTransitions(state: AgentState, event: StateEvent): AgentState | undefined {
  const s = state as { stepIndex: number; pendingTools: string[] }
  switch (event.type) {
    case 'TOOL_COMPLETE': {
      const remaining = s.pendingTools.filter(id => id !== event.callId)
      if (remaining.length === 0) {
        return { status: 'stepping', stepIndex: s.stepIndex, modelCallStartTime: Date.now() }
      }
      return { status: 'tool_executing', stepIndex: s.stepIndex, pendingTools: remaining }
    }
    // Allow dispatching additional tools while previous ones are still in
    // flight.  This models the common pattern where the model emits multiple
    // tool calls in one step before any result has come back.
    case 'TOOL_CALL': {
      return { status: 'tool_executing', stepIndex: s.stepIndex, pendingTools: [...s.pendingTools, event.callId] }
    }
    case 'TURN_STOP':
      return { status: 'turn_stopping', turnDuration: 0 }
    case 'RESET':
      return { status: 'idle' }
    default:
      return undefined
  }
}

function awaitingApprovalTransitions(state: AgentState, event: StateEvent): AgentState | undefined {
  switch (event.type) {
    case 'APPROVAL_RESOLVED': {
      const s = state as { stepIndex: number; pendingApprovals: string[] }
      const remaining = s.pendingApprovals.filter(id => id !== event.requestId)
      if (remaining.length === 0) {
        return { status: 'stepping', stepIndex: s.stepIndex, modelCallStartTime: Date.now() }
      }
      return {
        status: 'awaiting_approval',
        stepIndex: s.stepIndex,
        pendingApprovals: remaining,
      }
    }
    case 'TURN_STOP': {
      return { status: 'turn_stopping', turnDuration: 0 }
    }
    case 'RESET':
      return { status: 'idle' }
    default:
      return undefined
  }
}

function turnStoppingTransitions(_state: AgentState, event: StateEvent): AgentState | undefined {
  // turn_stopping is terminal for the current turn; only RESET is accepted
  // (external code re-claims to start a fresh turn).
  switch (event.type) {
    case 'RESET':
      return { status: 'idle' }
    default:
      return undefined
  }
}
