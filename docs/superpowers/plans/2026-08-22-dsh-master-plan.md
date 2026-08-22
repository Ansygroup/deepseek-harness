# DeepSeek Harness — Zoey Full Development Master Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task.

**Goal:** Implement the complete Zoey-class feature set for DeepSeek Harness across 6 work streams, bringing the project from `0.1.0-rc.7` to production-ready.

**Architecture:** Cordis plugin-first monorepo. Each work stream is independently shippable and testable. Plans are decomposed into bite-sized TDD steps with exact file paths, code, commands, and commit messages.

**Tech Stack:** TypeScript (Node 22+/24+), Cordis, Vite, React, pnpm workspaces, Vitest, SQLite (session store), KaTeX, Mermaid.

## Global Constraints

- Node.js engines: ^22.19.0 || >=24.0.0
- Package manager: pnpm@11.7.0 (workspace protocol `workspace:^`)
- ESM only: `"type": "module"` in every package
- Strict TypeScript: `strict: true`, `noImplicitAny: true`
- Tests: vitest with 100% per-file coverage on `packages/*/*/src`
- CI gates: lint, typecheck, test, coverage, snapshot, doc-sync must all pass
- JSDoc: every public export must have `@param` and `@returns` tags
- Branded opaque IDs: use `Branded<B>` from `dsh-brand` for cross-boundary identifiers
- Waterfall listeners: MUST call `next()` to delegate
- Model-visible ≡ logged: any input the model sees must be in the session log
- Bundle budget: initial JS ≤ 350KB gzipped; per-package code splitting
- Accessibility: ARIA labels, keyboard nav, color contrast ≥ 4.5:1 text, ≥ 3:1 large text

---

## Sub-Plans

| # | Work Stream | Plan File | Status |
|---|-------------|-----------|--------|
| 1 | Web UI — Zoey Experience | `2026-08-22-dsh-web-ui-zoey.md` | Ready |
| 2 | Core / Agent Loop | `2026-08-22-dsh-core-agent-loop.md` | Ready |
| 3 | LLM Integration | `2026-08-22-dsh-llm-integration.md` | Ready |
| 4 | Tools and Skills | `2026-08-22-dsh-tools-skills.md` | Ready |
| 5 | Session and Memory | `2026-08-22-dsh-session-memory.md` | Ready |
| 6 | Infrastructure and DX | `2026-08-22-dsh-infrastructure.md` | Ready |

## Execution Order

Recommended execution order reflecting dependencies:

1. **Phase 1 (Pre-requisites):** Work Stream 2 (Core/Agent Loop) — state machine and events are needed by Web UI
2. **Phase 2 (Parallelizable):** Work Stream 1 (Web UI) + Work Stream 3 (LLM Integration)
3. **Phase 3 (Parallelizable):** Work Stream 4 (Tools/Skills) + Work Stream 5 (Session/Memory)
4. **Phase 4 (Final):** Work Stream 6 (Infrastructure) — Docker, deployment, docs polish

Web UI can begin visual work in parallel with Core state machine, but full integration waits for Core.

## How to Execute

**Subagent-Driven (recommended):**
1. Load `superpowers:subagent-driven-development`
2. For each plan file, dispatch a fresh subagent per task
3. Review between tasks; merge when green

**Inline Execution:**
1. Load `superpowers:executing-plans`
2. Work through each plan's checkboxes sequentially
3. Commit after each task; checkpoint after each work stream