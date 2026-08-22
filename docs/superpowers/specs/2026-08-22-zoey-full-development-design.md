# DeepSeek Harness — Zoey Full Development Design

Date: 2026-08-22
Status: Approved for implementation
Scope: Full development of DeepSeek Harness from current RC state to production-ready release

## 1. Executive Summary

This spec defines the complete development roadmap for DeepSeek Harness (`dsh`) from its current `0.1.0-rc.7` developer-preview state to a feature-complete, production-ready agent harness. The work is organized into 6 parallel work streams covering Web UI, Core/Agent Loop, LLM Integration, Tools/Skills, Session/Memory, and Infrastructure. Each stream has a clear definition of done, acceptance criteria, and test requirements.

The design follows the project's own architectural principles: everything is a plugin, capability seams have three roles (Service Definition / Service Provider / Consumer), and extensions happen through documented events and effects — no privileged core patches.

## 2. Current State Assessment

### What exists (as of rc.7)
- Cordis plugin framework vendored and integrated
- Core packages: session, agent-loop, tools, system-prompt
- LLM adapters for DeepSeek (chat and reasoner)
- Shell, subprocess, filesystem, web, LSP capabilities
- Web client packages (30+ ui-* packages)
- CLI with headless and interactive bundles
- Python SDK bundled
- Test infrastructure (vitest, snapshots, e2e)
- Documentation (architecture, development guide, user guides, API)
- CI gates (lint, typecheck, test, coverage, snapshot, doc-sync)
- Session persistence (JSONL and SQLite backends)
- Compaction, guard, hook, identity, settings, credentials packages

### What is missing or incomplete
- Web UI is functional but lacks polish, onboarding, and advanced UX
- Agent loop has no explicit state machine or formal lifecycle events
- LLM integration has no multi-provider switching or cost tracking
- Tool system has limited built-in tools (no git, no memory/notes)
- Skill marketplace is non-existent (only filesystem-based local skills)
- Session memory has no cross-session recall, tagging, or search
- No analytics, telemetry dashboard, or usage insights
- No plugin hot-reload in the Web UI
- No onboarding flow, empty states, or tutorial
- No telemetry/cost alerting
- No Docker image or one-click deployment

## 3. Design Principles

1. **Plugin-first**: new behavior is always a plugin mounted via `ctx.effect()` / `ctx.on()`, never a loop patch
2. **Events are extension points**: model-visible inputs are logged; observers consume events, not internals
3. **Capability seams are complete**: every seam has Service Definition, Service Provider, and Consumer roles
4. **Typed events with JSDoc**: every event declares `@mode` and payload `@param`
5. **No hardcoded tunables**: configuration lives in `Config` and `cordis.yml`
6. **Fail loud on misconfiguration**: at load time or earliest resolvable point
7. **Branded opaque IDs**: cross-boundary identifiers use `Branded<B>` from `dsh-brand`
8. **Trust TypeScript at same-process boundaries**: validate at parsers, queues, wires, and persistence
9. **EMS everywhere**: no CJS-only exports; Node22+ and 24+ only
10. **Tests describe behavior**: snapshot tests for every production-visible interaction

## 4. Work Stream 1: Web UI — Zoey Experience

### 4.1 Design System

Build a comprehensive design system in `packages/client/ui-design-system/`:

- **Color tokens**: primary (DeepSeek blue #3B82F6), accent (agent purple #8B5CF6), semantic (success/danger/warning), surface layers (bg-1 through bg-4), text hierarchy (primary/secondary/tertiary/muted)
- **Typography scale**: 12/14/16/20/24/32/48px with line-height matrix; Cairo for Arabic, Inter for Latin
- **Spacing system**: 4px base unit, 8/12/16/24/32/48/64/96px scale
- **Radius tokens**: 4/8/12/16px with special values for pills and cards
- **Shadow/elevation**: 5 levels from flat to modal overlay
- **Motion**: 150ms fast, 250ms standard, 400ms slow; cubic-bezier(0.4, 0, 0.2, 1)
- **Dark/light theme**: CSS custom properties with `data-theme` attribute toggle
- **RTL/LTR**: logical CSS properties (`margin-inline-start`, etc.) + `dir` attribute switching

### 4.2 Conversation UX

Package: `packages/client/ui-conversation`

**Message rendering:**
- Role-based bubble styles (user: filled primary, assistant: subtle surface, tool: monochrome card, system: bordered callout)
- Markdown: headings, bold/italic, inline code, fenced code blocks with language labels, tables, task lists, blockquotes, horizontal rules
- Math: KaTeX for inline and display math
- Mermaid diagrams rendered to SVG
- Collapsible sections for long content
- Streaming underline indicator during generation

**Tool call visualization:**
- Expandable tool call blocks with tool icon, name, and status badge (running ✓ ✗ ⏱)
- Step-through navigation: previous/next tool call in a step
- Click-to-expand input/output panels with syntax-highlighted JSON
- Duration and token count per tool call
- Retry button on failed tool calls

**Code blocks:**
- Language badge in top-right
- Copy button with success flash
- Line numbers
- Run button (copies to clipboard with context)
- File path breadcrumb above block when code references a file

**Attachments:**
- Drag & drop zone with visual feedback
- Inline preview for images (max 200px thumb)
- File chip for non-image files (size, extension icon)
- Click to open full preview in side panel

**Voice input:**
- Web Speech API integration with visual waveform
- Language auto-detection
- Interim results shown in lighter opacity
- Retry/edit on recognition error

### 4.3 Layout and Navigation

Packages: `packages/client/ui-layout`, `packages/client/ui-sidebar`

**Sidebar:**
- Resizable (drag handle, min 240px max 400px)
- Session list with newest-first default
- Search sessions by title/content
- Filter: all / pinned / archived
- Pin sessions to top
- Rename, delete, archive per session
- "New session" button with keyboard shortcut (Cmd/Ctrl+N)
- Collapse to icon rail mode
- Workspace indicator at bottom (with switcher)

**Main area:**
- Header: session title (editable inline), model badge, settings icon, share icon
- Content: full-height scrollable conversation
- Input area at bottom: auto-resize textarea (1-8 lines), send button, attachment trigger, voice button
- Input shortcuts: Enter to send, Shift+Enter for newline, Cmd/Ctrl+/ for commands

**Settings panel (slide-over):**
- Sections: General, Models, Plugins, Permissions, Advanced, About
- Each section has a clear description and relevant form fields
- Live search/filter within settings
- Save indicator (auto-save with undo)

**Empty states:**
- First visit: onboarding tour with 3 steps (model setup, workspace, first message)
- No sessions: illustration + prompt to start
- No workspace selected: prominent CTA

### 4.4 Performance and Quality

- **Virtualized message list**: react-window or custom for 10k+ message sessions
- **Image lazy loading**: intersection observer with blur-up placeholder
- **Streaming buffer**: render partial responses after 50ms to avoid layout thrash
- **Web Worker**: markdown/mermaid parsing off main thread
- **Bundle budget**: initial JS ≤ 350KB gzipped; each ui-* package independently code-split
- **Lighthouse target**: Performance ≥ 90, Accessibility ≥ 95, Best Practices ≥ 90, SEO ≥ 80

### 4.5 Accessibility

- ARIA labels on all interactive elements
- Keyboard navigation: Tab through messages, Enter to expand, Escape to close panels
- Screen reader announcements for streaming status and tool results
- Focus management on session switch
- Color contrast ratios ≥ 4.5:1 text, ≥ 3:1 large text
- Reduced motion: respect `prefers-reduced-motion`

## 5. Work Stream 2: Core / Agent Loop

### 5.1 Explicit State Machine

Replace the implicit state flow with a documented, observable state machine.

States: `idle → claiming → pre_step → stepping → tool_executing → awaiting_approval → turn_stopping → idle`

```typescript
type AgentState =
  | { status: 'idle' }
  | { status: 'claiming'; claimedAt: monotonic }
  | { status: 'pre_step'; stepIndex: number }
  | { status: 'stepping'; stepIndex: number; modelCallStartTime: monotonic }
  | { status: 'tool_executing'; stepIndex: number; pendingTools: ToolCallId[] }
  | { status: 'awaiting_approval'; stepIndex: number; pendingApprovals: ApprovalRequestId[] }
  | { status: 'turn_stopping'; turnDuration: monotonic };
```

Transitions emit `agent/state-change` events with from/to state and metadata.

### 5.2 Cancellation and Recovery

- **CancellationToken**: passed to every step; cancellation checks at model call boundaries, before each tool execution, and on agent loops
- **Checkpoint persistence**: every N steps (configurable, default every 3), write minimal checkpoint (step index, pending tool outputs, session offset)
- **Recovery on restart**: `dsh` detects unclosed session, offers resume from last checkpoint or clean start
- **Graceful shutdown**: SIGTERM triggers checkpoint write within 5s before hard exit

### 5.3 Parallel Tool Execution

- Dependency resolver: tools that read the output of a prior tool in the same step wait; independent tools execute concurrently
- Concurrency limit: configurable per agent, default 4
- Partial failure: some tools succeed, others fail; the step continues with partial results
- Aggregation event `tools/partial-complete` with per-tool status

### 5.4 Timeout Management

- Per-step timeout: default 10 minutes, configurable
- Per-tool timeout: default 2 minutes, configurable in tool Config
- Hard limit per turn: default 30 minutes
- Timeout behavior: emit `agent/timeout` event, abort current tool, attempt graceful turn close

### 5.5 Error Handling

- **Retry policy**: 3 attempts with exponential backoff (1s, 2s, 4s) + jitter ±20% on LLM 429/5xx
- **Circuit breaker**: 5 failures in 60s → open for 120s, then half-open probe
- **Fallback model chain**: primary → secondary → tertiary → user prompt; emits `agent/fallback-activated` event
- **Error context**: every error event includes { toolName, stepIndex, tokenCount, durationMs, precedingEvents }
- **Crash recovery**: session log is the source of truth; replay reconstructs state from log replay

### 5.6 Observability

- Step-level metrics: emit `telemetry/step` with { stepIndex, modelLatencyMs, toolLatencyMs, tokensIn, tokensOut, toolCount }
- Agent introspection: `ctx.agents.currentState()` returns state machine snapshot
- Trace IDs: generate `traceId` per turn, propagate through tool calls
- OpenTelemetry bridge: `ctx.effect('telemetry/otel')` exports spans/metrics if configured

## 6. Work Stream 3: LLM Integration

### 6.1 Multi-Provider Adapter

Extend `packages/llm/llm` with a provider-agnostic `LLMService`:

```typescript
interface LLMProvider {
  id: string; // 'deepseek' | 'openai' | 'anthropic' | 'ollama'
  models: LLMModel[];
  stream(request: LLMStreamRequest): AsyncIterable<LLMChunk>;
  complete(request: LLMCompleteRequest): Promise<LLMResponse>;
  tokenize(text: string, model: LLMModelId): Promise<number>;
}
```

Built-in providers:
- **DeepSeek**: deepseek-chat (V3), deepseek-reasoner (R1), deepseek-coder
- **OpenAI-compatible**: GPT-4o, o1, o3 via custom base URL
- **Anthropic**: Claude 4 Sonnet/Opus via official API
- **Ollama**: local models via Ollama HTTP (llama3.3, deepseek-coder-v2, qwen2.5)

Provider selection: per-session model picker + per-request override in code.

### 6.2 DeepSeek API Enhancements

- **Reasoning model support**: `deepseek-reasoner` support with thought tracing (visible interim reasoning in UI)
- **Function calling mode**: auto, tool_choice, none
- **Stop sequences**: per-request stop tokens
- **JSON mode**: schema-enforced JSON output
- **Max tokens safety**: clamp to model context window minus system prompt + tools overhead
- **Rate limit handling**: respect Retry-After header; backoff with jitter

### 6.3 Streaming Infrastructure

- **Token-level streaming**: `AsyncIterable<LLMChunk>` with `{ delta, type: 'text' | 'thought' | 'tool_call_start' | 'tool_call_delta' | 'tool_call_stop' | 'stop' }`
- **Interleaved tool calls**: during streaming, detect and emit `tool_call_start` mid-stream for parallel tool invocation
- **Backpressure**: pause streaming on tool execution, resume after results
- **Debounce UI updates**: chunk rendering debounced to 16ms frames

### 6.4 Cost Management

- **Token meter**: real-time counter using model's `tokenize()` + chunk accumulation
- **Cost model**: per-model pricing table (input/output per million tokens); emit `telemetry/cost` event
- **User-facing budget alerts**: per-session limit, per-day limit; configurable in `cordis.yml`

## 7. Work Stream 4: Tools and Skills

### 7.1 Built-in Tool Catalog

Ship first-class tools with Service Definition, Provider, and Consumer roles:

| Tool | Package | Description |
|------|---------|-------------|
| `read_file` | `tool-filesystem` | Read file with encoding detection and size limit |
| `write_file` | `tool-filesystem` | Write file with backup and diff preview |
| `edit_file` | `tool-filesystem` | Line-range edit with before/after diff |
| `search_files` | `tool-filesystem` | grep/ripgrep with glob, context lines |
| `list_directory` | `tool-filesystem` | Tree listing with hidden-file toggle |
| `run_shell` | `tool-shell` | Execute shell command with timeout, capture stdout/stderr |
| `web_search` | `tool-web` | Web search via DeepSeek/Exa/Perplexity provider |
| `web_fetch` | `tool-web` | Fetch URL with content extraction (readability) |
| `git_diff` | `tool-git` | Show changes since last commit |
| `git_log` | `tool-git` | Repository history |
| `git_status` | `tool-git` | Working tree status |
| `memory_note` | `tool-memory` | Jot a note tied to current session |
| `memory_recall` | `tool-memory` | Search past notes and sessions |

### 7.2 Skill System

Rework skill system to support discoverable, installable skills:

- **Skill descriptor** (`skill.yml`): name, description, version, author, tools provided, config schema, permissions required
- **Skill registry**: per-user `~/.dsh/skills/` and per-workspace `.dsh/skills/`
- **Skill loader**: hot-reload on file change (via `fs.watch`)
- **Skill metadata**: introspect available skills, auto-generate tool schema
- **Skill marketplace**: community skills discoverable via registry server; install with `dsh skill install <name>`

### 7.3 MCP Bridge

Package: `packages/mcp/`

- **MCP client**: connect to external MCP servers (stdio, SSE, WebSocket transport)
- **MCP tool proxy**: expose MCP tools as dsh tools with automatic schema translation
- **MCP config**: declare servers in `cordis.yml` under `mcp.servers[]`

## 8. Work Stream 5: Session and Memory

### 8.1 Persistence Improvements

- **Dual backend**: JSONL (default, human-readable) + SQLite (optional, queryable)
- **Compaction triggers**: auto-compact when session log exceeds 500KB or 200 turns; summarize older turns preserving tool results and key decisions
- **Session forking**: `session.fork(sessionId, atTurnIndex)` creates a new session branched from a prior turn
- **Resume animation**: on resume, show a brief timeline scrubber to jump to any prior turn

### 8.2 Cross-Session Memory

- **Note store**: SQLite-backed `notes` table with { id, text, tags, sourceSessionId, createdAt, embedding }
- **Embeddings**: hash-based or optional ONNX model for semantic similarity
- **Recall tool**: `memory_recall(query, limit=5)` returns ranked notes
- **Auto-extract**: on session end, extract 2-3 key facts and store as notes
- **Context injection**: at session start, inject recent relevant notes as system context

### 8.3 Search and Discovery

- **Session search**: full-text search across titles and message content; indexed via SQLite FTS5
- **Tagging**: users add tags to sessions; filter and group by tag
- **Smart suggestions**: based on workspace files, recent sessions, and notes
- **Session telemetry**: duration, turns, tokens, tools, cost — shown in sidebar tooltip

## 9. Work Stream 6: Infrastructure and DX

### 9.1 Hot Reload

- **Plugin HMR**: watch plugin `src/` directories; rebuild and swap plugin without session loss
- **Config HMR**: reload `cordis.yml` mid-session for plugin enable/disable; warn on breaking changes
- **Web UI HMR**: Vite HMR on the client side (already partial; extend to all packages)

### 9.2 Error Resilience

- **Error boundaries**: React error boundaries with graceful degradation per panel
- **Web Worker fallback**: if Worker fails, fall back to main thread with warning
- **Offline mode**: queue messages while offline; send when reconnected
- **Crash reporting**: optional Sentry integration with consent toggle

### 9.3 Deployment

- **Dockerfile**: multi-stage Node build, serve static assets + `dsh` binary
- **docker-compose.yml**: single command startup with volume for workspace and sessions
- **GitHub Action**: publish Docker image on tag
- **One-liner install**: `curl -fsSL https://get.deepseek.ai/install | sh` (macOS/Linux)

### 9.4 Documentation

- **Onboarding wizard**: interactive 5-step tutorial
- **API reference**: auto-generated from JSDoc
- **Plugin author guide**: step-by-step from scaffold to publish
- **Video tutorials**: 5-10 minute screen recordings
- **Changelog**: structured with breaking-change alerts

## 10. Implementation Phases

### Phase 1: Foundation (Weeks 1-2)
- Design system tokens and basis components
- Core state machine and events
- Multi-provider LLM adapter interface
- Session fork and compaction
- CI health check, coverage remains 100%

### Phase 2: UI Core (Weeks 3-5)
- Sidebar, layout, empty states
- Message rendering with markdown/code/mermaid
- Tool call visualization
- Settings panels (models, plugins, permissions)
- RTL/LTR and theming

### Phase 3: Interaction Polish (Weeks 6-7)
- Streaming UX, voice input, attachments
- Onboarding wizard
- Session search and tagging
- Cost tracking dashboard

### Phase 4: Tools and Skills (Weeks 8-9)
- Built-in tool catalog (12 tools)
- Skill system (descriptor, loader, marketplace)
- MCP bridge

### Phase 5: Observability and Hardening (Weeks 10-11)
- Agent introspection API
- Telemetry and OpenTelemetry bridge
- Circuit breaker, retry, fallback
- Docker image and deployment

### Phase 6: Release Prep (Weeks 12)
- Documentation completeness
- Accessibility audit and fixes
- Performance tuning (bundle budget, lazy loading)
- Release candidate, changelog, migration guide

## 11. Success Criteria

- `pnpm run check:all` passes on clean tree (Node 22 and 24)
- `pnpm run test:coverage` maintains 100% per-file on `packages/*/*/src`
- Web UI Lighthouse: Performance ≥ 90, A11y ≥ 95
- All 12 built-in tools have unit + e2e tests
- LLM provider switching works without restart
- Session fork/compaction/recovery verified end-to-end
- Documentation coverage: every public export documented in JSDoc and user guide
- Plugin author can scaffold → implement → publish a skill in under 1 hour by doc examples

## 12. Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Scope too large for single contributor | High | 6-phase plan; each phase independently shippable |
| Cordis architecture learning curve | Medium | Code review pairing; design doc references existing patterns |
| Web UI bundle bloat | Medium | Bundle budget enforced by CI; per-package code splitting |
| Session migration from rc.7 | Low | No on-disk format compatibility promise (AGENTS.md permits) |
| Performance regression in agent loop | Medium | Benchmark harness; regression gates in CI |

## 13. Open Decisions (to resolve in Phase 1)

- Skill marketplace: centralized registry server vs. GitHub discovery?
- Embeddings for semantic recall: hash-based similarity vs. ONNX model vs. external API?
- Docker base image: alpine vs. slim for Node runtime?
- Analytics: self-hosted PostHog vs. lightweight custom?