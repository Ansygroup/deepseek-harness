# Session / Memory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans`.

**Goal:** Fix the append-only session log (event-sourced), add typed events, compaction, SQLite backend, and typed context snapshot generation. Ensure *model-visible = logged* invariant.

**Tech:** TypeScript, SQLite (`better-sqlite3`), JSON Schema validation, Node EventEmitter.

---

## File Structure

```
packages/session/
  src/
    Session.ts
    Session.test.ts
    SessionLog.ts
    SessionLog.test.ts
    events/
      SessionEvent.ts
      SessionEvent.test.ts
    compaction/
      Compactor.ts
      Compactor.test.ts
  src/
    context/
      ContextSnapshot.ts
      ContextSnapshot.test.ts
```

---

### Task 1: Typed Session Events

**Files:**
- Create: `packages/session/src/events/SessionEvent.ts`
- Create: `packages/session/src/events/SessionEvent.test.ts`
- Create: `packages/session/package.json`

**Interfaces:**
- Produces: `SessionEvent` union, `SessionEventBus` with typed event names

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, it, expect } from 'vitest';
import { SessionEventBus, SessionEventType } from './SessionEvent';

describe('SessionEventBus', () => {
  it('emits typed event and typed listener receives payload', async () => {
    const bus = new SessionEventBus();
    const events: Array<{ type: SessionEventType; payload: unknown }> = [];
    bus.on('session/created', (e) => events.push({ type: e.type, payload: e }));
    bus.emit('session/created', { sessionId: 's1' });
    expect(events).toHaveLength(1);
    expect((events[0].payload as any).sessionId).toBe('s1');
  });

  it('rejects unknown event type', async () => {
    const bus = new SessionEventBus();
    expect(() => bus.emit('unknown/event' as any, {})).toThrow(/Unknown event type/);
  });
});
```

- [ ] **Step 2: Run test → verify FAIL → implement → verify PASS → commit**

```typescript
// packages/session/src/events/SessionEvent.ts
export type SessionEventType =
  | 'session/created'
  | 'session/closed'
  | 'turn/started'
  | 'turn/stopped'
  | 'tool/called'
  | 'tool/completed'
  | 'tool/failed'
  | 'model/response-start'
  | 'model/response-delta'
  | 'model/response-end'
  | 'approval/requested'
  | 'approval/resolved'
  | 'error/occurred';

export interface SessionEventPayloads {
  'session/created': { sessionId: string; workspaceId: string; createdAt: number };
  'session/closed': { sessionId: string; endedAt: number };
  'turn/started': { sessionId: string; turnIndex: number };
  'turn/stopped': { sessionId: string; turnIndex: number; reason: string };
  'tool/called': { sessionId: string; toolCallId: string; toolName: string };
  'tool/completed': { sessionId: string; toolCallId: string; outputJson: string };
  'tool/failed': { sessionId: string; toolCallId: string; error: string };
  'model/response-start': { sessionId: string; responseId: string; model: string };
  'model/response-delta': { sessionId: string; responseId: string; content: string };
  'model/response-end': { sessionId: string; responseId: string; usageJson: string };
  'approval/requested': { sessionId: string; approvalId: string; toolName: string };
  'approval/resolved': { sessionId: string; approvalId: string; approved: boolean };
  'error/occurred': { sessionId: string; message: string };
}

export type SessionEvent<T extends SessionEventType = SessionEventType> = {
  type: T;
  payload: SessionEventPayloads[T];
  timestamp: number;
};

export class SessionEventBus {
  private listeners = new Map<SessionEventType, Set<(e: SessionEvent) => void>>();

  on<T extends SessionEventType>(type: T, fn: (e: SessionEvent<T>) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
    return () => this.listeners.get(type)?.delete(fn);
  }

  emit<T extends SessionEventType>(type: T, payload: SessionEventPayloads[T]): void {
    const fns = this.listeners.get(type);
    if (!fns) throw new Error(`Unknown event type: ${type}`);
    const event: SessionEvent<T> = { type, payload, timestamp: Date.now() };
    fns.forEach((fn) => fn(event));
  }
}
```

```json
// packages/session/package.json
{
  "name": "@deepseek-ai/session",
  "version": "0.1.0",
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "dependencies": {
    "zod": "workspace:^"
  },
  "devDependencies": {
    "vitest": "workspace:^",
    "typescript": "workspace:^"
  }
}
```

- [ ] **Step 4: Run test → verify PASS → commit**

---

### Task 2: Append-Only Session Log (SQLite)

**Files:**
- Create: `packages/session/src/SessionLog.ts`
- Test: `packages/session/src/SessionLog.test.ts`

**Interfaces:**
- Produces: `SessionLog` with `append(event)`, `readRange(fromOffset, toOffset)`, `getOffset()` (cursor)

- [ ] **Write failing test**: Append three events, read back, assert model-visible entries are all logged.
- [ ] Implement with `better-sqlite3`.
- [ ] Commit.

---

### Task 3: Compaction (Summarize + Prune)

**Files:**
- Create: `packages/session/src/compaction/Compactor.ts`
- Test: `packages/session/src/compaction/Compactor.test.ts`

**Interfaces:**
- Produces: `Compactor` with `compact(sessionId, threshold, summarizeFn) → { summaryEvent: SessionEvent, prunedOffsets: number[] }`

---

### Task 4: Context Snapshot Generation

**Files:**
- Create: `packages/session/src/context/ContextSnapshot.ts`
- Test: `packages/session/src/context/ContextSnapshot.test.ts`

**Interfaces:**
- Produces: `buildContextSnapshot(sessionId, log: SessionLog) → TypedContextSnapshot` with `visible: TypedEvent[]`, `summary: { totalTokens, recentToolCalls }`

---

## Execution Handoff

**Plan complete. Two execution options:**

**1. Subagent-Driven (recommended)**
**2. Inline Execution**

**Which approach?**