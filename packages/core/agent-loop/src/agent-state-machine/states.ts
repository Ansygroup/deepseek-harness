/**
 * Typed states for {@link AgentStateMachine}.
 *
 * Each state carries only the fields that are valid at that point in the
 * agent lifecycle.  The union discriminates on `status`.
 */

/** Agent is idle, waiting for work. */
export interface IdleState {
  status: 'idle'
}

/** A turn has been claimed; `claimedAt` is set by the `CLAIM` handler. */
export interface ClaimingState {
  status: 'claiming'
  claimedAt: number
}

/** About to run a step; `stepIndex` counts steps within the current turn. */
export interface PreStepState {
  status: 'pre_step'
  stepIndex: number
}

/** Actively running a step; `modelCallStartTime` is set by the `STEP_START` handler. */
export interface SteppingState {
  status: 'stepping'
  stepIndex: number
  modelCallStartTime: number
}

/** Executing one or more tools concurrently; `pendingTools` lists call IDs. */
export interface ToolExecutingState {
  status: 'tool_executing'
  stepIndex: number
  pendingTools: string[]
}

/** Waiting for human approval on one or more requests; `pendingApprovals` lists IDs. */
export interface AwaitingApprovalState {
  status: 'awaiting_approval'
  stepIndex: number
  pendingApprovals: string[]
}

/** Draining the turn before returning to idle; `turnDuration` is ms since claim. */
export interface TurnStoppingState {
  status: 'turn_stopping'
  turnDuration: number
}

/**
 * Discriminated union of all valid agent states.
 */
export type AgentState =
  | IdleState
  | ClaimingState
  | PreStepState
  | SteppingState
  | ToolExecutingState
  | AwaitingApprovalState
  | TurnStoppingState
