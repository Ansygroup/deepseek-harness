# @deepseek-ai/dsh-subagent-worktree

Git-worktree isolation for out-of-process subagents. Each delegated run gets
its own `git worktree add` checkout under the parent session's repo, so
parallel CLI agents (Claude Code, Codex) never share a working tree or race
each other's uncommitted edits.

## Service

`worktreeResolver` — a `WorktreeCwdResolver` exposing:

- `acquire(prefix, parentRepoCwd)` → creates `.<baseDir>/wt-<random>` worktree off
  the parent repo and returns its absolute path (the child cwd).
- `dispose(worktreePath)` → `git worktree remove --force` + `git worktree prune`,
  then removes the now-empty base dir when no other worktrees remain. Idempotent;
  unknown paths are ignored.

`git` is reached through the `GitRunner` interface so tests substitute an
in-memory fake. The real runner shells out to the `git` on `PATH`.

## Config

| Key | Type | Default | Meaning |
|---|---|---|---|
| `baseDir` | `string?` | `.dsh-wt` | Directory (relative to repo) worktrees are created under. |
| `git` | `GitRunner?` | real | Override the git runner (tests inject a fake). |

## Extension point

Out-of-process subagent providers call `resolveChildCwd` today, which returns the
parent session cwd directly. To isolate a provider, replace that call with
`ctx.worktreeResolver.resolver.acquire(prefix, parentRepoCwd)` and call
`dispose` in the run's teardown. The worktree path then becomes the child cwd,
keeping each parallel run in its own checkout.

## Model Experience

### Conversation history

#### What the model sees

This package changes only the on-disk checkout a subprocess agent runs in; it adds no prompt text, tool schema, or model-visible field.

##### Verbatim text for this field, when needed

```markdown
This package changes only the on-disk checkout a subprocess agent runs in; it
adds no prompt text, tool schema, or model-visible field.
```

#### Token effect

Zero direct token effect.

#### KV Cache effect

Worktree creation is independent of the model request: it happens on the process boundary before the child agent starts, so it neither appends to nor invalidates any request prefix.

##### KV cache independence note

```markdown
Independent of the model request: worktree creation happens on the process
boundary before the child agent starts.
```

## Known Limitations and Deferred Work

- **No bare-repo / non-git parent** — `acquire` assumes `parentRepoCwd` is inside
  a git worktree or repo; a parent without `.git` makes `git worktree add` fail.
  Providers that delegate from a non-git workspace must skip this resolver.
- **No automatic cleanup on hard crash** — if the harness process is killed
  mid-run, the worktree remains on disk; `git worktree prune` on the next run
  reclaims it but does not auto-run.
- **No branch-per-task yet** — every worktree is `--detach` (HEADless) so two
  runs never need the same branch name; a branch strategy is deferred work.
