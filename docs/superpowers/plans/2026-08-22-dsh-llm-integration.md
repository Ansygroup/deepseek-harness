# LLM Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans`.

**Goal:** Deeply integrate DeepSeek's chat/completions/embeddings APIs with typed events, circuit breaker, fallback chain, streaming SSE hooks, retry keyed by `X-Request-Id`, and token accounting.

**Tech:** TypeScript, `node-fetch`/`fetch`, SSE parser, Node streams, ETags (304), OpenTelemetry API.

---

## File Structure

```
packages/llm/
  src/
    DeepSeekClient.ts
    DeepSeekClient.test.ts
    CircuitBreaker.ts
    CircuitBreaker.test.ts
    FallbackChain.ts
    FallbackChain.test.ts
    streaming/
      SSEResponse.ts
      SSEResponse.test.ts
      StreamParser.ts
    retry/
      RetryPolicy.ts
      RetryPolicy.test.ts
```

---

### Task 1: DeepSeekClient with Typed Events

**Files:**
- Create: `packages/llm/src/DeepSeekClient.ts`
- Create: `packages/llm/src/DeepSeekClient.test.ts`

**Interfaces:**
- Produces: `DeepSeekClient.request(messages, opts)` typed as `ChatResponse | AsyncIterable<StreamChunk>`

- [ ] Write failing test:

```typescript
// packages/llm/src/DeepSeekClient.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DeepSeekClient } from './DeepSeekClient';

describe('DeepSeekClient', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it('throws when api key is missing', async () => {
    const client = new DeepSeekClient({});
    await expect(client.chat({ messages: [] })).rejects.toThrow(/API key is required/);
  });

  it('parses chat response', async () => {
    const body = JSON.stringify({
      id: 'resp-1', model: 'deepseek-chat', choices: [{ message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    });
    const fetch = vi.fn().mockResolvedValue(new Response(body, { status: 200 }));
    const client = new DeepSeekClient({ apiKey: 'sk-xxx' }, fetch as any);
    const res = await client.chat({ messages: [{ role: 'user', content: 'hi' }] });
    expect(res.choices[0].message.content).toBe('hi');
    expect(fetch).toHaveBeenCalledWith('https://api.deepseek.com/v1/chat/completions', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer sk-xxx' }),
    }));
  });
});
```

Run test → verify FAIL → implement `DeepSeekClient` → verify PASS → commit.

---

### Task 2: Stream Parsing with SSE

**Files:**
- Create: `packages/llm/src/streaming/StreamParser.ts`
- Create: `packages/llm/src/streaming/StreamParser.test.ts`
- Create: `packages/llm/src/streaming/SSEResponse.ts`

**Interfaces:**
- Produces: `SSEResponse` class with `async iteratee(): AsyncIterable<StreamChunk>`

---

### Task 3: Retry Backoff Keyed by X-Request-Id

**Files:**
- Create: `packages/llm/src/retry/RetryPolicy.ts`
- Test: `packages/llm/src/retry/RetryPolicy.test.ts`

**Interfaces:**
- Produces: `RetryPolicy` with configurable delays (1s, 2s, 4s) and max 3 attempts

---

### Task 4: Circuit Breaker

**Files:**
- Create: `packages/llm/src/CircuitBreaker.ts`
- Test: `packages/llm/src/CircuitBreaker.test.ts`

**Interfaces:**
- Produces: `CircuitBreaker` class emitting `llm/circuit-open`, `llm/circuit-closed` events

---

### Task 5: Fallback Model Chain

**Files:**
- Create: `packages/llm/src/FallbackChain.ts`
- Test: `packages/llm/src/FallbackChain.test.ts`

**Interfaces:**
- Produces: `FallbackChain` config `{ primary: 'deepseek-chat', fallbacks: ['deepseek-reasoner'] }`

---

### Task 6: Tool Permission Policy

**Files:**
- Create: `packages/agent-loop/src/permissions/ToolPermissionPolicy.ts`
- Test: `packages/agent-loop/src/permissions/ToolPermissionPolicy.test.ts`

**Interfaces:**
- Produces: `canExecute(toolName, context) → 'allow' | 'deny' | 'approval_required'`

---

## Execution Handoff

**Plan complete. Two execution options:**

**1. Subagent-Driven (recommended)** — fresh subagent per task, two-stage review.

**2. Inline Execution** — sequential with checkpoints after each task.

**Which approach?**