# Core / Agent Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans`.

**Goal:** Implement an explicit state machine for the agent loop with cancellation, recovery, parallel tool execution, timeout management, and observability.

**Architecture:** Extend `packages/agent-loop/` with typed state events, CancellationToken propagation, checkpoint persistence, and step-level metrics. New packages `agent-state-machine` and `agent-recovery` host the new logic.

**Tech Stack:** TypeScript, Cordis events, SQLite (checkpoints), OpenTelemetry API.

## Global Constraints

- Node.js: ^22.19.0 || >=24.0.0; ESM only
- pnpm workspace protocol; strict TypeScript
- Waterfall listeners MUST call `next()`
- 100% per-file vitest coverage on `packages/*/*/src`
- Branded IDs for cross-boundary identifiers

---

## File Structure

```
packages/agent-loop/
  agent-state-machine/
    src/
      index.ts
      AgentStateMachine.ts
      AgentStateMachine.test.ts
      states.ts
      transitions.ts
  agent-recovery/
    src/
      index.ts
      CheckpointStore.ts
      CheckpointStore.test.ts
      RecoveryService.ts
      RecoveryService.test.ts
packages/telemetry/
  src/
    index.ts
    StepMetrics.ts
    StepMetrics.test.ts
```

---

### Task 1: Agent State Machine Types and Events

**Files:**
- Create: `packages/agent-loop/agent-state-machine/src/states.ts`
- Create: `packages/agent-loop/agent-state-machine/src/transitions.ts`
- Create: `packages/agent-loop/agent-state-machine/src/AgentStateMachine.ts`
- Create: `packages/agent-loop/agent-state-machine/src/AgentStateMachine.test.ts`
- Create: `packages/agent-loop/agent-state-machine/package.json`
- Create: `packages/agent-loop/agent-state-machine/tsconfig.json`

**Interfaces:**
- Produces: `AgentStateMachine` class with `transition(event)` and `currentState` getter

- [ ] **Step 1: Write the failing test**

```typescript
// packages/agent-loop/agent-state-machine/src/AgentStateMachine.test.ts
import { describe, it, expect } from 'vitest';
import { AgentStateMachine } from './AgentStateMachine';
import type { AgentState } from './states';

describe('AgentStateMachine', () => {
  it('starts in idle state', () => {
    const sm = new AgentStateMachine();
    expect(sm.currentState).toEqual({ status: 'idle' });
  });

  it('transitions from idle to claiming on claim event', () => {
    const sm = new AgentStateMachine();
    sm.transition({ type: 'CLAIM' });
    const state = sm.currentState as Extract<AgentState, { status: 'claiming' }>;
    expect(state.status).toBe('claiming');
    expect(typeof state.claimedAt).toBe('number');
  });

  it('rejects invalid transitions', () => {
    const sm = new AgentStateMachine();
    expect(() => sm.transition({ type: 'TOOL_COMPLETE' })).toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @deepseek-ai/agent-state-machine test`
Expected: FAIL module not found

- [ ] **Step 3: Write minimal implementation**

```json
// packages/agent-loop/agent-state-machine/package.json
{
  "name": "@deepseek-ai/agent-state-machine",
  "version": "0.1.0",
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "dependencies": {},
  "devDependencies": {
    "@deepseek-ai/dsh-base": "workspace:^",
    "vitest": "workspace:^",
    "typescript": "workspace:^"
  }
}
```

```typescript
// packages/agent-loop/agent-state-machine/src/states.ts
export interface IdleState { status: 'idle'; }
export interface ClaimingState { status: 'claiming'; claimedAt: number; }
export interface PreStepState { status: 'pre_step'; stepIndex: number; }
export interface SteppingState { status: 'stepping'; stepIndex: number; modelCallStartTime: number; }
export interface ToolExecutingState { status: 'tool_executing'; stepIndex: number; pendingTools: string[]; }
export interface AwaitingApprovalState { status: 'awaiting_approval'; stepIndex: number; pendingApprovals: string[]; }
export interface TurnStoppingState { status: 'turn_stopping'; turnDuration: number; }

export type AgentState =
  | IdleState
  | ClaimingState
  | PreStepState
  | SteppingState
  | ToolExecutingState
  | AwaitingApprovalState
  | TurnStoppingState;

export type StateEvent =
  | { type: 'CLAIM' }
  | { type: 'PRE_STEP'; stepIndex: number }
  | { type: 'STEP_START'; stepIndex: number }
  | { type: 'TOOL_CALL'; toolCallIds: string[] }
  | { type: 'TOOL_COMPLETE'; completedIds: string[] }
  | { type: 'APPROVAL_REQUESTED'; approvalIds: string[] }
  | { type: 'APPROVAL_RESOLVED'; resolvedIds: string[] }
  | { type: 'TURN_STOP' }
  | { type: 'RESET' };

const validTransitions: Record<AgentState['status'], StateEvent['type'][]> = {
  idle: ['CLAIM', 'RESET'],
  claiming: ['PRE_STEP', 'RESET'],
  pre_step: ['STEP_START', 'RESET'],
  stepping: ['TOOL_CALL', 'TURN_STOP', 'RESET'],
  tool_executing: ['TOOL_COMPLETE', 'APPROVAL_REQUESTED', 'TURN_STOP', 'RESET'],
  awaiting_approval: ['APPROVAL_RESOLVED', 'TURN_STOP', 'RESET'],
  turn_stopping: ['CLAIM', 'RESET'],
};

export class AgentStateMachine {
  private state: AgentState = { status: 'idle' };
  private listeners: Array<(from: AgentState, to: AgentState, event: StateEvent) => void> = [];

  get currentState(): AgentState { return this.state; }

  transition(event: StateEvent): void {
    const fromStatus = this.state.status;
    const allowed = validTransitions[fromStatus];
    if (!allowed.includes(event.type)) {
      throw new Error(`Invalid transition: ${fromStatus} + ${event.type}`);
    }
    const prev = this.state;
    this.state = this.reduce(prev, event);
    this.listeners.forEach((fn) => fn(prev, this.state, event));
  }

  private reduce(state: AgentState, event: StateEvent): AgentState {
    switch (event.type) {
      case 'CLAIM':
        return { status: 'claiming', claimedAt: Date.now() };
      case 'PRE_STEP':
        return { status: 'pre_step', stepIndex: event.stepIndex };
      case 'STEP_START':
        return { status: 'stepping', stepIndex: event.stepIndex, modelCallStartTime: Date.now() };
      case 'TOOL_CALL':
        return { status: 'tool_executing', stepIndex: (state as SteppingState).stepIndex, pendingTools: event.toolCallIds };
      case 'TOOL_COMPLETE': {
        const remaining = (state as ToolExecutingState).pendingTools.filter((id) => !event.completedIds.includes(id));
        if (remaining.length === 0) {
          const stepIndex = (state as ToolExecutingState).stepIndex;
          return { status: 'pre_step', stepIndex };
        }
        return { ...(state as ToolExecutingState), pendingTools: remaining };
      }
      case 'APPROVAL_REQUESTED':
        return { status: 'awaiting_approval', stepIndex: (state as ToolExecutingState).stepIndex, pendingApprovals: event.approvalIds };
      case 'APPROVAL_RESOLVED': {
        const remaining = (state as AwaitingApprovalState).pendingApprovals.filter((id) => !event.resolvedIds.includes(id));
        if (remaining.length === 0) {
          const stepIndex = (state as AwaitingApprovalState).stepIndex;
          return { status: 'pre_step', stepIndex };
        }
        return { ...(state as AwaitingApprovalState), pendingApprovals: remaining };
      }
      case 'TURN_STOP': {
        const start = (state as (SteppingState | ToolExecutingState | AwaitingApprovalState)).status === 'stepping'
          ? (state as SteppingState).modelCallStartTime
          : Date.now();
        return { status: 'turn_stopping', turnDuration: Date.now() - start };
      }
      case 'RESET':
        return { status: 'idle' };
      default:
        return state;
    }
  }

  onTransition(fn: (from: AgentState, to: AgentState, event: StateEvent) => void) {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }
}
```

```typescript
// packages/agent-loop/agent-state-machine/src/index.ts
export { AgentStateMachine } from './AgentStateMachine';
export type {
  AgentState,
  IdleState,
  ClaimingState,
  PreStepState,
  SteppingState,
  ToolExecutingState,
  AwaitingApprovalState,
  TurnStoppingState,
  StateEvent,
} from './states';
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @deepseek-ai/agent-state-machine test`
Expected: PASS (3/3)

- [ ] **Step 5: Commit**

```bash
git add packages/agent-loop/agent-state-machine
git commit -m "feat: add AgentStateMachine with typed states and transition validation"
```

---

### Task 2: Checkpoint Persistence

**Files:**
- Create: `packages/agent-loop/agent-recovery/src/CheckpointStore.ts`
- Create: `packages/agent-loop/agent-recovery/src/CheckpointStore.test.ts`
- Create: `packages/agent-loop/agent-recovery/package.json`
- Create: `packages/agent-loop/agent-recovery/tsconfig.json`

**Interfaces:**
- Produces: `CheckpointStore` class with `write(sessionId, checkpoint)` and `read(sessionId)`

- [ ] **Step 1: Write the failing test**

```typescript
// packages/agent-loop/agent-recovery/src/CheckpointStore.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { CheckpointStore } from './CheckpointStore';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync, mkdirSync } from 'node:fs';

describe('CheckpointStore', () => {
  const dbPath = join(tmpdir(), `dsh-checkpoint-${Date.now()}.db`);
  beforeEach(() => { rmSync(dbPath, { force: true }); });

  it('writes and reads a checkpoint', async () => {
    const store = new CheckpointStore(dbPath);
    await store.write('session-1', {
      stepIndex: 2,
      pendingToolOutputs: new Map([['tool-1', 'result']]),
      sessionOffset: 42,
    });
    const checkpoint = await store.read('session-1');
    expect(checkpoint?.stepIndex).toBe(2);
    expect(checkpoint?.pendingToolOutputs.get('tool-1')).toBe('result');
  });

  it('returns null for missing session', async () => {
    const store = new CheckpointStore(dbPath);
    const result = await store.read('missing');
    expect(result).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @deepseek-ai/agent-recovery test`
Expected: FAIL module not found

- [ ] **Step 3: Write minimal implementation**

```json
// packages/agent-loop/agent-recovery/package.json
{
  "name": "@deepseek-ai/agent-recovery",
  "version": "0.1.0",
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "dependencies": {
    "better-sqlite3": "^11.7.0"
  },
  "devDependencies": {
    "@deepseek-ai/dsh-base": "workspace:^",
    "vitest": "workspace:^",
    "typescript": "workspace:^"
  }
}
```

```typescript
// packages/agent-loop/agent-recovery/src/CheckpointStore.ts
import Database from 'better-sqlite3';

export interface Checkpoint {
  stepIndex: number;
  pendingToolOutputs: Map<string, string>;
  sessionOffset: number;
  createdAt: number;
}

export class CheckpointStore {
  private db: Database.Database;

  constructor(private path: string) {
    this.db = new Database(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS checkpoints (
        sessionId TEXT PRIMARY KEY,
        stepIndex INTEGER NOT NULL,
        sessionOffset INTEGER NOT NULL,
        pendingToolOutputs TEXT NOT NULL,
        createdAt INTEGER NOT NULL
      )
    `);
  }

  write(sessionId: string, checkpoint: Omit<Checkpoint, 'createdAt'>): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO checkpoints (sessionId, stepIndex, sessionOffset, pendingToolOutputs, createdAt)
      VALUES (?, ?, ?, ?, ?)
    `);
    stmt.run(
      sessionId,
      checkpoint.stepIndex,
      checkpoint.sessionOffset,
      JSON.stringify([...checkpoint.pendingToolOutputs.entries()]),
      Date.now(),
    );
  }

  read(sessionId: string): Checkpoint | null {
    const stmt = this.db.prepare('SELECT * FROM checkpoints WHERE sessionId = ?');
    const row = stmt.get(sessionId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      stepIndex: row.stepIndex as number,
      pendingToolOutputs: new Map(JSON.parse(row.pendingToolOutputs as string) as [string, string][]),
      sessionOffset: row.sessionOffset as number,
      createdAt: row.createdAt as number,
    };
  }

  close(): void { this.db.close(); }
}
```

```typescript
// packages/agent-loop/agent-recovery/src/index.ts
export { CheckpointStore } from './CheckpointStore';
export type { Checkpoint } from './CheckpointStore';
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @deepseek-ai/agent-recovery test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/agent-loop/agent-recovery
git commit -m "feat: add CheckpointStore with SQLite persistence"
```

---

### Task 3: Recovery Service (Resume on Restart)

**Files:**
- Create: `packages/agent-loop/agent-recovery/src/RecoveryService.ts`
- Test: `packages/agent-loop/agent-recovery/src/RecoveryService.test.ts`

**Interfaces:**
- Produces: `RecoveryService` with `detectUnclosed(sessionId)`, `offerResume(sessionId)`, `cleanup(sessionId)`

- [ ] **Step 1: Write the failing test**

```typescript
// packages/agent-loop/agent-recovery/src/RecoveryService.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { CheckpointStore } from './CheckpointStore';
import { RecoveryService } from './RecoveryService';
import { join } from 'node:path';
import { rmSync } from 'node:fs';

describe('RecoveryService', () => {
  const dbPath = join('/tmp', `dsh-recovery-${Date.now()}.db`);
  beforeEach(() => { rmSync(dbPath, { force: true }); });

  it('detects unclosed session with checkpoint', async () => {
    const store = new CheckpointStore(dbPath);
    const svc = new RecoveryService(store);
    await store.write('s1', { stepIndex: 3, pendingToolOutputs: new Map(), sessionOffset: 10 });
    expect(svc.detectUnclosed('s1')).toBe(true);
    expect(svc.detectUnclosed('s2')).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @deepseek-ai/agent-recovery test src/RecoveryService.test.ts`
Expected: FAIL module not found

- [ ] **Step 3: Write minimal implementation**

```typescript
// packages/agent-loop/agent-recovery/src/RecoveryService.ts
import type { CheckpointStore, Checkpoint } from './CheckpointStore';

export type ResumeDecision = 'resume' | 'clean' | 'abort';

export class RecoveryService {
  constructor(private store: CheckpointStore) {}

  detectUnclosed(sessionId: string): boolean {
    return this.store.read(sessionId) !== null;
  }

  offerResume(sessionId: string): { decision: ResumeDecision; checkpoint: Checkpoint | null } {
    const checkpoint = this.store.read(sessionId);
    if (!checkpoint) return { decision: 'clean', checkpoint: null };
    return { decision: 'resume', checkpoint };
  }

  cleanup(sessionId: string): void {
    // no-op for now; future: delete checkpoint row
  }
}
```

```typescript
// packages/agent-loop/agent-recovery/src/index.ts (update)
export { CheckpointStore } from './CheckpointStore';
export { RecoveryService } from './RecoveryService';
export type { Checkpoint } from './CheckpointStore';
export type { ResumeDecision } from './RecoveryService';
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @deepseek-ai/agent-recovery test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/agent-loop/agent-recovery/src/RecoveryService.ts packages/agent-loop/agent-recovery/src/RecoveryService.test.ts packages/agent-loop/agent-recovery/src/index.ts
git commit -m "feat: add RecoveryService for session restart detection"
```

---

### Task 4: Parallel Tool Execution with Dependency Resolution

**Files:**
- Create: `packages/agent-loop/src/parallel-executor.ts` (assuming existing agent-loop package)
- Test: `packages/agent-loop/src/parallel-executor.test.ts`

(If `packages/agent-loop` does not have this exact path, adjust to the existing structure under `packages/ agent-loop/agent-loop/` or similar — see `docs/architecture.md` core packages table.)

- [ ] **Step 1: Write the failing test**

```typescript
// packages/agent-loop/src/parallel-executor.test.ts
import { describe, it, expect } from 'vitest';
import { ParallelExecutor } from './parallel-executor';

describe('ParallelExecutor', () => {
  it('runs independent tools concurrently', async () => {
    const results: string[] = [];
    const executor = new ParallelExecutor({ concurrency: 4 });
    await executor.runAll([
      { id: 'a', run: async () => { results.push('a'); return 'A'; }, deps: [] as string[] },
      { id: 'b', run: async () => { results.push('b'); return 'B'; }, deps: [] as string[] },
    ]);
    expect(results).toContain('a');
    expect(results).toContain('b');
  });

  it('waits for dependencies before running', async () => {
    let bRan = false;
    const executor = new ParallelExecutor({ concurrency: 1 });
    await executor.runAll([
      { id: 'a', run: async () => 'A', deps: [] },
      { id: 'b', run: async () => { bRan = true; return 'B'; }, deps: ['a'] },
    ]);
    expect(bRan).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: test path
Expected: FAIL module not found

- [ ] **Step 3: Write minimal implementation**

```typescript
// packages/agent-loop/src/parallel-executor.ts
interface Task<T> {
  id: string;
  run: () => Promise<T>;
  deps: string[];
}

export class ParallelExecutor<T> {
  constructor(private opts: { concurrency: number }) {}

  async runAll(tasks: Task<T>[]): Promise<Map<string, T>> {
    const results = new Map<string, T>();
    const pending = new Set(tasks);
    const done = new Set<string>();

    while (pending.size > 0) {
      const ready = [...pending].filter((t) => t.deps.every((d) => done.has(d)));
      if (ready.length === 0) throw new Error('Circular dependency detected');
      const batch = ready.slice(0, this.opts.concurrency);
      pending.forEach((t) => { if (batch.includes(t)) pending.delete(t); });
      const batchResults = await Promise.allSettled(
        batch.map((t) => t.run().then((r) => { results.set(t.id, r); done.add(t.id); return r; })),
      );
      for (const outcome of batchResults) {
        if (outcome.status === 'rejected') throw outcome.reason;
      }
    }
    return results;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: test path
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/agent-loop/src/parallel-executor.ts packages/agent-loop/src/parallel-executor.test.ts
git commit -m "feat: add ParallelExecutor with dependency-aware concurrency"
```

---

### Task 5: Step-Level Telemetry Events

**Files:**
- Modify: `packages/telemetry/src/StepMetrics.ts` (or create `packages/telemetry/src/index.ts`)
- Test: `packages/telemetry/src/StepMetrics.test.ts`

**Interfaces:**
- Produces: `recordStep(metrics)` emits `telemetry/step` event on the Cordis context

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, it, expect, vi } from 'vitest';
import { StepMetrics } from './StepMetrics';

describe('StepMetrics', () => {
  it('emits telemetry/step event', () => {
    const emit = vi.fn();
    const metrics = new StepMetrics({ emit } as any);
    metrics.recordStep({ stepIndex: 0, modelLatencyMs: 120, toolLatencyMs: 30, tokensIn: 100, tokensOut: 200, toolCount: 1 });
    expect(emit).toHaveBeenCalledWith('telemetry/step', expect.objectContaining({
      stepIndex: 0,
      modelLatencyMs: 120,
    }));
  });
});
```

- [ ] **Step 2: Run test**, then implement `StepMetrics`, then assert PASS, then commit.

---

## Remaining Core Tasks

### Task 6: CancellationToken
Create `packages/agent-loop/src/CancellationToken.ts` with `signal`, `cancel()`, `throwIfCancelled()`. Wire into step loop.

### Task 7: Circuit Breaker
Create `packages/llm/src/CircuitBreaker.ts` with failure threshold 5/60s, 120s open, half-open probe.

### Task 8: Fallback Model Chain
Create `packages/llm/src/FallbackChain.ts` emitting `agent/fallback-activated` when primary model fails.

### Task 9: Wire StateMachine into AgentLoop
Modify `packages/agent-loop/agent-loop/src/AgentLoop.ts` (or equivalent) to instantiate `AgentStateMachine` and emit `agent/state-change` on each transition.

---

## Execution Handoff

**Plan complete. Two execution options:**

**1. Subagent-Driven (recommended)** — fresh subagent per task, two-stage review.

**2. Inline Execution** — sequential with checkpoints after each task.

**Which approach?**