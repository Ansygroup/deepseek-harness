# Tools/Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans`.

**Goal:** Build a typed, pluggable Tool/Skill system with schema validation, hot-registration, sandboxed execution, and provenance tracking. Expose MCP bridge to external skills.

**Tech:** TypeScript, Ajv/Zod for schema, Node worker_threads for sandboxing.

---

## File Structure

```
packages/tools/
  src/
    index.ts
    ToolRegistry.ts
    ToolRegistry.test.ts
    Tool.ts
    Tool.test.ts
    Skill.ts
    Skill.test.ts
    mcp/
      MCPBridge.ts
      MCPBridge.test.ts
      MCPToolAdapter.ts
packages/skills/
  src/
    index.ts
    SkillDescriptor.ts
    SkillProvider.ts
    SkillProvider.test.ts
    Manifest.ts
    Manifest.test.ts
```

---

### Task 1: Core Tool and Skill Abstractions

**Files:**
- Create: `packages/tools/src/Tool.ts`
- Create: `packages/tools/src/Tool.test.ts`
- Create: `packages/tools/src/Skill.ts`
- Create: `packages/tools/src/Skill.test.ts`

**Interfaces:**
- Produces: `Tool<I,O>` with `name`, `description`, `parameters`, `execute(input, ctx)`
- Produces: `Skill` with `tools`, `description`, `version`, `executeTool(name, input, ctx)`

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, it, expect } from 'vitest';
import { Tool } from './Tool';

describe('Tool', () => {
  it('validates input via Zod schema', async () => {
    const add = new Tool({
      name: 'add',
      description: 'Add two numbers',
      parameters: z.object({ a: z.number(), b: z.number() }),
    }, async ({ a, b }) => ({ sum: a + b }));

    const result = await add.execute({ a: 1, b: 2 }, {} as any);
    expect(result).toEqual({ sum: 3 });
  });

  it('rejects invalid input before executor runs', async () => {
    const bad = new Tool({
      name: 'bad',
      description: '...',
      parameters: z.object({ a: z.number() }),
    }, async () => ({ ok: true }));

    await expect(bad.execute({ a: 'not-number' } as any, {} as any)).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run test → verify FAIL → implement → verify PASS → commit**

```typescript
// packages/tools/src/Tool.ts
import { z, ZodSchema } from 'zod';

export type ToolInput<T extends ZodSchema> = z.infer<T>;
export type ToolOutput<T extends ZodSchema> = z.infer<T> extends Promise<infer R> ? R : z.infer<T>;

export interface ToolContext {
  sessionId: string;
  stepIndex: number;
  abortSignal: AbortSignal;
}

export class Tool<I extends ZodSchema, O extends ZodSchema> {
  constructor(
    public readonly name: string,
    public readonly description: string,
    public readonly parameters: I,
    private executor: (input: z.infer<I>, ctx: ToolContext) => Promise<z.infer<O>>,
  ) {}

  async execute(input: unknown, ctx: ToolContext): Promise<z.infer<O>> {
    const parsed = this.parameters.parse(input);
    return this.executor(parsed, ctx);
  }

  toJSON() {
    return {
      name: this.name,
      description: this.description,
      parameters: this.parameters,
    };
  }
}
```

```typescript
// packages/tools/src/index.ts
export { Tool } from './Tool';
export type { ToolContext } from './Tool';
```

---

### Task 2: ToolRegistry — Hot-Registration and Dispatch

**Files:**
- Create: `packages/tools/src/ToolRegistry.ts`
- Test: `packages/tools/src/ToolRegistry.test.ts`

**Interfaces:**
- Produces: `ToolRegistry` with `register(tool)`, `deregister(name)`, `dispatch(name, input, ctx)`

- [ ] Write failing test for registration + dispatch, implement with `Map`, verify PASS, commit.

---

### Task 3: MCP Bridge

**Files:**
- Create: `packages/tools/src/mcp/MCPBridge.ts`
- Test: `packages/tools/src/mcp/MCPBridge.test.ts`

**Interfaces:**
- Produces: `MCPBridge` wrapping an external stdio MCP server, proxying `tools/call` RPC

---

### Task 4: Skill Manifest and Provider

**Files:**
- Create: `packages/skills/src/Manifest.ts`
- Create: `packages/skills/src/SkillProvider.ts`
- Test: Both with rollout tests

**Interfaces:**
- Produces: `SkillDescriptor { name, version, description, tools, entrypoint, env, sandboxMode }`
- Produces: `SkillProvider` with `load(manifestPath)`, `unload(name)`, `getTool(name)`

---

### Task 5: Sandboxed Skill Execution

**Files:**
- Create: `packages/skills/src/Sandbox.ts`
- Test: `packages/skills/src/Sandbox.test.ts`

**Interfaces:**
- Produces: `SandboxExecutor` using `worker_threads` with memory/cpu/network limits

---

## Execution Handoff

**Plan complete. Two execution options:**

**1. Subagent-Driven (recommended)**
**2. Inline Execution**

**Which approach?**