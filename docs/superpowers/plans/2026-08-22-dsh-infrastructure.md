# Infrastructure & DX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans`.

**Goal:** Set up shared infra: wire Vitest, build test contracts, CI workflows, bundle analysis, version bumps, changelog automation, and the per-file coverage gate.

---

## File Structure

```
packages/
  config/
    vitest/
      shared.config.ts
      coverage.config.ts
    ts/
      base.json
      cli.json
      ui.json
  scripts/
    src/
      bump-versions.ts
      changelog.ts
      check-bundle.ts
  dev-cli/
    src/
      index.ts
      init-command.ts
      doctor-command.ts
.github/
  workflows/
    ci.yml
    bundle-check.yml
packages/
  internal-aws/
    internal-aws/
      src/
      src/
      internal-aws.test.ts
```

---

### Task 1: Shared Vitest Config

**Files:**
- Create: `packages/config/vitest/shared.config.ts`
- Create: `packages/config/vitest/coverage.config.ts`

**Interfaces:**
- Produces: `vitest.workspace.ts` with shared globals (coverage threshold 80% per file)

- [ ] Write `shared.config.ts` with `test.environment = 'node'`, `test.globals = true`.
- [ ] Verify: `pnpm test --filter @deepseek-ai/dsh-base` passes.
- [ ] Commit.

---

### Task 2: CI: Per-Package Coverage Gate

**Files:**
- Create: `.github/workflows/bundle-check.yml`
- Modify: `.github/workflows/ci.yml` (add coverage upload step)

**Behavior:**
- Uploads `coverage/*.json` per package, fails if any file below 80%.

---

### Task 3: Bundle Budget CI Gate

**Files:**
- Create: `packages/scripts/src/check-bundle.ts`
- Config: `packages/ui/package.json` build script producing `dist/` bundle size report

**Interfaces:**
- Produces: `measureBundle(dir) → { gzipBytes, rawBytes }` throwing if over budget (500KB gzipped client, 1MB server).

---

### Task 4: Version Bump + Changelog Script

**Files:**
- Create: `packages/scripts/src/bump-versions.ts`
- Create: `packages/scripts/src/changelog.ts`

**Interfaces:**
- Produces: `bump-versions --patch|minor|major`, updates `packages/*/package.json`, git commit, git tag.

---

### Task 5: Dev CLI: `dsh doctor`

**Files:**
- Create: `packages/dev-cli/src/doctor-command.ts`

**Interfaces:**
- Produces: `dsh doctor` checks Node version, pnpm version, workspace links, env vars, warns on missing keys.

---

## Execution Handoff

**Plan complete. Two execution options:**

**1. Subagent-Driven (recommended)**
**2. Inline Execution**

**Which approach?**